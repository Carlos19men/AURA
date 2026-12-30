import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { CALENDAR_CONNECTIONS, type LocalCalendarConnections } from '../../src/boomerang/calendar.js';
import { Jobs } from '../../src/operations/jobs.js';
import { contractError, NOW, startApp, tokenFor } from '../http/harness.js';

const url = process.env.G2_TEST_DATABASE_URL;
if (!url || !new URL(url).pathname.endsWith('_test') || new URL(url).searchParams.get('schema') !== 'grupo2') {
  throw new Error('Use a disposable _test database with schema=grupo2');
}
// Nothing is replaced here: the application starts its own worker and uses the real generator.
const { app, send, confirm, close } = await startApp({ env: { GRUPO2_MODE: 'local', DATABASE_URL: url }, doubles: false, limited: false });
const jobs: Jobs = app.get(Jobs);
const calendar = app.get<LocalCalendarConnections>(CALENDAR_CONNECTIONS);
const run = 'matching-' + randomUUID();
const admin = run + '-admin';
const path = '/api/v1/boomerang/';
const subject = (n: number) => 'subject-example-0' + n;
// A, B and C close a trio. V helps D, who offers nothing that the others need. E matches nobody.
const people = { a: [1, 3], b: [2, 1], c: [3, 2], v: [4, 0], d: [4, 4], e: [4, 1] } as const;
type Name = keyof typeof people;
const id = (name: Name) => `${run}-${name}`;
const owner = (name: Name) => id(name) + '-private';

beforeAll(async () => {
  await jobs.transaction(async db => {
    for (const [key, [offer, need]] of Object.entries(people)) {
      const name = key as Name;
      calendar.set(owner(name), name === 'e' ? 'not_connected' : 'connected');
      await db.$executeRaw`INSERT INTO grupo2.profiles(owner,participant_id,version,state,role,modalities,campus_ids,
        session_minutes,max_exchanges_per_week,created,updated)
        VALUES(${owner(name)},${id(name)},1,'active',${need ? 'exchange' : 'volunteer_tutor'},ARRAY['online'],ARRAY[]::text[],60,1,${NOW},${NOW})`;
      await db.$executeRaw`INSERT INTO grupo2.profile_offers(participant_id,position,subject_id,topic_ids,evidence_kind)
        VALUES(${id(name)},1,${subject(offer)},ARRAY[]::text[],'none')`;
      if (need) {
        await db.$executeRaw`INSERT INTO grupo2.profile_needs(participant_id,position,subject_id,topic_ids)
          VALUES(${id(name)},1,${subject(need)},ARRAY[]::text[])`;
      }
    }
  });
});

afterAll(async () => {
  try {
    await jobs.transaction(async db => {
      await db.$executeRaw`DELETE FROM grupo2.outbox WHERE resource_id IN
        (SELECT exchange_id FROM grupo2.exchange_members WHERE starts_with(participant_id,${run}))`;
      await db.$executeRaw`DELETE FROM grupo2.rounds WHERE id IN
        (SELECT result->0->>'resourceId' FROM grupo2.jobs WHERE owner=${admin})`;
      await db.$executeRaw`DELETE FROM grupo2.jobs WHERE owner=${admin}`;
      await db.$executeRaw`DELETE FROM grupo2.receipts WHERE subject=${admin}`;
      await db.$executeRaw`DELETE FROM grupo2.profiles WHERE starts_with(participant_id,${run})`;
    });
  } finally {
    await close();
  }
});

async function runRound() {
  const start = 'boomerang_iniciar_ronda';
  const body = { note: null };
  const accepted = await send('POST', path + 'rondas', {
    authorization: 'Bearer ' + tokenFor(start, { sub: admin, role: 'ADMIN' }),
    'idempotency-key': randomUUID(), 'x-confirmation-id': confirm(start, { subject: admin, body }),
  }, body);
  expect(accepted.status).toBe(202);
  const { statusUrl } = accepted.body.data as { statusUrl: string };
  const headers = { authorization: 'Bearer ' + tokenFor('boomerang_consultar_operacion', { sub: admin, role: 'ADMIN' }) };
  return vi.waitFor(async () => {
    const operation = (await send('GET', statusUrl, headers)).body.data as { status: string; resultRefs: { resourceId: string }[] };
    expect(operation.status).toBe('succeeded');
    return operation.resultRefs[0]!.resourceId;
  }, { timeout: 15_000, interval: 200 });
}

const list = 'boomerang_listar_intercambios';
interface Exchange {
  exchangeId: string; roundId: string; kind: string; participantCount: number;
  sessions: { myRole: string; subjectId: string; startAt: string; endAt: string }[];
}
async function exchangesOf(name: Name) {
  const reply = await send('GET', path + 'intercambios', { authorization: 'Bearer ' + tokenFor(list, { sub: owner(name) }) });
  expect(contractError(list, reply.status, reply.body)).toBeNull();
  return (reply.body.data as { items: Exchange[] }).items;
}

it('BM-03 · a real round publishes one trio and one chain, and the next one repeats nothing', async () => {
  const roundId = await runRound();
  const mine = Object.fromEntries(await Promise.all((Object.keys(people) as Name[]).map(async name => [name, await exchangesOf(name)] as const)));

  for (const name of ['a', 'b', 'c'] as const) {
    expect(mine[name]).toMatchObject([{ roundId, kind: 'cycle', participantCount: 3 }]);
    const { sessions } = mine[name]![0]!;
    const [teaches, learns] = people[name];
    expect(sessions.map(s => s.myRole + ' ' + s.subjectId).sort()).toEqual(['learner ' + subject(learns), 'teacher ' + subject(teaches)]);
    const [first, second] = sessions.toSorted((x, y) => x.startAt.localeCompare(y.startAt));
    expect(Date.parse(first!.endAt)).toBeLessThanOrEqual(Date.parse(second!.startAt));
    // 48 hours to answer and two more of margin.
    expect(Date.parse(first!.startAt)).toBeGreaterThanOrEqual(NOW.getTime() + 50 * 3600_000);
  }
  expect(new Set(['a', 'b', 'c'].map(name => mine[name]![0]!.exchangeId)).size).toBe(1);
  expect(mine.v).toMatchObject([{ kind: 'chain', participantCount: 2, sessions: [{ myRole: 'teacher', subjectId: subject(4) }] }]);
  expect(mine.d).toMatchObject([{ kind: 'chain', sessions: [{ myRole: 'learner' }] }]);
  expect(mine.e).toEqual([]);
  const [stored] = await jobs.transaction(db => db.$queryRaw<{ stats: unknown }[]>`SELECT stats FROM grupo2.rounds WHERE id=${roundId}`);
  expect(stored!.stats).toMatchObject({ matchedParticipants: 5, cyclesOfTwo: 0, cyclesOfThree: 1, chains: 1, solution: 'optimal' });

  // The weekly limit is one. A second round may use the following week, never the same hours.
  await runRound();
  const slots = (await exchangesOf('a')).flatMap(e => e.sessions.map(s => s.startAt));
  expect(new Set(slots).size).toBe(slots.length);
}, 40_000);
