import { randomUUID } from 'node:crypto';
import { isAbsolute } from 'node:path';
import { Logger } from '@nestjs/common';
import { expect, it, vi } from 'vitest';
import { ACADEMIC_CATALOG, type AcademicCatalog } from '../../src/boomerang/academic-catalog.js';
import { AvailabilityReader } from '../../src/boomerang/availability/reader.js';
import { CALENDAR_CONNECTIONS, type LocalCalendarConnections } from '../../src/boomerang/calendar.js';
import { CycleMatcher } from '../../src/boomerang/matching/matcher.js';
import { RoundMatcher } from '../../src/boomerang/rounds/candidates.js';
import { ManualRounds } from '../../src/boomerang/rounds/worker.js';
import { Jobs } from '../../src/operations/jobs.js';
import { NOW, startApp, tokenFor } from '../http/harness.js';

const python = process.env.GRUPO2_BENCHMARK_PYTHON;

// A reproducible sparse graph, not a worst-case graph. All matching IDs and windows
// are fixed. Only the synthetic private owners and request keys vary between runs.
it.skipIf(!python)('BM-06 · 500 profiles from HTTP admission to 250 persisted cycles with CP-SAT', async () => {
  const url = process.env.G2_TEST_DATABASE_URL;
  if (!url || !new URL(url).pathname.endsWith('_test') || new URL(url).searchParams.get('schema') !== 'grupo2') {
    throw new Error('Use a disposable _test database with schema=grupo2');
  }
  if (!python || !isAbsolute(python)) throw new Error('GRUPO2_BENCHMARK_PYTHON must be an absolute path');
  const run = 'load-' + randomUUID() + '-';
  const admin = run + 'admin';
  const people = Array.from({ length: 500 }, (_, i) => ({
    owner: run + i, id: 'bm06-load-' + String(i).padStart(3, '0'),
    offer: 'course-' + i, need: 'course-' + (i % 2 ? i - 1 : i + 1),
  }));
  const fixture = JSON.stringify(people);
  const subjects = new Set(people.map(p => p.offer));
  const { app, send, confirm, close } = await startApp({
    env: { GRUPO2_MODE: 'local', DATABASE_URL: url, GRUPO2_ORTOOLS_PYTHON: python }, doubles: false, limited: false,
    // Delay activation until the data is ready so only the explicit tick claims the job.
    configure: builder => builder.overrideProvider(RoundMatcher).useValue(new RoundMatcher()),
  });
  const jobs: Jobs = app.get(Jobs);
  try {
    const matcher = new CycleMatcher();
    app.get<RoundMatcher>(RoundMatcher).generate = matcher.generate.bind(matcher);
    vi.spyOn(app.get<AcademicCatalog>(ACADEMIC_CATALOG), 'hasSubject').mockImplementation((id: string) => subjects.has(id));
    const calendar = app.get<LocalCalendarConnections>(CALENDAR_CONNECTIONS);
    for (const p of people) calendar.set(p.owner, 'connected');
    const at = (hours: number) => new Date(+NOW + hours * 3600_000).toISOString();
    const reads = vi.spyOn(app.get<AvailabilityReader>(AvailabilityReader), 'forRound')
      .mockResolvedValue(new Map([[null, [{ startAt: at(72), endAt: at(76) }]]]));
    await jobs.transaction(async db => {
      await db.$executeRaw`INSERT INTO grupo2.profiles(owner,participant_id,version,state,role,modalities,campus_ids,
        session_minutes,max_exchanges_per_week,created,updated)
        SELECT owner,id,1,'active','exchange',ARRAY['online'],ARRAY[]::text[],60,1,${NOW},${NOW}
        FROM jsonb_to_recordset(${fixture}::jsonb) AS p(owner text,id text)`;
      await db.$executeRaw`INSERT INTO grupo2.profile_offers(participant_id,position,subject_id,topic_ids,evidence_kind)
        SELECT id,1,offer,ARRAY[]::text[],'none' FROM jsonb_to_recordset(${fixture}::jsonb) AS p(id text,offer text)`;
      await db.$executeRaw`INSERT INTO grupo2.profile_needs(participant_id,position,subject_id,topic_ids)
        SELECT id,1,need,ARRAY[]::text[] FROM jsonb_to_recordset(${fixture}::jsonb) AS p(id text,need text)`;
    });

    const phases: Record<string, number> = {};
    const log = vi.spyOn(Logger, 'log').mockImplementation((message: unknown) => {
      if (!message || typeof message !== 'object' || !('event' in message) || message.event !== 'round.plan') return;
      const data = message as Record<string, unknown>;
      for (const key of ['calendarMs', 'generationMs', 'optimizationMs', 'persistenceMs', 'workerMs']) {
        const value = data[key];
        if (typeof value === 'number') phases[key] = value;
      }
    });
    const start = 'boomerang_iniciar_ronda';
    const body = { note: null };
    const headers = {
      authorization: 'Bearer ' + tokenFor(start, { sub: admin, role: 'ADMIN' }),
      'idempotency-key': randomUUID(),
      'x-confirmation-id': confirm(start, { subject: admin, body }),
    };
    const before = performance.now();
    const reply = await send('POST', '/api/v1/boomerang/rondas', headers, body);
    expect(reply.status).toBe(202);
    expect(await app.get<ManualRounds>(ManualRounds).tick()).toBe(true);
    const totalMs = performance.now() - before;
    const report = await jobs.transaction(db => db.$queryRaw`
      WITH result AS (
        SELECT status,completed,total,result->0->>'resourceId' AS round_id FROM grupo2.jobs WHERE owner=${admin}
      ), legs AS (
        SELECT s.* FROM grupo2.sessions s JOIN grupo2.exchanges x ON x.id=s.exchange_id JOIN result USING(round_id)
      ), occupied AS (
        SELECT person,start_at,lag(end_at) OVER (PARTITION BY person ORDER BY start_at,id) AS previous_end
        FROM legs CROSS JOIN LATERAL unnest(ARRAY[teacher_id,learner_id]) AS people(person)
      )
      SELECT status,completed,total,r.stats,
        (SELECT count(*)::int FROM legs) AS sessions,
        (SELECT count(DISTINCT teacher_id)::int FROM legs) AS teachers,
        (SELECT count(DISTINCT learner_id)::int FROM legs) AS learners,
        (SELECT count(*)::int FROM occupied WHERE previous_end>start_at) AS overlaps,
        (SELECT count(*)::int FROM grupo2.outbox WHERE starts_with(recipient,${run})) AS notifications
      FROM result LEFT JOIN grupo2.rounds r ON r.id=result.round_id`);
    expect(report).toMatchObject([{ status: 'succeeded', completed: 500, total: 500, sessions: 500,
      teachers: 500, learners: 500, overlaps: 0, notifications: 500, stats: { eligibleParticipants: 500,
        matchedParticipants: 500, proposedExchanges: 250, cyclesOfTwo: 250, skippedCalendarUnavailable: 0, solution: 'optimal' } }]);
    expect(reads).toHaveBeenCalledTimes(1000);
    // Full affinity, no urgency or rating. Each pair scores round(1000 * 0.3 / 0.8).
    expect(log).toHaveBeenCalledWith(expect.objectContaining({
      engine: 'cp-sat', options: 1500, selected: 250, quality: 250 * 375, solution: 'optimal', optimizationUnder600s: true,
    }), ManualRounds.name);
    expect(Object.keys(phases)).toHaveLength(5);
    expect(phases.optimizationMs).toBeLessThan(600_000);
    expect(totalMs).toBeLessThanOrEqual(1_800_000);
    console.info('BM-06', { seed: 0, people: 500, options: 1500, cycles: 250, quality: 250 * 375, ...phases, totalMs });
  } finally {
    vi.restoreAllMocks();
    try {
      await jobs.transaction(async db => {
        await db.$executeRaw`DELETE FROM grupo2.outbox WHERE starts_with(recipient,${run})`;
        await db.$executeRaw`DELETE FROM grupo2.rounds WHERE id IN
          (SELECT result->0->>'resourceId' FROM grupo2.jobs WHERE owner=${admin})`;
        await db.$executeRaw`DELETE FROM grupo2.jobs WHERE owner=${admin}`;
        await db.$executeRaw`DELETE FROM grupo2.receipts WHERE subject=${admin}`;
        await db.$executeRaw`DELETE FROM grupo2.profiles WHERE starts_with(owner,${run})`;
      });
    } finally {
      await close();
    }
  }
}, 1_810_000);
