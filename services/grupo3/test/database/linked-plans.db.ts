import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import request from 'supertest';
import { expect, it, onTestFinished, vi } from 'vitest';
import { boomerangReader, type Boomerang } from '../../src/chronostudy/boomerang-reader.js';
import { previewTutoring } from '../../src/chronostudy/boomerang.js';
import { academicReader, type AcademicGet } from '../../src/chronostudy/academic-reader.js';
import { StudyPlanner, type Plan, type Schedule } from '../../src/chronostudy/planner.js';
import { ChangeTracker } from '../../src/chronostudy/syncacademia.js';
import { contract } from '../../src/contracts.js';
import { testServer } from './platform.js';

const base = '/api/v1/chronostudy/planes';
const read = (file: string) =>
  JSON.parse(readFileSync(new URL('../../../../contracts/' + file, import.meta.url), 'utf8'));
const api = read('grupo1/syncacademia.openapi.json');
const event = read('grupo3/grupo3.asyncapi.json').components.messages.event_02.examples[0].payload;
const fixture = (path: string) =>
  structuredClone(
    api.paths['/api/v1/syncacademia/' + path].get.responses['200'].content['application/json'].example,
  );
const valid = contract<Plan>('chronostudy', 'Plan');

async function setup(academicRead = true, tutoring?: Boomerang, tutoringRead = !!tutoring) {
  const now = Date.now() - 1000;
  const at = (h: number) => new Date(now + h * 3600000).toISOString();
  const agenda = fixture('agenda'),
    detail = fixture('evaluaciones/{evaluationId}');
  const exam = detail.data;
  exam.dueAt = at(12);
  exam.weightPercent = 20;
  agenda.data.evaluations = [];
  agenda.data.classes = [
    {
      classId: 'c1',
      subjectId: exam.subjectId,
      courseOfferingId: null,
      title: 'Internal class',
      teacher: 'Private name',
      room: null,
      modality: 'online',
      source: exam.source,
      startAt: at(2.5),
      endAt: at(4),
    },
  ];
  const schedule: Schedule = {
    source: 'syncacademia',
    asOf: at(0),
    periodId: exam.periodId,
    minimumMinutes: 25,
    windows: [{ start: at(2), end: at(5) }],
    busy: [{ start: at(3), end: at(4) }],
    assessments: [
      {
        evaluationId: exam.evaluationId,
        topic: 'Graphs',
        difficulty: 3,
        mastery: 2,
        weightPercent: 20,
        dueAt: exam.dueAt,
      },
    ],
  };
  const calls: string[] = [];
  const bearer = 'Bearer ' + randomUUID();
  const state = { status: 200, hold: false };
  const started = Promise.withResolvers<void>();
  const provider = createServer((req, res) => {
    if (req.method !== 'GET' || req.headers.authorization !== bearer) {
      res.writeHead(403).end();
      return;
    }
    calls.push(req.url!);
    if (state.hold) {
      started.resolve();
      return;
    }
    const payload = req.url?.startsWith('/api/v1/syncacademia/agenda?')
      ? agenda
      : req.url === '/api/v1/syncacademia/evaluaciones/' + exam.evaluationId
        ? detail
        : null;
    if (!payload) {
      res.writeHead(404).end();
      return;
    }
    payload.meta.generatedAt = new Date().toISOString();
    res.writeHead(state.status, { 'content-type': 'application/json' }).end(JSON.stringify(payload));
  });
  provider.listen(0, '127.0.0.1');
  await once(provider, 'listening');
  onTestFinished(async () => {
    provider.closeAllConnections();
    await new Promise<void>((resolve) => provider.close(() => resolve()));
  });
  const origin = 'http://127.0.0.1:' + (provider.address() as AddressInfo).port;
  const get: AcademicGet = (path, init) =>
    fetch(new URL(path, origin), { ...init, headers: { authorization: bearer } });
  const forStudent = vi.fn((owner: string, period: string, scope: 'syncacademia:read'): AcademicGet | null =>
    owner === server.ownerId && period === exam.periodId && scope === 'syncacademia:read' ? get : null,
  );
  const server = await testServer({ academics: { forStudent }, academicRead, tutoring, tutoringRead });
  onTestFinished(() => server.close());
  const { ownerId, approve, app, db } = server;
  const http = request(app.getHttpServer());
  const query = (id: string) => http.get(base + '/' + id).set('authorization', ownerId);
  const create = (body = schedule, headers = approve('chronostudy_create', body)) =>
    http.post(base).set(headers).send(body);
  const preview = async (body = schedule) =>
    (await app.get(StudyPlanner).previewLinked(body, academicReader(get))).stamp;
  const headers = async () => approve('chronostudy_create', schedule, '', undefined, await preview());
  const count = () => db.studyPlan.count({ where: { ownerId } });
  return {
    server,
    http,
    agenda,
    exam,
    schedule,
    at,
    calls,
    forStudent,
    create,
    query,
    preview,
    headers,
    count,
    state,
    started,
  };
}

it('checks both G1 routes on create, then reads, exports and replays without G1', async () => {
  const { server, agenda, exam, schedule, at, calls, forStudent, create, query, headers, count, state } =
    await setup();
  agenda.data.evaluations = [exam];
  const approval = await headers();
  calls.length = 0;
  const plan: Plan = (await create(schedule, approval).expect(201)).body.data;
  expect(valid(plan)).toBe(true);
  expect(forStudent).toHaveBeenCalledExactlyOnceWith(server.ownerId, schedule.periodId, 'syncacademia:read');
  expect(calls).toEqual([
    '/api/v1/syncacademia/agenda?' +
      new URLSearchParams({ periodId: schedule.periodId, from: at(2), to: at(5) }),
    '/api/v1/syncacademia/evaluaciones/' + exam.evaluationId,
  ]);
  expect(plan.free).toEqual([
    { start: at(2), end: at(2.5) },
    { start: at(4), end: at(5) },
  ]);
  const row = await server.db.studyPlan.findUniqueOrThrow({ where: { id: plan.planId } });
  expect(JSON.stringify(row)).not.toMatch(/Private name|Internal class|documentId|sourceId|teacher/);
  state.status = 503;
  expect((await query(plan.planId).expect(200)).body.data).toEqual(plan);
  await query(plan.planId + '/calendario').expect(200);
  expect((await create(schedule, approval).expect(201)).body.data).toEqual(plan);
  const different = server.approve(
    'chronostudy_create',
    schedule,
    '',
    approval['Idempotency-Key'],
    'different',
  );
  await create(schedule, different).expect(409);
  expect(calls).toHaveLength(2);
  expect(await count()).toBe(1);
});

it('requires the academic permission before opening an authorized reader', async () => {
  const { server, schedule, forStudent, create, calls } = await setup(false);
  await create(schedule, server.approve('chronostudy_create', schedule, '', undefined, 'stamp')).expect(403);
  expect(forStudent).not.toHaveBeenCalled();
  expect(calls).toEqual([]);
});

it('rejects missing approval versions, out-of-contract weights and unknown parents before a lookup', async () => {
  const { server, schedule, create, calls, http } = await setup();
  await create().expect(403);
  for (const weightPercent of [12.5, 0, null]) {
    const body = { ...schedule, assessments: [{ ...schedule.assessments[0]!, weightPercent }] };
    await http
      .post(base)
      .set(server.approve('chronostudy_create', body, '', undefined, 'stamp'))
      .send(body)
      .expect(422);
  }
  const id = randomUUID();
  const change = { schedule, missedSessionIds: [] };
  await http
    .post(base + '/' + id + '/reajustes')
    .set(server.approve('chronostudy_revise', change, id, undefined, 'stamp'))
    .send(change)
    .expect(404);
  expect(calls).toEqual([]);
});

it('rejects changes to versions, dates, weights and class times after confirmation without reserving a key', async () => {
  const { server, agenda, exam, schedule, create, headers, count, at } = await setup();
  const approval = await headers();
  for (const delta of [
    { version: 2 },
    { dueAt: at(11) },
    { weightPercent: 12.5 },
    { weightPercent: 0 },
    { weightPercent: null },
  ]) {
    const before = structuredClone(exam);
    Object.assign(exam, delta);
    await create(schedule, approval).expect(409);
    Object.assign(exam, before);
  }
  agenda.data.classes[0].endAt = at(4.5);
  await create(schedule, approval).expect(409);
  expect(await count()).toBe(0);
  expect(await server.db.receipt.count({ where: { ownerId: server.ownerId } })).toBe(0);
});

it('warns after a mapped event, refuses obsolete G1 data and only revises after a fresh confirmation', async () => {
  const { server, schedule, exam, create, headers, count, query, preview, http, at, calls } = await setup();
  const approval = await headers();
  const parent: Plan = (await create(schedule, approval).expect(201)).body.data;
  const tracker = server.app.get(ChangeTracker);
  const mapping = {
    ownerId: server.ownerId,
    periodId: schedule.periodId,
    evaluationId: exam.evaluationId,
    resourceId: event.resourceId,
    type: event.type,
  };
  const notice = { ...event, resourceVersion: 2 };
  expect(tracker.invalidates(notice, null)).toBe(false);
  expect((await query(parent.planId)).body.meta.warnings.join(' ')).not.toContain('agenda');
  expect(tracker.invalidates(notice, mapping)).toBe(true);
  expect(tracker.invalidates(notice, mapping)).toBe(false);
  calls.length = 0;
  const prior = (await query(parent.planId).expect(200)).body;
  expect(prior.data).toEqual(parent);
  expect(prior.meta.warnings.join(' ')).toContain('agenda');
  expect((await query(parent.planId + '/calendario')).body.meta.warnings.join(' ')).toContain('agenda');
  expect(calls).toEqual([]);
  expect(await count()).toBe(1);
  const revise = async () => {
    const body = { schedule, missedSessionIds: [] };
    const grant = server.approve('chronostudy_revise', body, parent.planId, undefined, await preview());
    calls.length = 0;
    return http
      .post(base + '/' + parent.planId + '/reajustes')
      .set(grant)
      .send(body);
  };
  expect((await revise()).status).toBe(409);
  exam.version = 2;
  exam.dueAt = at(4.5);
  schedule.assessments[0]!.dueAt = exam.dueAt;
  const revised = await revise();
  expect(revised.status).toBe(201);
  expect(calls).toHaveLength(2);
  const child: Plan = revised.body.data;
  expect(child.planId).not.toBe(parent.planId);
  expect(child.sessions.every((s) => Date.parse(s.interval.end) <= Date.parse(exam.dueAt))).toBe(true);
  expect((await query(child.planId)).body.meta.warnings.join(' ')).not.toContain('agenda');
  expect((await query(parent.planId)).body.data).toEqual(parent);
  expect(await count()).toBe(2);
});

it('stops on provider denial or failure and accepts a separately confirmed manual request', async () => {
  const { state, schedule, create, headers, count, calls } = await setup();
  const approval = await headers();
  calls.length = 0;
  state.status = 403;
  await create(schedule, approval).expect(403);
  state.status = 503;
  expect((await create(schedule, approval).expect(503)).body.code).toBe('MANUAL_ENTRY_AVAILABLE');
  expect(await count()).toBe(0);
  await create({ ...schedule, source: 'manual' }).expect(201);
  expect(calls).toHaveLength(2);
});

it('cancels a pending G1 request on verified revocation', async () => {
  const { server, state, schedule, create, headers, count, started } = await setup();
  const approval = await headers();
  state.hold = true;
  const reply = create(schedule, approval).then((r) => r);
  await Promise.race([
    started.promise,
    reply.then(() => {
      throw new Error('No academic lookup started');
    }),
  ]);
  await server.revoke(server.ownerId);
  expect((await reply).status).toBe(403);
  expect(await count()).toBe(0);
});

it('forgets mapped notices as well as saved plans on verified revocation', async () => {
  const { server, schedule, exam, headers, create, count } = await setup();
  const approval = await headers();
  await create(schedule, approval).expect(201);
  const tracker = server.app.get(ChangeTracker);
  const mapping = {
    ownerId: server.ownerId,
    periodId: schedule.periodId,
    evaluationId: exam.evaluationId,
    resourceId: event.resourceId,
    type: event.type,
  };
  const reference = { generatedAt: Date.now(), exams: [{ evaluationId: exam.evaluationId, version: 1 }] };
  expect(tracker.invalidates({ ...event, resourceVersion: 2 }, mapping)).toBe(true);
  expect(tracker.stale(server.ownerId, schedule.periodId, reference)).toBe(true);
  await server.revoke(server.ownerId);
  expect(await count()).toBe(0);
  expect(tracker.stale(server.ownerId, schedule.periodId, reference)).toBe(false);
  await create(schedule, approval).expect(403);
});

it('denies an unmapped period before contacting the provider', async () => {
  const { server, schedule, create, calls } = await setup();
  const body = { ...schedule, periodId: 'not-authorized' };
  await create(body, server.approve('chronostudy_create', body, '', undefined, 'stamp')).expect(403);
  expect(calls).toEqual([]);
});

it('returns one plan for concurrent copies of the same linked submission', async () => {
  const { schedule, create, headers, count } = await setup();
  const approval = await headers();
  const results = await Promise.all([
    create(schedule, approval).expect(201),
    create(schedule, approval).expect(201),
  ]);
  expect(results[0].body.data).toEqual(results[1].body.data);
  expect(await count()).toBe(1);
});

async function withTutoring(permission = true) {
  const bearer = 'Bearer ' + randomUUID();
  const withdraw = new AbortController();
  const calls: string[] = [];
  const state = { version: 1, cancelled: false, status: 200, partial: false, hold: false };
  const pending = Promise.withResolvers<void>();
  const grant = {
    ownerId: '',
    scope: 'boomerang:read' as const,
    signal: withdraw.signal,
    expiresAt: Date.now() + 60_000,
    get: (path: string, init: RequestInit) =>
      fetch(new URL(path, origin), { ...init, headers: { authorization: bearer } }),
  };
  const forStudent = vi.fn((owner: string, scope: string) =>
    owner === grant.ownerId && scope === grant.scope ? grant : null,
  );
  const baseSetup = await setup(true, { forStudent }, permission);
  const { at, schedule, server } = baseSetup;
  grant.ownerId = server.ownerId;
  const timeZone = 'America/Caracas';
  const provider = createServer((req, res) => {
    if (req.method !== 'GET' || req.headers.authorization !== bearer) return res.writeHead(403).end();
    const path = req.url!;
    calls.push(path);
    const availability = path.startsWith('/api/v1/boomerang/disponibilidad?');
    const confirmed = path === '/api/v1/boomerang/intercambios?state=confirmed&limit=50';
    if (!availability && !confirmed && path !== '/api/v1/boomerang/intercambios?state=scheduled&limit=50')
      return res.writeHead(404).end();
    if (confirmed && state.hold) {
      pending.resolve();
      return;
    }
    const exchange = {
      exchangeId: 'private-exchange',
      version: state.version,
      state: 'confirmed',
      sessions: [
        {
          sessionId: 'private-session',
          startAt: at(4),
          endAt: at(6),
          timeZone,
          state: 'proposed',
          teacher: { displayName: 'Private tutor' },
          meetingUrl: 'https://example.invalid/private',
        },
      ],
    };
    const data = availability
      ? {
          from: at(2),
          to: at(5),
          timeZone,
          minMinutes: 60,
          windows: [],
          basis: { source: 'google_calendar_freebusy', readAt: at(0) },
        }
      : { items: confirmed && !state.cancelled ? [exchange] : [], page: { nextCursor: null } };
    const meta = { completeness: state.partial ? 'partial' : 'complete', missingFields: [], warnings: [] };
    res
      .writeHead(availability ? 200 : state.status, { 'content-type': 'application/json' })
      .end(JSON.stringify({ data, meta }));
  });
  provider.listen(0, '127.0.0.1');
  await once(provider, 'listening');
  onTestFinished(async () => {
    provider.closeAllConnections();
    await new Promise<void>((resolve) => provider.close(() => resolve()));
  });
  const origin = 'http://127.0.0.1:' + (provider.address() as AddressInfo).port;
  const select = async () => {
    const { stamp } = await previewTutoring(server.ownerId, schedule, boomerangReader(grant, grant.get));
    return stamp!;
  };
  const manual = { ...schedule, source: 'manual' as const };
  const approve = (tutoringStamp: string) =>
    server.approve('chronostudy_create', manual, '', undefined, { tutoringStamp });
  return {
    ...baseSetup,
    grant,
    tutoringCalls: calls,
    state,
    withdraw,
    pending,
    select,
    approve,
    manual,
    open: forStudent,
  };
}

it('rechecks both providers, preserves personal time and releases only cancelled tutoring on revision', async () => {
  const { server, schedule, at, create, preview, count, http, query, state, select, tutoringCalls } =
    await withTutoring();
  const { approve } = server;
  const selection = { academicStamp: await preview(), tutoringStamp: await select() };
  const grant = approve('chronostudy_create', schedule, '', undefined, selection);
  expect(await count()).toBe(0);
  const parent: Plan = (await create(schedule, grant).expect(201)).body.data;
  expect(tutoringCalls).toHaveLength(6);
  expect(parent.free).toEqual([{ start: at(2), end: at(2.5) }]);
  expect(parent.effort[0]?.unscheduledMinutes).toBe(50);
  expect(parent.sessions.map((s) => s.interval)).toEqual(parent.free);
  const row = await server.db.studyPlan.findUniqueOrThrow({ where: { id: parent.planId } });
  expect(JSON.stringify(row)).not.toMatch(
    /Private tutor|confirmed|Private name|private-session|private-exchange|example.invalid/,
  );
  expect(row.schedule).toMatchObject({ busy: schedule.busy });

  const change = { schedule, missedSessionIds: [] };
  const revise = (binding: typeof selection) =>
    http
      .post(base + '/' + parent.planId + '/reajustes')
      .set(approve('chronostudy_revise', change, parent.planId, undefined, binding))
      .send(change);
  state.version++;
  expect((await revise(selection).expect(409)).body.code).toBe('RECONFIRM_TUTORING');
  const previous = await select();
  state.cancelled = true;
  await revise({ ...selection, tutoringStamp: previous }).expect(409);
  expect(await count()).toBe(1);
  const child: Plan = (await revise({ ...selection, tutoringStamp: await select() }).expect(201)).body.data;
  expect(child.free).toEqual([...parent.free, { start: at(4), end: at(5) }]);
  expect(child.effort[0]?.unscheduledMinutes).toBe(0);
  expect(child.sessions.some((s) => s.interval.start >= at(4))).toBe(true);
  expect((await query(parent.planId).expect(200)).body.data).toEqual(parent);
  expect(await count()).toBe(2);
});

it('uses a confirmed exchange without SyncAcademia and replays without any additional lookup', async () => {
  const { manual, at, create, select, approve, state, tutoringCalls, calls, count } = await withTutoring();
  const headers = approve(await select());
  const plan = (await create(manual, headers).expect(201)).body.data;
  expect(plan.free).toEqual([{ start: at(2), end: at(3) }]);
  state.status = 404;
  expect((await create(manual, headers).expect(201)).body.data).toEqual(plan);
  expect(calls).toEqual([]);
  expect(tutoringCalls).toHaveLength(6);
  expect(await count()).toBe(1);
});

it('does not open a tutoring reader without permission or on a separately approved manual plan', async () => {
  const { manual, approve, create, open, tutoringCalls, at } = await withTutoring(false);
  await create(manual, approve('a'.repeat(64))).expect(403);
  const result = await create(manual).expect(201);
  expect(result.body.data.free.at(-1)).toEqual({ start: at(4), end: at(5) });
  expect(open).not.toHaveBeenCalled();
  expect(tutoringCalls).toEqual([]);
});

it('rejects an unknown parent or withdrawn confirmation before contacting Boomerang', async () => {
  const { manual, approve, server, create, http, open, tutoringCalls, count } = await withTutoring();
  const stamp = 'a'.repeat(64);
  const approval = approve(stamp);
  server.cancel(approval);
  await create(manual, approval).expect(403);
  const parentId = randomUUID();
  const change = { schedule: manual, missedSessionIds: [] };
  const headers = server.approve('chronostudy_revise', change, parentId, undefined, { tutoringStamp: stamp });
  await http
    .post(base + '/' + parentId + '/reajustes')
    .set(headers)
    .send(change)
    .expect(404);
  expect(open).not.toHaveBeenCalled();
  expect(tutoringCalls).toHaveLength(0);
  expect(await count()).toBe(0);
});

it('rejects missing, foreign or expired Boomerang grants without an upstream request', async () => {
  const { manual, grant, approve, server, create, open, tutoringCalls, count } = await withTutoring();
  const approval = approve('a'.repeat(64));
  for (const wrong of [null, { ...grant, ownerId: server.other }, { ...grant, expiresAt: Date.now() - 1 }]) {
    open.mockReturnValueOnce(wrong);
    expect((await create(manual, approval).expect(403)).body.code).toBe('TUTORING_ACCESS_DENIED');
  }
  expect(tutoringCalls).toHaveLength(0);
  expect(await count()).toBe(0);
});

it('preserves the manual option without writing a receipt if the exchange API is missing or partial', async () => {
  const { server, manual, create, state, approve, count } = await withTutoring();
  const headers = approve('b'.repeat(64));
  state.status = 404;
  expect((await create(manual, headers).expect(503)).body.code).toBe('MANUAL_ENTRY_AVAILABLE');
  state.status = 200;
  state.partial = true;
  await create(manual, headers).expect(503);
  expect(await count()).toBe(0);
  expect(await server.db.receipt.count({ where: { ownerId: server.ownerId } })).toBe(0);
  await create(manual).expect(201);
});

it('refuses an approved tutoring selection when the platform has no Boomerang adapter', async () => {
  const { server, schedule, create, count } = await setup(false, undefined, true);
  const manual = { ...schedule, source: 'manual' as const };
  const headers = server.approve('chronostudy_create', manual, '', undefined, {
    tutoringStamp: 'c'.repeat(64),
  });
  await create(manual, headers).expect(503);
  expect(await count()).toBe(0);
});

it('interrupts an exchange lookup on grant withdrawal before saving a plan', async () => {
  const { manual, approve, create, state, pending, withdraw, count } = await withTutoring();
  state.hold = true;
  const response = create(manual, approve('d'.repeat(64))).then((r) => r);
  await Promise.race([
    pending.promise,
    response.then(() => {
      throw new Error('No tutoring lookup started');
    }),
  ]);
  withdraw.abort();
  expect((await response).status).toBe(403);
  expect(await count()).toBe(0);
});
