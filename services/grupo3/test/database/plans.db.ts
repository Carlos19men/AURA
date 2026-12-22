import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import request from 'supertest';
import ICAL from 'ical.js';
import { contract } from '../../src/contracts.js';
import type { Plan, Schedule } from '../../src/chronostudy/planner.js';
import { testServer } from './platform.js';

let server: Awaited<ReturnType<typeof testServer>>;
beforeEach(async () => {
  server = await testServer();
});
afterEach(async () => {
  await server?.close();
});
const base = '/api/v1/chronostudy/planes';
const body: Schedule = {
  source: 'manual',
  periodId: 'term-test',
  asOf: '2032-01-01T12:00:00Z',
  windows: [{ start: '2032-01-05T08:30:00-04:00', end: '2032-01-05T10:00:00-04:00' }],
  busy: [],
  assessments: [
    {
      evaluationId: 'e1',
      topic: 'Grafos, teoría',
      dueAt: '2032-01-09T08:00:00-04:00',
      weightPercent: 20,
      difficulty: 3,
      mastery: 2,
    },
  ],
  minimumMinutes: 25,
};
const valid = contract<Plan>('chronostudy', 'Plan');
const validProblem = contract('chronostudy', 'Problem');
const validCalendar = contract('chronostudy', 'Calendar');
const api = () => request(server.app.getHttpServer());
const get = (path: string, owner = server.ownerId) => api().get(path).set('Authorization', owner);
const create = (input = body, headers = server.approve('chronostudy_create', input)) =>
  api().post(base).set(headers).send(input);

it('replays a committed plan after a lost response, rejects altered or revoked access and preserves the original', async () => {
  const headers = server.approve('chronostudy_create', body);
  const responses = await Promise.all([create(body, headers), create(body, headers), create(body, headers)]);
  expect(responses.map((r) => r.status)).toEqual([201, 201, 201]);
  const plan = responses[0]!.body.data;
  expect(valid(plan), JSON.stringify(valid.errors)).toBe(true);
  const path = base + '/' + plan.planId;
  expect((await create(body, headers)).body.data).toEqual(plan);
  expect(await server.db.studyPlan.count({ where: { ownerId: server.ownerId } })).toBe(1);
  const changed = { ...body, minimumMinutes: 30 };
  await create(changed, headers).expect(403);
  await create(changed, server.approve('chronostudy_create', changed, '', headers['Idempotency-Key'])).expect(
    409,
  );
  expect((await get(path).expect(200)).body.data).toEqual(plan);
  await get(path, server.other).expect(404);
  await get(path + '/calendario', server.other).expect(404);
  const receipt = await server.db.receipt.findFirstOrThrow({ where: { ownerId: server.ownerId } });
  expect(JSON.stringify(receipt)).not.toContain('Grafos');
  expect(responses.map((r) => r.body.meta.requestId)).toContain(receipt.requestId);
  await server.revoke(server.ownerId);
  expect(await server.db.receipt.count({ where: { ownerId: server.ownerId } })).toBe(0);
  expect(await server.db.studyPlan.count({ where: { ownerId: server.ownerId } })).toBe(0);
  await get(path).expect(403);
  await create(body, headers).expect(403);
});

it('rejects malformed input, expired plans and unconfirmed writes', async () => {
  const missing = await api().post(base).set('Authorization', server.ownerId).send(body).expect(400);
  expect(validProblem(missing.body)).toBe(true);
  await create({ ...body, periodId: '' }).expect(422);
  await create({ ...body, windows: [{ start: body.windows[0]!.end, end: body.windows[0]!.start }] }).expect(
    422,
  );
  await create({ ...body, assessments: [...body.assessments, ...body.assessments] }).expect(422);
  await create({ ...body, assessments: [{ ...body.assessments[0]!, weightPercent: 0 }] }).expect(422);
  await create({ ...body, source: 'syncacademia' }).expect(503);
  const result = await create().expect(201);
  const { planId, expiresAt } = result.body.data;
  const row = await server.db.studyPlan.findUniqueOrThrow({ where: { id: planId } });
  expect(Math.abs(Date.parse(expiresAt) - row.createdAt.getTime() - 30 * 86400000)).toBeLessThan(5000);
  await server.db.studyPlan.update({ where: { id: planId }, data: { expiresAt: new Date(0) } });
  await get(base + '/' + planId).expect(404);
  await get(base + '/' + planId + '/calendario').expect(404);
});

it('returns an empty plan and a valid empty calendar for a fully occupied window', async () => {
  const response = await create({ ...body, busy: body.windows }).expect(201);
  expect(response.body.meta).toMatchObject({ completeness: 'partial', missingFields: ['sessions'] });
  expect(response.body.data.sessions).toEqual([]);
  expect(response.body.data.effort[0].unscheduledMinutes).toBe(80);
  const { data } = (await get(base + '/' + response.body.data.planId + '/calendario').expect(200)).body;
  expect(validCalendar(data)).toBe(true);
  expect(new ICAL.Component(ICAL.parse(data.content)).getAllSubcomponents('vevent')).toHaveLength(0);
});

it('keeps a revision separate, rejects foreign sessions and exports the selected calendar in Caracas time', async () => {
  const parent = (await create().expect(201)).body.data as Plan;
  const path = base + '/' + parent.planId;
  const revision = {
    schedule: {
      ...body,
      windows: [{ start: '2032-01-02T08:30:00-04:00', end: '2032-01-02T10:00:00-04:00' }],
      assessments: [{ ...body.assessments[0]!, dueAt: '2032-01-03T12:00:00Z' }],
    },
    missedSessionIds: [parent.sessions[0]!.sessionId],
  };
  const revise = (input: typeof revision) =>
    api()
      .post(path + '/reajustes')
      .set(server.approve('chronostudy_revise', input, parent.planId))
      .send(input);
  await revise({ ...revision, missedSessionIds: ['unknown'] }).expect(422);
  await api()
    .post(path + '/reajustes')
    .set('Authorization', server.ownerId)
    .send(revision)
    .expect(400);
  expect(await server.db.studyPlan.count({ where: { ownerId: server.ownerId } })).toBe(1);
  const child = (await revise(revision).expect(201)).body.data as Plan;
  expect(child.planId).not.toBe(parent.planId);
  expect(valid(child)).toBe(true);
  expect(child.sessions.every((s) => Date.parse(s.interval.end) <= Date.parse('2032-01-03T12:00:00Z'))).toBe(
    true,
  );
  expect((await get(path)).body.data).toEqual(parent);
  const local = new Intl.DateTimeFormat('es-VE', {
    timeZone: 'America/Caracas',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  });
  for (const plan of [parent, child]) {
    const { data, meta } = (await get(base + '/' + plan.planId + '/calendario').expect(200)).body;
    expect(validCalendar(data)).toBe(true);
    expect(meta.warnings.join(' ')).toContain('importar');
    const entries = new ICAL.Component(ICAL.parse(data.content))
      .getAllSubcomponents('vevent')
      .map((c) => new ICAL.Event(c));
    expect(entries).toHaveLength(2);
    expect(entries.map((e) => e.summary)).toEqual(['Grafos, teoría', 'Grafos, teoría']);
    expect(
      entries.flatMap((e) => [local.format(e.startDate.toJSDate()), local.format(e.endDate.toJSDate())]),
    ).toEqual(['08:30', '09:10', '09:20', '10:00']);
    expect(entries.map((e) => e.startDate.toJSDate().toISOString())).toEqual(
      plan.sessions.map((s) => s.interval.start),
    );
  }
});

it('preserves a missed session and reports the shortfall at the 30-assessment limit', async () => {
  const slot = (day: number) => ({
    start: '2032-01-0' + day + 'T08:30:00-04:00',
    end: '2032-01-0' + day + 'T10:00:00-04:00',
  });
  const schedule = {
    ...body,
    assessments: Array.from({ length: 30 }, (_, index) => ({
      ...body.assessments[0]!,
      evaluationId: 'e' + index,
    })),
  };
  const initial = await create(schedule).expect(201);
  const parent: Plan = initial.body.data;
  const path = base + '/' + parent.planId;
  const missed = parent.sessions[0]!;
  const minutes = ({ interval }: Plan['sessions'][number]) =>
    (Date.parse(interval.end) - Date.parse(interval.start)) / 60000;
  expect(minutes(missed)).toBe(40);

  // The first session was missed and the second one was completed before the revision.
  const clock = vi.spyOn(Date, 'now').mockReturnValue(Date.parse(slot(5).end) + 60000);
  try {
    const change = {
      schedule: {
        ...schedule,
        windows: [slot(5), slot(6)],
        busy: [{ start: '2032-01-06T09:10:00-04:00', end: '2032-01-06T09:20:00-04:00' }],
      },
      missedSessionIds: [missed.sessionId],
    };
    const headers = server.approve('chronostudy_revise', change, parent.planId);
    const revise = () =>
      api()
        .post(path + '/reajustes')
        .set(headers)
        .send(change)
        .expect(201);
    const reply = await revise();
    const child: Plan = reply.body.data;
    expect(child.planId).not.toBe(parent.planId);
    expect(child.effort[0]).toMatchObject({
      evaluationId: missed.evaluationId,
      estimatedMinutes: 40,
      unscheduledMinutes: 0,
    });
    expect(child.sessions.map((s) => s.evaluationId)).toContain(missed.evaluationId);
    for (const [response, day, outstanding] of [
      [initial, 5, 2320],
      [reply, 6, 2280],
    ] as const) {
      const plan: Plan = response.body.data;
      expect(valid(plan)).toBe(true);
      expect(response.body.meta).toMatchObject({ completeness: 'partial', missingFields: ['sessions'] });
      expect(response.body.meta.warnings.join(' ')).toContain('sin asignar');
      expect(plan.effort).toHaveLength(30);
      expect(plan.effort.reduce((sum, e) => sum + e.unscheduledMinutes, 0)).toBe(outstanding);
      expect(plan.sessions.map(minutes)).toEqual([40, 40]);
      const [first, second] = plan.sessions.map((s) => s.interval);
      expect(Date.parse(first!.start)).toBe(Date.parse(slot(day).start));
      expect(Date.parse(second!.start) - Date.parse(first!.end)).toBe(10 * 60000);
      expect(Date.parse(second!.end)).toBe(Date.parse(slot(day).end));
      expect(Date.parse(second!.end)).toBeLessThan(Date.parse(schedule.assessments[0]!.dueAt));
    }
    expect((await revise()).body.data).toEqual(child);
    expect((await get(path).expect(200)).body.data).toEqual(parent);
    expect(await server.db.studyPlan.count({ where: { ownerId: server.ownerId } })).toBe(2);
  } finally {
    clock.mockRestore();
  }
});

it('keeps plans and downloads private across cancellation, session expiry and account changes', async () => {
  const grant = server.approve('chronostudy_create', body);
  server.cancel(grant);
  await create(body, grant).expect(403);
  const where = { ownerId: server.ownerId };
  expect(await server.db.studyPlan.count({ where })).toBe(0);
  expect(await server.db.receipt.count({ where })).toBe(0);
  const parent: Plan = (await create().expect(201)).body.data;
  const path = base + '/' + parent.planId;
  const change = { schedule: body, missedSessionIds: [] };
  const revision = server.approve('chronostudy_revise', change, parent.planId);
  server.cancel(revision);
  await api()
    .post(path + '/reajustes')
    .set(revision)
    .send(change)
    .expect(403);
  for (const url of [path, path + '/calendario']) {
    await get(url, server.expired).expect(401);
    await get(url, server.other).expect(404);
    await get(url).expect(200);
  }
  expect(await server.db.studyPlan.count({ where })).toBe(1);
  expect(await server.db.receipt.count({ where })).toBe(1);
});
