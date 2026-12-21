import { afterEach, beforeEach, expect, it } from 'vitest';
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
