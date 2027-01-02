import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { Jobs } from '../../src/operations/jobs.js';
import type { OperationId } from '../../src/shared/operations.js';
import { contractError, NOW, startApp, tokenFor } from '../http/harness.js';

const url = process.env.G2_TEST_DATABASE_URL;
if (!url || !new URL(url).pathname.endsWith('_test') || new URL(url).searchParams.get('schema') !== 'grupo2') {
  throw new Error('Use a disposable _test database with schema=grupo2');
}
const { app, send, close } = await startApp({ env: { GRUPO2_MODE: 'local', DATABASE_URL: url }, doubles: false, limited: false });
const jobs: Jobs = app.get(Jobs);
const run = `bm04-${randomUUID()}`;
const owner = (id: string) => `${run}-private-${id}`;
const member = (id: string) => `${run}-member-${id}`;
const done = run + '-done';
const older = run + '-older';
const next = run + '-next';
const stats = { eligibleParticipants: 3, matchedParticipants: 3, proposedExchanges: 3, cyclesOfTwo: 0,
  cyclesOfThree: 3, chains: 0, skippedCalendarUnavailable: 0, solution: 'optimal' };
const cycles = ['proposed', 'confirmed', 'scheduled'];
const hour = 3_600_000;
const at = (hours: number) => new Date(NOW.getTime() + hours * hour);
const exchange = (state: string) => `${run}-${state}`;
const session = (state: string, teacher: string) => `${exchange(state)}-${teacher}`;
const legs = [['a', 'b'], ['b', 'c'], ['c', 'a']] as const;

// Finalized snapshots model BM-05 without exposing test-only HTTP write operations.
beforeAll(async () => {
  await jobs.transaction(async db => {
    for (const id of ['a', 'b', 'c', 'other']) {
      await db.$executeRaw`INSERT INTO grupo2.profiles(owner,participant_id,version,state,role,modalities,campus_ids,
        session_minutes,max_exchanges_per_week,created,updated)
        VALUES(${owner(id)},${member(id)},1,'active','exchange',ARRAY['online'],ARRAY[]::text[],60,3,${at(-8)},${at(-8)})`;
    }
    // A delayed scheduled round still precedes a more recent manual run.
    await db.$executeRaw`INSERT INTO grupo2.rounds(id,state,version,scheduled_at,started_at,completed_at,
      horizon_from,horizon_to,response_deadline,stats) VALUES
      (${done},'completed',3,${at(-6)},${at(-6)},${at(-5)},${at(-6)},${at(330)},${at(24)},${JSON.stringify(stats)}::jsonb),
      (${older},'failed',3,${at(-48)},${at(-48)},${at(-47)},${at(-48)},${at(288)},NULL,NULL),
      (${next},'scheduled',1,${at(-12)},NULL,NULL,${at(-12)},${at(324)},NULL,NULL)`;
    for (const [index, state] of cycles.entries()) {
      const id = exchange(state);
      await db.$executeRaw`INSERT INTO grupo2.exchanges(id,round_id,kind,state,response_deadline,version,created,updated)
        VALUES(${id},${done},'cycle',${state},${at(24)},1,${at(-5)},${state === 'proposed' ? at(-5) : NOW})`;
      for (const [teacher] of legs) {
        const response = state === 'proposed' && teacher !== 'a' ? 'pending' : 'accepted';
        await db.$executeRaw`INSERT INTO grupo2.exchange_members(exchange_id,participant_id,response,requeued)
          VALUES(${id},${member(teacher)},${response},false)`;
      }
      for (const [i, [teacher, learner]] of legs.entries()) {
        const start = 48 + index * 24 + i;
        // Even if an upstream link has arrived, the reader must wait for scheduling.
        const meeting = `https://example.invalid/${teacher}`;
        await db.$executeRaw`INSERT INTO grupo2.sessions(id,exchange_id,teacher_id,learner_id,subject_id,topic_ids,
          start_at,end_at,modality,meeting_url,state) VALUES
          (${session(state, teacher)},${id},${member(teacher)},${member(learner)},'subject-example-01',ARRAY[]::text[],
           ${at(start)},${at(start + 1)},'online',${meeting},${state === 'scheduled' ? 'scheduled' : 'proposed'})`;
      }
    }
  });
});

afterAll(async () => {
  try {
    await jobs.transaction(async db => {
      await db.$executeRaw`DELETE FROM grupo2.rounds WHERE id IN (${done},${next},${older})`;
      await db.$executeRaw`DELETE FROM grupo2.profiles WHERE starts_with(owner,${run})`;
    });
  } finally {
    await close();
  }
});

const get = async (id: OperationId, path: string, who = 'a', role = 'USER', scope = 'boomerang:read') => {
  const reply = await send('GET', '/api/v1/boomerang/' + path, {
    authorization: 'Bearer ' + tokenFor(id, { sub: owner(who), role, scope }),
  });
  expect(contractError(id, reply.status, reply.body), path).toBeNull();
  return reply;
};
const list = (query = '', who = 'a') => get('boomerang_listar_intercambios', 'intercambios' + query, who);
const detail = (state: string, who = 'a') => get('boomerang_consultar_intercambio', 'intercambios/' + exchange(state), who);
interface Page { page: { nextCursor: string | null } }
interface ExchangePage extends Page { items: { exchangeId: string }[] }

it('BM-04 · orders rounds and requires elevated permission for statistics', async () => {
  const first = await get('boomerang_listar_rondas', 'rondas?limit=1');
  expect(first.body.data).toMatchObject({ items: [{ roundId: next, stats: null }] });
  const cursor = (first.body.data as Page).page.nextCursor;
  expect(cursor).toBeTruthy();
  const second = await get('boomerang_listar_rondas', 'rondas?limit=2&cursor=' + encodeURIComponent(cursor ?? ''));
  expect(second.body.data).toMatchObject({ items: [{ roundId: done, stats: null }, { roundId: older, stats: null }] });
  const read = (role: string, scope: string) => get('boomerang_consultar_ronda', 'rondas/' + done, 'a', role, scope);
  expect((await read('ADMIN', 'boomerang:read')).body.data).toMatchObject({ stats: null });
  expect((await read('USER', 'boomerang:read boomerang:admin')).body.data).toMatchObject({ stats: null });
  for (const scope of ['boomerang:admin', 'boomerang:coordination']) {
    expect((await read('ADMIN', 'boomerang:read ' + scope)).body.data).toMatchObject({ stats });
  }
  expect((await get('boomerang_consultar_ronda', 'rondas/' + run)).status).toBe(404);
});

it('BM-04 · each member sees only their two legs and their own response', async () => {
  for (const [i, [who, other]] of legs.entries()) {
    const own = await detail('proposed', who);
    expect(own.headers.get('cache-control')).toContain('no-store');
    expect(own.body.data).toMatchObject({ myResponse: who === 'a' ? 'accepted' : 'pending', pendingResponses: 2,
      participantCount: 3, sessions: [{ meetingUrl: null }, { meetingUrl: null }] });
    const incoming = legs[(i + 2) % 3]![0];
    const result = (await detail('scheduled', who)).body.data as { sessions: { sessionId: string; myRole: string }[] };
    expect(result.sessions).toHaveLength(2);
    expect(result.sessions).toContainEqual(expect.objectContaining({ sessionId: session('scheduled', who), myRole: 'teacher',
      meetingUrl: 'https://example.invalid/' + who }));
    expect(result.sessions).toContainEqual(expect.objectContaining({ sessionId: session('scheduled', incoming), myRole: 'learner' }));
    const page = await list('?state=scheduled', who);
    expect(page.body.data).toMatchObject({ items: [result] });
    const serialized = JSON.stringify(page.body);
    expect(serialized.includes('-private-')).toBe(false);
    expect(serialized.includes('https://example.invalid/' + other)).toBe(false);
  }
  expect((await list('', 'other')).body.data).toEqual({ items: [], page: { nextCursor: null } });
  expect((await detail('scheduled', 'other')).status).toBe(404);
  expect((await detail('unknown')).status).toBe(404);
  expect((await list('?participantId=' + member('b'))).status).toBe(422);
  expect((await list('?state=unknown')).status).toBe(422);
  expect((await get('boomerang_listar_intercambios', 'intercambios', 'a', 'USER', 'boomerang:write')).status).toBe(403);
});

it('BM-04 · every page names the occupations of the student in its own snapshot', async () => {
  const version = async (query = '', who = 'a') => (await list(query, who)).headers.get('x-occupancy-version');
  const before = await version();
  expect(before).toMatch(/^[0-9a-f]{64}$/);
  // The same whatever the page, the filter or an empty list.
  for (const query of ['?limit=1', '?state=scheduled', '?state=confirmed', '?state=completed']) expect(await version(query), query).toBe(before);
  expect(await version('', 'other')).not.toBe(before);
  const change = (state: string, sql: 'version' | 'session') => jobs.transaction(db => sql === 'version'
    ? db.$executeRaw`UPDATE grupo2.exchanges SET version=version+1 WHERE id=${exchange(state)}`
    : db.$executeRaw`UPDATE grupo2.sessions SET state='completed' WHERE id=${session(state, 'a')}`);
  // A proposal does not take time yet.
  await change('proposed', 'version');
  expect(await version()).toBe(before);
  await change('scheduled', 'version');
  const after = await version('?state=confirmed');
  expect(after).not.toBe(before);
  await change('scheduled', 'session');
  expect(await version()).not.toBe(after);
  await jobs.transaction(async db => {
    await db.$executeRaw`UPDATE grupo2.exchanges SET version=version-1 WHERE id IN (${exchange('proposed')},${exchange('scheduled')})`;
    await db.$executeRaw`UPDATE grupo2.sessions SET state='scheduled' WHERE id=${session('scheduled', 'a')}`;
  });
  expect(await version()).toBe(before);
});

it('BM-04 · paginates tied timestamps exactly once and binds cursors to student and filter', async () => {
  const page = async (query: string) => (await list('?limit=1' + query)).body.data as ExchangePage;
  const first = await page('');
  const cursor = '&cursor=' + encodeURIComponent(first.page.nextCursor ?? '');
  const second = await page(cursor);
  const third = await page('&cursor=' + encodeURIComponent(second.page.nextCursor ?? ''));
  expect([...first.items, ...second.items].map(item => item.exchangeId).sort()).toEqual(['confirmed', 'scheduled'].map(exchange));
  expect(third.items).toMatchObject([{ exchangeId: exchange('proposed') }]);
  expect(third.page.nextCursor).toBeNull();
  expect((await list('?limit=1' + cursor, 'b')).status).toBe(422);
  expect((await list('?limit=1&state=confirmed' + cursor)).status).toBe(422);
  expect((await list('?limit=1' + cursor + 'x')).status).toBe(422);
});

it('BM-04 · a refreshed list releases a cancelled tutoring session without hiding scheduled sessions', async () => {
  const confirmed = exchange('confirmed');
  expect((await list('?state=confirmed')).body.data).toMatchObject({ items: [{ exchangeId: confirmed, state: 'confirmed' }] });
  await jobs.transaction(async db => {
    await db.$executeRaw`UPDATE grupo2.exchanges SET state='cancelled', cancel_reason='cancelled_by_participant',
      updated=${at(1)}, version=version+1 WHERE id=${confirmed}`;
    await db.$executeRaw`UPDATE grupo2.sessions SET state='cancelled' WHERE exchange_id=${confirmed}`;
  });
  expect((await list('?state=confirmed')).body.data).toEqual({ items: [], page: { nextCursor: null } });
  expect((await list('?state=scheduled')).body.data).toMatchObject({ items: [{ exchangeId: exchange('scheduled') }] });
  expect((await detail('confirmed')).body.data).toMatchObject({
    state: 'cancelled', cancelReason: 'cancelled_by_participant', version: 2,
    sessions: [{ state: 'cancelled' }, { state: 'cancelled' }],
  });
});
