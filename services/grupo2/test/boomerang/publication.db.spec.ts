import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { AvailabilityReader } from '../../src/boomerang/availability/reader.js';
import { CALENDAR_CONNECTIONS, type LocalCalendarConnections } from '../../src/boomerang/calendar.js';
import { RoundMatcher, type Proposal } from '../../src/boomerang/rounds/candidates.js';
import { ManualRounds } from '../../src/boomerang/rounds/worker.js';
import { Jobs } from '../../src/operations/jobs.js';
import { contractError, NOW, startApp, tokenFor } from '../http/harness.js';

const url = process.env.G2_TEST_DATABASE_URL;
if (!url || !new URL(url).pathname.endsWith('_test') || new URL(url).searchParams.get('schema') !== 'grupo2') {
  throw new Error('Use a disposable _test database with schema=grupo2');
}
const { app, clock, send, confirm, close } = await startApp({ env: { GRUPO2_MODE: 'local', DATABASE_URL: url }, doubles: false, limited: false,
  // Without a generator at startup the worker does not poll, so each test runs its own round.
  configure: builder => builder.overrideProvider(RoundMatcher).useValue(new RoundMatcher()) });
const jobs: Jobs = app.get(Jobs);
const matcher: RoundMatcher = app.get(RoundMatcher);
const worker: ManualRounds = app.get(ManualRounds);
const calendar = app.get<LocalCalendarConnections>(CALENDAR_CONNECTIONS);
const run = 'publication-' + randomUUID();
const admin = run + '-admin';
const a = run + '-a';
const b = run + '-b';
const owner = (id: string) => id + '-private';
const math = 'subject-example-01';
const physics = 'subject-example-02';
const path = '/api/v1/boomerang/';
const start = 'boomerang_iniciar_ronda';
const body = { note: null };
const headers = () => ({
  authorization: 'Bearer ' + tokenFor(start, { sub: admin, role: 'ADMIN' }),
  'idempotency-key': randomUUID(),
  'x-confirmation-id': confirm(start, { subject: admin, body }),
});
const post = async (h = headers()) => {
  const reply = await send('POST', path + 'rondas', h, body);
  expect(contractError(start, reply.status, reply.body)).toBeNull();
  return reply;
};
const operation = async (reply: Awaited<ReturnType<typeof post>>) => {
  expect(reply.status).toBe(202);
  expect(await worker.tick()).toBe(true);
  const { statusUrl } = reply.body.data as { statusUrl: string };
  const id = 'boomerang_consultar_operacion';
  const result = await send('GET', statusUrl, { authorization: 'Bearer ' + tokenFor(id, { sub: admin, role: 'ADMIN' }) });
  expect(contractError(id, result.status, result.body)).toBeNull();
  return result.body.data as { status: string; resultRefs: { resourceId: string }[] };
};
const hour = 3600_000;
const cycle = (offset = 75): Proposal => ({
  id: 'pair', exchangeKey: 'pair', quality: 1, kind: 'cycle',
  sessions: [a, b].map((teacherId, i) => ({
    teacherId, learnerId: i ? a : b, subjectId: i ? physics : math, topicIds: [],
    modality: 'online', campusId: null, start: +NOW + (offset + i) * hour, end: +NOW + (offset + i + 1) * hour,
  })),
});
const proposed = () => jobs.transaction(db => db.$queryRaw<{ id: string }[]>`
  SELECT exchange_id AS id FROM grupo2.exchange_members WHERE participant_id=${a}`);

beforeAll(async () => {
  await jobs.transaction(async db => {
    for (const id of [a, b]) {
      calendar.set(owner(id), 'connected');
      await db.$executeRaw`INSERT INTO grupo2.profiles(owner,participant_id,version,state,role,modalities,campus_ids,
        session_minutes,max_exchanges_per_week,created,updated)
        VALUES(${owner(id)},${id},1,'active','exchange',ARRAY['online','in_person'],ARRAY['campus-example-01'],60,1,${NOW},${NOW})`;
      await db.$executeRaw`INSERT INTO grupo2.profile_offers(participant_id,position,subject_id,topic_ids,evidence_kind)
        VALUES(${id},1,${id === a ? math : physics},ARRAY[]::text[],'none')`;
      await db.$executeRaw`INSERT INTO grupo2.profile_needs(participant_id,position,subject_id,topic_ids)
        VALUES(${id},1,${id === a ? physics : math},ARRAY[]::text[])`;
    }
  });
});

afterAll(async () => {
  try {
    await jobs.transaction(async db => {
      await db.$executeRaw`DELETE FROM grupo2.outbox WHERE resource_id IN
        (SELECT exchange_id FROM grupo2.exchange_members WHERE participant_id=${a})`;
      await db.$executeRaw`DELETE FROM grupo2.rounds WHERE id IN
        (SELECT result->0->>'resourceId' FROM grupo2.jobs WHERE owner=${admin})`;
      await db.$executeRaw`DELETE FROM grupo2.jobs WHERE owner=${admin}`;
      await db.$executeRaw`DELETE FROM grupo2.receipts WHERE subject=${admin}`;
      await db.$executeRaw`DELETE FROM grupo2.profiles WHERE participant_id IN (${a},${b})`;
    });
  } finally {
    await close();
  }
});

it('BM-04 · refuses admission without a generator instead of publishing a false empty round', async () => {
  expect(await post()).toMatchObject({ status: 409, body: { code: 'STATE_CONFLICT' } });
  expect(await worker.tick()).toBe(false);
});

it('BM-04 · admits once, publishes both legs and notifications, then excludes previous bookings', async () => {
  let privateData = false;
  matcher.generate = async input => {
    privateData = input.profiles.some(p => 'owner' in p);
    return [cycle()];
  };
  await jobs.transaction(db => db.$executeRaw`UPDATE grupo2.profiles SET queue_priority=true WHERE participant_id=${a}`);
  const h = headers();
  const first = await post(h);
  expect(first.status).toBe(202);
  expect((await post(h)).body.data).toEqual(first.body.data);
  expect((await post()).status).toBe(409);
  const result = await operation(first);
  expect(result).toMatchObject({ status: 'succeeded', resultRefs: [{ kind: 'round' }] });
  expect(privateData).toBe(false);
  expect((await post(h)).body.data).toEqual(first.body.data);
  expect(await worker.tick()).toBe(false);
  const list = 'boomerang_listar_intercambios';
  const reply = await send('GET', path + 'intercambios?state=proposed', {
    authorization: 'Bearer ' + tokenFor(list, { sub: owner(a) }),
  });
  expect(contractError(list, reply.status, reply.body)).toBeNull();
  expect(reply.body.data).toMatchObject({ items: [{ roundId: result.resultRefs[0]!.resourceId,
    myResponse: 'pending', pendingResponses: 2, sessions: [{ state: 'proposed' }, { state: 'proposed' }] }] });
  const [exchange] = await proposed();
  const events = await jobs.transaction(db => db.$queryRaw`SELECT event_id FROM grupo2.outbox WHERE resource_id=${exchange!.id}`);
  expect(events).toHaveLength(2);
  const profile = 'boomerang_consultar_perfil';
  const current = await send('GET', path + 'perfil', { authorization: 'Bearer ' + tokenFor(profile, { sub: owner(a) }) });
  expect(current.body.data).toMatchObject({ queuePriority: false, eligibility: { eligible: false, reasons: ['weekly_limit_reached'] } });
  const empty = await operation(await post());
  expect(empty.status).toBe('succeeded');
  const stats = await jobs.transaction(db => db.$queryRaw`SELECT stats FROM grupo2.rounds WHERE id=${empty.resultRefs[0]!.resourceId}`);
  expect(stats).toMatchObject([{ stats: { proposedExchanges: 0, matchedParticipants: 0 } }]);
  expect(await proposed()).toEqual([exchange]);
});

it('BM-04 · online hours cannot authorize a session at a closed campus', async () => {
  const existing = await proposed();
  const proposal = cycle(172);
  for (const session of proposal.sessions) {
    session.modality = 'in_person';
    session.campusId = 'campus-example-01';
  }
  matcher.generate = async () => [proposal];
  expect((await operation(await post())).status).toBe('succeeded');
  expect(await proposed()).toEqual(existing);
});

it('BM-04 · rejects an unknown topic even if both profiles allow the entire subject', async () => {
  const existing = await proposed();
  const proposal = cycle(171);
  proposal.sessions[0]!.topicIds = ['unknown-topic'];
  matcher.generate = async () => [proposal];
  expect(await operation(await post())).toMatchObject({
    status: 'failed', resultRefs: [], error: { code: 'INVALID_OR_INSUFFICIENT_INPUT' },
  });
  expect(await proposed()).toEqual(existing);
});

it('BM-04 · counts a single failed Calendar without treating it as free time', async () => {
  matcher.generate = async () => [cycle(171)];
  calendar.set(owner(b), 'error');
  try {
    const result = await operation(await post());
    expect(result.status).toBe('succeeded');
    const stats = await jobs.transaction(db => db.$queryRaw`SELECT stats FROM grupo2.rounds WHERE id=${result.resultRefs[0]!.resourceId}`);
    expect(stats).toMatchObject([{ stats: { proposedExchanges: 0, skippedCalendarUnavailable: 1 } }]);
  } finally {
    calendar.set(owner(b), 'connected');
  }
});

it('BM-04 · a global Calendar failure leaves no new exchanges', async () => {
  const existing = await proposed();
  matcher.generate = async () => [];
  for (const id of [a, b]) calendar.set(owner(id), 'error');
  try {
    expect(await operation(await post())).toMatchObject({ status: 'failed', resultRefs: [], error: { code: 'DEPENDENCY_UNAVAILABLE' } });
    expect(await proposed()).toEqual(existing);
  } finally {
    for (const id of [a, b]) calendar.set(owner(id), 'connected');
  }
});

it('BM-04 · applies the 500-person limit after filtering disconnected volunteers', async () => {
  matcher.generate = async () => [];
  const prefix = run + '-limit-';
  try {
    await jobs.transaction(async db => {
      await db.$executeRaw`INSERT INTO grupo2.profiles(owner,participant_id,version,state,role,modalities,campus_ids,
        session_minutes,max_exchanges_per_week,created,updated)
        SELECT ${prefix}::text||n,${prefix}::text||n,1,'active','volunteer_tutor',ARRAY['online'],ARRAY[]::text[],60,1,${NOW},${NOW}
        FROM generate_series(1,501) AS n`;
      await db.$executeRaw`INSERT INTO grupo2.profile_offers(participant_id,position,subject_id,topic_ids,evidence_kind)
        SELECT participant_id,1,${math},ARRAY[]::text[],'none' FROM grupo2.profiles WHERE starts_with(owner,${prefix})`;
    });
    expect((await operation(await post())).status).toBe('succeeded');
    for (let n = 1; n <= 501; n++) calendar.set(prefix + n, 'connected');
    expect((await post()).status).toBe(422);
    expect(await worker.tick()).toBe(false);
  } finally {
    await jobs.transaction(db => db.$executeRaw`DELETE FROM grupo2.profiles WHERE starts_with(owner,${prefix})`);
  }
});

// The second availability read happens after selection and before publication.
// Change one condition there, while keeping the original snapshot valid.
async function expectLateConflict(
  proposal: Proposal,
  change: (venues: Awaited<ReturnType<AvailabilityReader['forRound']>>) => void | Promise<void>,
  deadline?: Date,
) {
  const reader: AvailabilityReader = app.get(AvailabilityReader);
  const read = reader.forRound.bind(reader);
  let generated = false;
  let changed = false;
  matcher.generate = async () => {
    generated = true;
    return [proposal];
  };
  const spy = vi.spyOn(reader, 'forRound').mockImplementation(async (subject, range, reservations) => {
    const venues = await read(subject, range, reservations);
    if (generated && subject === owner(a) && !changed) {
      await change(venues);
      changed = true;
    }
    return venues;
  });
  try {
    const accepted = await post();
    expect(accepted.status).toBe(202);
    const { operationId } = accepted.body.data as { operationId: string };
    if (deadline) {
      await jobs.transaction(db => db.$executeRaw`UPDATE grupo2.round_inputs SET response_deadline=${deadline}
        WHERE job_id=${operationId}`);
    }
    const result = await operation(accepted);
    expect(changed).toBe(true);
    expect(result).toMatchObject({ status: 'failed', resultRefs: [], error: { code: 'STATE_CONFLICT' } });
    const notices = await jobs.transaction(db => db.$queryRaw`SELECT event_id FROM grupo2.outbox
      WHERE payload->>'correlationId'=${operationId}`);
    expect(notices).toHaveLength(0);
  } finally {
    spy.mockRestore();
    clock.now = NOW;
  }
}

// Both sessions in cycle(171) are on the following Monday. An overlapping
// booking must fail with spare quota, and a full week must fail without overlap.
it.each([
  { reason: 'a conflicting reservation', maximum: 2, offset: 171 },
  { reason: 'the last weekly place being taken', maximum: 1, offset: 195 },
])('BM-04 · rechecks $reason after selection', async ({ maximum, offset }) => {
  const existing = await proposed();
  const round = randomUUID();
  const exchange = randomUUID();
  const tutor = randomUUID();
  const at = (hours: number) => new Date(+NOW + hours * hour);
  try {
    await jobs.transaction(db => db.$executeRaw`UPDATE grupo2.profiles SET max_exchanges_per_week=${maximum}::int
      WHERE participant_id=${a}`);
    await expectLateConflict(cycle(171), async () => {
      await jobs.transaction(async db => {
        await db.$executeRaw`INSERT INTO grupo2.rounds(id,state,version,scheduled_at,started_at,completed_at,
          horizon_from,horizon_to,response_deadline)
          VALUES(${round},'completed',1,${at(-24)},${at(-24)},${at(-24)},${at(-24)},${at(312)},${at(24)})`;
        await db.$executeRaw`INSERT INTO grupo2.exchanges(id,round_id,kind,state,response_deadline,version,created,updated)
          VALUES(${exchange},${round},'chain','scheduled',${at(24)},2,${at(-24)},${NOW})`;
        await db.$executeRaw`INSERT INTO grupo2.exchange_members(exchange_id,participant_id,response)
          VALUES(${exchange},${tutor},'accepted'),(${exchange},${a},'accepted')`;
        await db.$executeRaw`INSERT INTO grupo2.sessions(id,exchange_id,teacher_id,learner_id,subject_id,topic_ids,
          start_at,end_at,modality,state) VALUES(${randomUUID()},${exchange},${tutor},${a},${physics},ARRAY[]::text[],
          ${at(offset)},${at(offset + 1)},'online','scheduled')`;
      });
    });
  } finally {
    await jobs.transaction(async db => {
      await db.$executeRaw`DELETE FROM grupo2.rounds WHERE id=${round}`;
      await db.$executeRaw`UPDATE grupo2.profiles SET max_exchanges_per_week=1 WHERE participant_id=${a}`;
    });
  }
  expect(await proposed()).toEqual(existing);
});

it('BM-04 · rechecks the selected campus even when online hours remain available', async () => {
  const existing = await proposed();
  const proposal = cycle(171);
  const campus = 'campus-example-01';
  // Monday at 08:00 in Caracas fits both online and on campus. Close only the campus.
  proposal.sessions[0] = { ...cycle(168).sessions[0]!, modality: 'in_person', campusId: campus };
  await expectLateConflict(proposal, venues => { venues.set(campus, []); });
  expect(await proposed()).toEqual(existing);
});

it('BM-04 · rejects publication exactly at the response deadline while the lease is valid', async () => {
  const existing = await proposed();
  // Shorten just the response window to cross it without expiring the 30-second job lease.
  const deadline = new Date(+NOW + 1000);
  await expectLateConflict(cycle(171), () => { clock.now = deadline; }, deadline);
  expect(await proposed()).toEqual(existing);
});

it('BM-04 · rechecks eligibility before publishing any part of a cycle', async () => {
  const existing = await proposed();
  matcher.generate = async () => {
    await jobs.transaction(db => db.$executeRaw`UPDATE grupo2.profiles SET state='paused',version=version+1 WHERE participant_id=${a}`);
    return [cycle(171)];
  };
  expect(await operation(await post())).toMatchObject({ status: 'failed', resultRefs: [], error: { code: 'STATE_CONFLICT' } });
  expect(await proposed()).toEqual(existing);
});
