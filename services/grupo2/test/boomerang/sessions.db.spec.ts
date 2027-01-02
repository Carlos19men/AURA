import { randomUUID } from 'node:crypto';
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { credit, disabledRules } from '../../src/boomerang/points/points.js';
import { candidates } from '../../src/boomerang/rounds/repository.js';
import { Sessions } from '../../src/boomerang/sessions/sessions.js';
import { SessionWorker } from '../../src/boomerang/sessions/worker.js';
import { CONFIRMATIONS, type LocalConfirmations } from '../../src/shared/confirmations.js';
import { fingerprint } from '../../src/shared/fingerprint.js';
import { type OperationId, policyOf } from '../../src/shared/operations.js';
import { contractError, NOW, type Reply, signToken } from '../http/harness.js';
import { at, startExchanges } from './exchange-fixture.js';

const { app, clock, send, jobs, exchange, close } = await startExchanges();
const sessions = app.get<Sessions>(Sessions);
afterAll(close);
beforeEach(() => { clock.now = NOW; });

const end = at(72.75);
const deadline = at(72.75 + 7 * 24);
const yes = (rating: number) => ({ held: true, rating });
const no = { held: false, rating: null };
const balance = 'boomerang_consultar_balance';
const points = 'boomerang_consultar_puntos';
const movements = 'boomerang_listar_movimientos_puntos';

async function drain() {
  for (let i = 0; i < 200; i++) if (!await sessions.tick()) return;
  throw new Error('Session worker did not finish');
}

function headers(operation: OperationId, participant: string) {
  const { service, permission } = policyOf(operation);
  const token = signToken({ aud: service, scope: permission, sub: participant + '-private' }, { now: clock.now });
  return { authorization: 'Bearer ' + token };
}

function checked(operation: OperationId, reply: Reply) {
  const { status, body } = reply;
  const error = contractError(operation, status, body);
  if (error) throw new Error(error);
  return { status, code: body.code, data: body.data };
}

async function read(participant: string, operation: typeof balance | typeof points | typeof movements, query = '', status = 200) {
  const reply = await send('GET', policyOf(operation).path + query, headers(operation, participant));
  expect(reply.status).toBe(status);
  if (status === 200) expect(reply.headers.get('cache-control')).toContain('no-store');
  return checked(operation, reply).data;
}

async function rate(sessionId: string, participant: string, body: object, extra: Record<string, string> = {}) {
  const operation = 'boomerang_valorar_sesion';
  const confirmation = randomUUID();
  app.get<LocalConfirmations>(CONFIRMATIONS).grant(confirmation, {
    operationId: operation, subject: participant + '-private', expiresAt: new Date(+clock.now + 60_000),
    inputFingerprint: fingerprint({ path: { sessionId }, query: {}, body }),
  });
  return checked(operation, await send('POST', `/api/v1/boomerang/sesiones/${sessionId}/valoracion`, {
    ...headers(operation, participant), 'x-confirmation-id': confirmation, 'idempotency-key': randomUUID(), ...extra,
  }, body));
}

// The first lesson lasts 45 minutes. The third member belongs to the exchange but not to that lesson.
async function scheduled() {
  const x = await exchange({ state: 'scheduled', answers: ['accepted', 'accepted', 'accepted'] });
  const id = x.id + '-0';
  await jobs.transaction(db => db.$executeRaw`UPDATE grupo2.sessions SET end_at=${end} WHERE id=${id}`);
  return { x, id, teacher: x.people[0]!, learner: x.people[1]!, third: x.people[2]! };
}

describe('BM-08 · session completion', () => {
  it('closes only ended lessons, sends two private notices once and closes the exchange on the last lesson', async () => {
    const { x, id, teacher, learner } = await scheduled();
    clock.now = new Date(+end - 1);
    expect(await rate(id, learner, yes(5))).toMatchObject({ status: 409, code: 'STATE_CONFLICT' });
    await drain();
    expect((await x.read()).sessions[0]).toMatchObject({ state: 'scheduled' });
    clock.now = end;
    await Promise.all([sessions.tick(), sessions.tick()]);
    await drain();
    expect(await x.read()).toMatchObject({ state: 'scheduled', sessions: [{ state: 'completed' }, { state: 'scheduled' }] });
    expect(await read(teacher, balance)).toMatchObject({ hoursTaught: 0.75, hoursReceived: 0, balanceHours: 0.75, completedSessions: 1 });
    expect(await read(learner, balance)).toMatchObject({ hoursTaught: 0, hoursReceived: 0.75, balanceHours: -0.75, completedSessions: 1 });
    clock.now = at(75);
    await drain();
    await drain();
    const view = await x.read();
    expect(view.state).toBe('completed');
    expect(await x.notices()).toEqual([0, 1, 2].map(i => `${view.version} completed ${i}`));
    const notices = await jobs.transaction(db => db.$queryRaw<{ event_id: string; recipient: string; payload: { data: unknown } }[]>`
      SELECT event_id, recipient, payload FROM grupo2.outbox WHERE resource_id=${id} ORDER BY recipient`);
    expect(new Set(notices.map(n => n.event_id)).size).toBe(2);
    expect(notices.map(n => n.recipient)).toEqual([teacher + '-private', learner + '-private']);
    for (const { recipient, payload } of notices) {
      expect(payload).toMatchObject({ type: 'boomerang.sesion.finalizada.v1', resourceId: id, resourceVersion: 1 });
      expect(payload.data).toEqual({ ownerId: recipient, exchangeId: x.id, ratingDueAt: deadline.toISOString() });
    }
  });

  it('closes on a rating before the worker, then races the next rating against the worker without duplicate notices', async () => {
    const { x, id, teacher, learner, third } = await scheduled();
    clock.now = end;
    expect((await rate(id, learner, yes(5))).status).toBe(200);
    expect((await x.read(1)).sessions[0]).toMatchObject({ state: 'completed', myRating: yes(5) });
    const next = x.id + '-1';
    clock.now = at(74);
    const [report] = await Promise.all([rate(next, third, yes(4)), sessions.tick()]);
    expect(report.status).toBe(200);
    await drain();
    expect((await x.read(2)).sessions[0]).toMatchObject({ state: 'completed', myRating: yes(4) });
    const notices = await jobs.transaction(db => db.$queryRaw<{ resource_id: string; recipient: string }[]>`
      SELECT resource_id, recipient FROM grupo2.outbox WHERE resource_id IN (${id},${next}) ORDER BY resource_id,recipient`);
    expect(notices).toEqual([
      { resource_id: id, recipient: teacher + '-private' }, { resource_id: id, recipient: learner + '-private' },
      { resource_id: next, recipient: learner + '-private' }, { resource_id: next, recipient: third + '-private' },
    ]);
  });

  it('uses one final version when the last lesson closes with a negative report before the worker', async () => {
    const { x, third } = await scheduled();
    clock.now = at(74);
    await drain();
    const before = await x.read(2);
    expect(before).toMatchObject({ state: 'scheduled', sessions: [{ state: 'completed' }, { state: 'scheduled' }] });
    clock.now = at(75);
    expect((await rate(x.id + '-2', third, no)).status).toBe(200);
    await drain();
    const after = await x.read(2);
    expect(after).toMatchObject({ state: 'completed', version: before.version + 1,
      sessions: [{ state: 'completed' }, { state: 'not_held', myRating: no }] });
    expect(await x.notices()).toEqual([0, 1, 2].map(i => `${after.version} completed ${i}`));
  });

  it('honours an ended lesson after a cancellation, without reopening the exchange or paying for future lessons', async () => {
    const { x, id, teacher, learner } = await scheduled();
    clock.now = at(73);
    expect((await x.cancel(0, { expectedVersion: 1, reason: null })).status).toBe(200);
    await drain();
    expect(await x.read()).toMatchObject({ state: 'cancelled', sessions: [{ state: 'completed' }, { state: 'cancelled' }] });
    clock.now = at(76);
    expect(await rate(x.id + '-1', learner, yes(5))).toMatchObject({ status: 409 });
    clock.now = at(76 + 7 * 24);
    await drain();
    expect(await read(teacher, movements)).toMatchObject({ items: [{ source: { id }, points: 45 }] });
    expect(await read(learner, points)).toMatchObject({ balance: 0 });
    expect(await x.stored()).toMatchObject({ state: 'cancelled' });
  });
});

describe('BM-08 · one confirmed report per participant', () => {
  it('checks input and session membership, scopes replay to the current owner and reveals only myRating', async () => {
    const { x, id, teacher, learner, third } = await scheduled();
    clock.now = end;
    await drain();
    for (const body of [yes(0), yes(6), { held: true, rating: null }, { held: false, rating: 4 }]) {
      expect(await rate(id, learner, body)).toMatchObject({ status: 422 });
    }
    expect(await rate(id, third, yes(5))).toMatchObject({ status: 404 });
    expect(await rate(id, learner, yes(5), { 'x-confirmation-id': randomUUID() })).toMatchObject({ status: 403 });
    const key = { 'idempotency-key': randomUUID() };
    const first = await rate(id, learner, yes(5), key);
    expect(first).toMatchObject({ status: 200, data: { sessionId: id, held: true, rating: 5, recordedAt: end.toISOString() } });
    clock.now = at(73);
    expect(await rate(id, learner, yes(5), key)).toEqual(first);
    expect(await rate(id, learner, no, key)).toMatchObject({ status: 409, code: 'VERSION_OR_IDEMPOTENCY_CONFLICT' });
    expect(await rate(id, learner, no)).toMatchObject({ status: 409, code: 'STATE_CONFLICT' });
    expect((await x.read(1)).sessions[0]).toMatchObject({ myRating: first.data });
    expect((await x.read(0)).sessions[0]).toMatchObject({ myRating: null });
    expect(await read(teacher, balance)).toMatchObject({ reputation: { ratingsCount: 1, average: null } });
    await jobs.transaction(db => db.$executeRaw`UPDATE grupo2.profiles SET owner=${learner + '-new'} WHERE participant_id=${learner}`);
    expect(await rate(id, learner, yes(5), key)).toMatchObject({ status: 404 });
  });

  it('serializes concurrent ratings and credits the teacher only once after both affirm', async () => {
    const { id, teacher, learner } = await scheduled();
    clock.now = end;
    await drain();
    const [answer, ...competing] = await Promise.all([
      rate(id, teacher, yes(5)), rate(id, learner, yes(3)), rate(id, learner, yes(4)),
    ]);
    expect(answer.status).toBe(200);
    expect(competing.map(r => r.status).sort((a, b) => a - b)).toEqual([200, 409]);
    expect(await read(teacher, points)).toMatchObject({ balance: 45, earnedTotal: 45, transferable: false,
      rules: { rulesVersion: 'simulation-v1', pointsPerTaughtMinute: 1, pointsPerMaterialContribution: null } });
    expect(await read(learner, points)).toMatchObject({ balance: 0 });
    clock.now = deadline;
    await drain();
    expect(await read(teacher, movements)).toMatchObject({ items: [{ kind: 'session_taught', source: { kind: 'session', id }, points: 45 }] });
  });

  it('credits the learner-confirmed lesson once and preserves its original time through settlement', async () => {
    const { id, learner, teacher } = await scheduled();
    clock.now = end;
    expect((await rate(id, learner, yes(4))).status).toBe(200);
    const entry = await read(teacher, movements);
    expect(entry).toMatchObject({ items: [{ points: 45, source: { id }, occurredAt: end.toISOString() }] });
    expect(await read(teacher, points)).toMatchObject({ balance: 45, earnedTotal: 45 });
    clock.now = deadline;
    await drain();
    expect(await read(teacher, movements)).toEqual(entry);
    clock.now = new Date(+deadline - 1);
    expect((await rate(id, teacher, no)).status).toBe(409);
  });

  it('a teacher cannot self-credit and delayed processing uses the end of the rating window', async () => {
    const { id, teacher } = await scheduled();
    clock.now = end;
    expect((await rate(id, teacher, yes(5))).status).toBe(200);
    expect(await read(teacher, points)).toMatchObject({ balance: 0 });
    clock.now = new Date(+deadline + 100_000);
    await drain();
    expect(await read(teacher, movements)).toMatchObject({ items: [{ points: 45, occurredAt: deadline.toISOString() }] });
  });

  it.each([true, false])('a negative report excludes both hours and points in either order (positive first: %s)', async positiveFirst => {
    const { x, id, teacher, learner } = await scheduled();
    clock.now = end;
    await drain();
    const accept = () => rate(id, learner, yes(5));
    const deny = () => rate(id, teacher, no);
    expect((await (positiveFirst ? accept() : deny())).status).toBe(200);
    expect(await read(teacher, points)).toMatchObject({ balance: positiveFirst ? 45 : 0 });
    clock.now = new Date(+deadline - 1);
    expect((await (positiveFirst ? deny() : accept())).status).toBe(200);
    expect((await x.read()).sessions[0]).toMatchObject({ state: 'not_held', myRating: no });
    expect((await x.read(1)).sessions[0]).toMatchObject({ state: 'not_held', myRating: yes(5) });
    clock.now = deadline;
    await drain();
    expect(await read(teacher, balance)).toMatchObject({ hoursTaught: 0, reputation: { average: null, ratingsCount: 0 } });
    expect(await read(learner, balance)).toMatchObject({ hoursReceived: 0 });
    expect(await read(teacher, points)).toMatchObject({ balance: 0, earnedTotal: 0 });
    expect(await read(teacher, movements)).toEqual({ items: [], page: { nextCursor: null } });
  });

  it('rejects reports at the exclusive deadline and settles an unreported lesson exactly once', async () => {
    const { x, id, teacher } = await scheduled();
    clock.now = new Date(+deadline - 1);
    await drain();
    expect(await read(teacher, points)).toMatchObject({ balance: 0 });
    clock.now = deadline;
    expect(await rate(id, teacher, no)).toMatchObject({ status: 409, code: 'STATE_CONFLICT' });
    // Even an eligible session cannot generate real points while D08 remains open.
    await jobs.transaction(db => credit(db, id, deadline, disabledRules));
    expect(await read(teacher, points)).toMatchObject({ balance: 0 });
    await Promise.all([sessions.tick(), sessions.tick()]);
    await drain();
    expect(await read(teacher, points)).toMatchObject({ balance: 45, earnedTotal: 45 });
    // A replica with a slightly slower clock must not reopen an irreversible credit.
    clock.now = new Date(+deadline - 1);
    expect(await rate(id, teacher, no)).toMatchObject({ status: 409, code: 'STATE_CONFLICT' });
    expect((await x.read()).sessions[0]).toMatchObject({ state: 'completed', myRating: null });
    expect(await read(teacher, points)).toMatchObject({ balance: 45, earnedTotal: 45 });
  });
});

describe('BM-08 · reputation and local ledger', () => {
  it('keeps the average private until three reports and reconciles tied pages with the balance', async () => {
    const { id, teacher, learner } = await scheduled();
    // This teacher also took part in two later cycles, with different learners.
    async function another(start: number) {
      const x = await exchange({ state: 'scheduled', answers: ['accepted', 'accepted'], starts: [start, start + 1] });
      const previous = x.people[0]!;
      await jobs.transaction(async db => {
        await db.$executeRaw`INSERT INTO grupo2.exchange_members(exchange_id,participant_id,response)
          VALUES (${x.id},${teacher},'accepted')`;
        await db.$executeRaw`UPDATE grupo2.sessions SET teacher_id=${teacher} WHERE exchange_id=${x.id} AND teacher_id=${previous}`;
        await db.$executeRaw`UPDATE grupo2.sessions SET learner_id=${teacher} WHERE exchange_id=${x.id} AND learner_id=${previous}`;
        await db.$executeRaw`DELETE FROM grupo2.exchange_members WHERE exchange_id=${x.id} AND participant_id=${previous}`;
      });
      return { id: x.id + '-0', learner: x.people[1]! };
    }
    const second = await another(80);
    const third = await another(90);
    const roster = () => jobs.transaction(db => candidates(db, {
      job_id: 'preview', requested_at: clock.now, horizon_to: at(336), response_deadline: at(140),
      roster: [{ id: teacher, version: 1 }],
    }));
    clock.now = at(92);
    await drain();
    for (const lesson of [{ id, learner, score: 3 }, { ...second, score: 4 }, { ...third, score: 5 }]) {
      if (lesson.id === third.id) {
        expect(await read(teacher, balance)).toMatchObject({ reputation: { average: null, ratingsCount: 2 } });
        expect(await roster()).toMatchObject([{ id: teacher, reputation: null }]);
        clock.now = at(93);
      }
      expect((await rate(lesson.id, teacher, yes(1))).status).toBe(200);
      expect((await rate(lesson.id, lesson.learner, yes(lesson.score))).status).toBe(200);
    }
    expect(await read(teacher, balance)).toMatchObject({ reputation: { average: 4, ratingsCount: 3 } });
    expect(await roster()).toMatchObject([{ id: teacher, reputation: 4 }]);
    type Entry = { entryId: string; occurredAt: string; points: number; source: { id: string } };
    type Page = { items: Entry[]; page: { nextCursor: string | null } };
    const first = await read(teacher, movements, '?limit=2') as Page;
    expect(first.items).toHaveLength(2);
    expect(first.page.nextCursor).toBeTruthy();
    const query = '?limit=2&cursor=' + encodeURIComponent(first.page.nextCursor ?? '');
    await read(learner, movements, query, 422);
    const last = await read(teacher, movements, query) as Page;
    expect(last.page.nextCursor).toBeNull();
    const items = [...first.items, ...last.items];
    expect(items.map(item => item.occurredAt)).toEqual([at(93), at(92), at(92)].map(t => t.toISOString()));
    expect(items[0]?.source.id).toBe(third.id);
    expect(new Set(items.map(item => item.entryId)).size).toBe(3);
    expect(new Set(items.map(item => item.source.id))).toEqual(new Set([third.id, second.id, id]));
    const total = items.reduce((sum, item) => sum + item.points, 0);
    expect(total).toBe(165);
    expect(await read(teacher, points)).toMatchObject({ balance: total, earnedTotal: total });
    expect(await read(learner, movements)).toEqual({ items: [], page: { nextCursor: null } });
  });

  it('only counts the current participant, even when the owner has a previous balance', async () => {
    const { id, teacher, learner } = await scheduled();
    clock.now = end;
    expect((await rate(id, learner, yes(4))).status).toBe(200);
    expect(await read(teacher, balance)).toMatchObject({
      hoursTaught: 0.75, completedSessions: 1, reputation: { ratingsCount: 1 },
    });

    // Same owner, new participant ID. The old exchange stays visible to the other member.
    await jobs.transaction(db => db.$executeRaw`UPDATE grupo2.profiles SET participant_id=${teacher + '-new'}
      WHERE owner=${teacher + '-private'}`);
    expect(await read(teacher, balance)).toMatchObject({
      hoursTaught: 0, hoursReceived: 0, balanceHours: 0, completedSessions: 0,
      reputation: { average: null, ratingsCount: 0 },
    });
    expect(await read(learner, balance)).toMatchObject({ hoursReceived: 0.75, completedSessions: 1 });
  });

  it('returns 404 for a missing profile', async () => {
    const missing = randomUUID();
    await read(missing, balance, '', 404);
    await read(missing, points, '', 404);
    await read(missing, movements, '', 404);
  });
});

it('BM-08 · closes sessions with the exchange and Calendar worker stopped', async () => {
  const { x, teacher } = await scheduled();
  clock.now = end;
  const worker = app.get<SessionWorker>(SessionWorker);
  worker.onApplicationBootstrap();
  try {
    await vi.waitFor(async () => {
      expect((await x.read()).sessions[0]).toMatchObject({ state: 'completed' });
    }, { timeout: 3000, interval: 50 });
    expect(await read(teacher, balance)).toMatchObject({ hoursTaught: 0.75 });
  } finally {
    await worker.onModuleDestroy();
  }
});
