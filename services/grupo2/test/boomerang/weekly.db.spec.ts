import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, expect, it } from 'vitest';
import { RoundMatcher } from '../../src/boomerang/rounds/candidates.js';
import { enqueueWeeklyRound, parseWeeklySchedule } from '../../src/boomerang/rounds/weekly.js';
import { ManualRounds } from '../../src/boomerang/rounds/worker.js';
import { Jobs } from '../../src/operations/jobs.js';
import { contractError, NOW, signToken, startApp, tokenFor } from '../http/harness.js';

const url = process.env.G2_TEST_DATABASE_URL;
if (!url || !new URL(url).pathname.endsWith('_test') || new URL(url).searchParams.get('schema') !== 'grupo2') {
  throw new Error('Use a disposable _test database with schema=grupo2');
}
const schedule = '1@08:00';
async function instance() {
  // Activate generation after bootstrap to control the polling loop in each instance.
  const context = await startApp({
    env: { GRUPO2_MODE: 'local', DATABASE_URL: url, GRUPO2_WEEKLY_ROUND: schedule }, doubles: false, limited: false,
    configure: builder => builder.overrideProvider(RoundMatcher).useValue(new RoundMatcher()),
  });
  context.app.get<RoundMatcher>(RoundMatcher).generate = async () => [];
  return { ...context, worker: context.app.get<ManualRounds>(ManualRounds) };
}
const { app, clock, send, confirm, worker, close } = await instance();
const jobs: Jobs = app.get(Jobs);
const admin = 'weekly-admin-' + randomUUID();
const first = 'weekly-2026-12-28';
const next = 'weekly-2027-01-04';
async function read(path = '') {
  const operation = path.startsWith('/') ? 'boomerang_consultar_ronda' : 'boomerang_listar_rondas';
  const token = signToken({ aud: 'g2.boomerang', scope: 'boomerang:read' }, { now: clock.now });
  const reply = await send('GET', '/api/v1/boomerang/rondas' + path, { authorization: 'Bearer ' + token });
  expect(contractError(operation, reply.status, reply.body)).toBeNull();
  expect(reply.status).toBe(200);
  return reply.body.data;
}
interface Page {
  items: { roundId: string; state: string; version: number }[];
  page: { nextCursor: string | null };
}
const page = async (cursor = '') => await read('?limit=1' + (cursor ? '&cursor=' + encodeURIComponent(cursor) : '')) as Page;
const manual = () => {
  const start = 'boomerang_iniciar_ronda';
  const body = { note: 'extra' };
  return send('POST', '/api/v1/boomerang/rondas', {
    authorization: 'Bearer ' + tokenFor(start, { sub: admin, role: 'ADMIN' }),
    'idempotency-key': randomUUID(),
    'x-confirmation-id': confirm(start, { subject: admin, body }),
  }, body);
};
const rows = () => jobs.transaction(db => db.$queryRaw<{ id: string; owner: string; status: string; note: string | null }[]>`
  SELECT j.id, j.owner, j.status, i.note FROM grupo2.jobs j LEFT JOIN grupo2.round_inputs i ON i.job_id=j.id
  WHERE j.id IN (${first},${next}) OR j.owner=${admin} ORDER BY j.created,j.id`);

afterEach(async () => {
  clock.now = NOW;
  await jobs.transaction(async db => {
    await db.$executeRaw`DELETE FROM grupo2.rounds WHERE id IN
      (SELECT result->0->>'resourceId' FROM grupo2.jobs WHERE id IN (${first},${next}) OR owner=${admin})`;
    await db.$executeRaw`DELETE FROM grupo2.jobs WHERE id IN (${first},${next}) OR owner=${admin}`;
    await db.$executeRaw`DELETE FROM grupo2.receipts WHERE subject=${admin}`;
  });
});
afterAll(close);

it('BM-06 · shows one weekly slot before admission, even while the poll is late, and rolls over at Caracas midnight', async () => {
  const scheduled = {
    roundId: first, state: 'scheduled', version: 1, scheduledAt: NOW.toISOString(),
    startedAt: null, completedAt: null, responseDeadline: null, stats: null,
    horizon: { from: NOW.toISOString(), to: '2027-01-11T12:00:00.000Z' },
  };
  clock.now = new Date(+NOW - 1);
  expect(await read()).toEqual({ items: [scheduled], page: { nextCursor: null } });
  expect(await read('/' + first)).toEqual(scheduled);
  clock.now = new Date('2027-01-04T03:59:59.999Z');
  expect(await read('/' + first)).toEqual(scheduled);
  clock.now = new Date('2027-01-04T04:00:00Z');
  expect(await read()).toMatchObject({ items: [{ roundId: next, state: 'scheduled', scheduledAt: '2027-01-04T12:00:00.000Z' }] });
  expect(await rows()).toEqual([]);
});

it('BM-06 · preserves an already admitted job across Monday midnight without replaying the old week', async () => {
  clock.now = new Date('2027-01-04T03:59:59.999Z');
  expect(await worker.schedule()).toBe(true);
  clock.now = new Date('2027-01-04T04:00:00Z');
  expect(await read('/' + first)).toMatchObject({ state: 'scheduled', scheduledAt: NOW.toISOString() });
  expect(await worker.tick()).toBe(true);
  expect(await read()).toMatchObject({ items: [
    { roundId: next, state: 'scheduled' },
    { roundId: first, state: 'completed', scheduledAt: NOW.toISOString(), startedAt: clock.now.toISOString() },
  ] });
});

it('BM-06 · keeps the scheduled ID through a late run without repeating it behind manual rounds on later pages', async () => {
  for (const delay of [1000, 2000]) {
    clock.now = new Date(+NOW + delay);
    expect((await manual()).status).toBe(202);
    expect(await worker.tick()).toBe(true);
  }
  clock.now = new Date(+NOW + 30_000);
  expect(await worker.schedule()).toBe(true);
  const head = await page();
  expect(head.items).toMatchObject([{ roundId: first, state: 'scheduled', scheduledAt: NOW.toISOString() }]);
  expect(head.page.nextCursor).toBeTruthy();
  expect(await worker.tick()).toBe(true);
  const second = await page(head.page.nextCursor!);
  expect(second.page.nextCursor).toBeTruthy();
  const last = await page(second.page.nextCursor!);
  const manualIds = [second.items[0]!.roundId, last.items[0]!.roundId];
  expect(new Set(manualIds).size).toBe(2);
  for (const id of manualIds) expect(id).toMatch(/^[\da-f-]{36}$/);
  expect(last.page.nextCursor).toBeNull();
  const completed = { roundId: first, state: 'completed', version: 2, scheduledAt: NOW.toISOString(),
    startedAt: clock.now.toISOString(), completedAt: clock.now.toISOString(), stats: null };
  expect(await read('/' + first)).toMatchObject(completed);
  expect(await read()).toMatchObject({ items: [
    { roundId: next, state: 'scheduled' }, ...manualIds.map(roundId => ({ roundId, state: 'completed', version: 1 })), completed,
  ] });
  expect(await read('/' + next)).toMatchObject({ roundId: next, state: 'scheduled', scheduledAt: '2027-01-04T12:00:00.000Z' });
});

it('BM-06 · two workers admit once at 08:00 Caracas, then a restart cannot repeat a completed job', async () => {
  clock.now = new Date(+NOW - 1);
  expect(await worker.schedule()).toBe(false);
  clock.now = NOW;
  const peer = await instance();
  try {
    const admitted = await Promise.all([worker.schedule(), peer.worker.schedule()]);
    expect(admitted.filter(Boolean)).toHaveLength(1);
    expect(admitted).toContain(false);
  } finally {
    await peer.close();
  }
  const queued = await rows();
  expect(queued).toMatchObject([{ id: first, status: 'queued', note: null }]);
  const read = (sub: string) => send('GET', '/api/v1/boomerang/operaciones/' + first, {
    authorization: 'Bearer ' + tokenFor('boomerang_consultar_operacion', { sub }),
  });
  expect((await read(admin)).status).toBe(404);
  expect((await read(queued[0]!.owner)).status).toBe(401);
  expect(await worker.tick()).toBe(true);
  expect(await rows()).toMatchObject([{ id: first, status: 'succeeded' }]);
  const restarted = await instance();
  try {
    restarted.clock.now = new Date('2027-01-04T03:59:59.999Z'); // Still Sunday in Caracas.
    expect(await restarted.worker.schedule()).toBe(false);
    restarted.clock.now = new Date('2027-01-04T04:00:00Z');
    expect(await restarted.worker.schedule()).toBe(false);
    restarted.clock.now = new Date('2027-01-06T18:00:00Z'); // Missed Monday, still the current week.
    expect(await restarted.worker.schedule()).toBe(true);
    expect(await rows()).toMatchObject([{ id: first }, { id: next, status: 'queued' }]);
  } finally {
    await restarted.close();
  }
});

it('BM-06 · retries after a manual job, then rejects a manual request during the weekly job', async () => {
  expect((await manual()).status).toBe(202);
  expect(await worker.schedule()).toBe(false);
  expect(await worker.tick()).toBe(true);
  expect(await worker.schedule()).toBe(true);
  expect(await manual()).toMatchObject({ status: 409, body: { code: 'STATE_CONFLICT' } });
  expect(await rows()).toHaveLength(2);
});

it('BM-06 · does not replay Sunday if the admission lock is acquired on Monday', async () => {
  const sunday = new Date('2027-01-04T03:59:59.999Z');
  const monday = new Date(+sunday + 1);
  let sample = 0;
  const result = await enqueueWeeklyRound(jobs, () => sample++ ? monday : sunday, parseWeeklySchedule('7@23:59'),
    async () => { throw new Error('stale week'); });
  expect(result).toBe(false);
  expect(await rows()).toEqual([]);
});

it('BM-06 · a manual request and weekly trigger racing for the same slot cannot both win', async () => {
  const [reply, scheduled] = await Promise.all([manual(), worker.schedule()]);
  expect(reply.status).toBe(scheduled ? 409 : 202);
  expect(await rows()).toMatchObject([{ status: 'queued', note: scheduled ? null : 'extra' }]);
});

it('BM-06 · rolls back a failed snapshot and keeps the weekly key after a terminal worker failure', async () => {
  const attempt = () => enqueueWeeklyRound(jobs, () => NOW, parseWeeklySchedule(schedule), async () => {
    throw new Error('snapshot failed');
  });
  await expect(attempt()).rejects.toThrow('snapshot failed');
  expect(await worker.schedule()).toBe(true);
  clock.now = new Date(+NOW + 31 * 60_000);
  expect(await worker.tick()).toBe(false);
  expect(await rows()).toMatchObject([{ id: first, status: 'failed' }]);
  expect(await worker.schedule()).toBe(false);
  expect(await read()).toMatchObject({ items: [{ roundId: next, state: 'scheduled' }, { roundId: first, state: 'failed' }] });
});
