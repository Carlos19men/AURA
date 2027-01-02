import type { Sql } from '../../operations/database.js';
import type { Jobs } from '../../operations/jobs.js';
import type { Clock } from '../../shared/clock.js';
import type { Call } from '../../shared/http.js';
import { ProblemException } from '../../shared/problem.js';

// The round repository saves the reason and snapshot in this transaction,
// outside the generic job. No calendar or other network calls while holding the lock.
export type Prepare = (db: Sql, jobId: string, note: string | null) => Promise<void>;

// Keep the original lock key so older manual workers also serialize with the scheduler.
// Jobs.enqueue already inserted the manual job in this transaction. Ignore only that row.
export async function reserveRound(db: Sql, clock: Clock, manualId: string | null) {
  await db.$queryRaw`SELECT 1::int FROM pg_advisory_xact_lock(hashtextextended('grupo2:manual-round', 0))`;
  const now = clock();
  const active = await db.$queryRaw<{ id: string }[]>`SELECT id FROM grupo2.jobs
    WHERE kind='boomerang_iniciar_ronda' AND id IS DISTINCT FROM ${manualId}::text
      AND status IN ('queued','processing') AND deadline>${now} LIMIT 1`;
  return active.length ? null : now;
}

export async function enqueueManualRound(jobs: Jobs, call: Call, clock: Clock, prepare: Prepare) {
  if (call.operationId !== 'boomerang_iniciar_ronda' || call.actor.role !== 'ADMIN' ||
      !call.actor.permissions.has('boomerang:admin')) throw new ProblemException('ACCESS_DENIED');
  const body = call.input.body;
  if (!body || typeof body !== 'object' || !('note' in body) ||
      (body.note !== null && (typeof body.note !== 'string' || Array.from(body.note).length > 280))) {
    throw new ProblemException('INVALID_OR_INSUFFICIENT_INPUT');
  }
  const { note } = body;
  // Jobs checks the idempotency receipt first. Replays never enter this callback.
  // The worker must report the final population via Jobs.renew before publication.
  return jobs.enqueue(call, null, async (db, jobId) => {
    if (!await reserveRound(db, clock, jobId)) throw new ProblemException('STATE_CONFLICT');
    await prepare(db, jobId, note);
  });
}
