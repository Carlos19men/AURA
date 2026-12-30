import { recordChange } from '../../events/outbox.js';
import type { Sql } from '../../operations/database.js';

export type Exchange = { id: string; round_id: string; state: string; version: number; response_deadline: Date; confirmed_at: Date | null };
type Step = { state: 'confirmed' | 'scheduled' } | {
  state: 'cancelled'; cancelReason: 'rejected' | 'response_expired' | 'cancelled_by_participant' | 'scheduling_failed';
};
export type Cause = { now: Date; correlationId: string | null };

/**
 * Every transition starts here. The exchange is always locked before any profile, so two of them cannot deadlock.
 * Read the members after this call. Whoever held the lock may have changed them.
 */
export async function lockExchange(db: Sql, id: string) {
  const [row] = await db.$queryRaw<Exchange[]>`
    SELECT id, round_id, state, version, response_deadline, confirmed_at FROM grupo2.exchanges WHERE id=${id} FOR UPDATE`;
  return row ?? null;
}

export const membersOf = (db: Sql, id: string) => db.$queryRaw<{ id: string; owner: string | null; response: string }[]>`
  SELECT m.participant_id AS id, p.owner, m.response FROM grupo2.exchange_members m
  LEFT JOIN grupo2.profiles p ON p.participant_id=m.participant_id WHERE m.exchange_id=${id} ORDER BY m.participant_id`;

/** Changes the state and leaves one notice per member in the same transaction. */
export async function advance(db: Sql, exchange: Exchange, step: Step, { now, correlationId }: Cause) {
  const version = exchange.version + 1;
  await db.$executeRaw`UPDATE grupo2.exchanges SET state=${step.state}, version=${version}::int, updated=${now},
    cancel_reason=${step.state === 'cancelled' ? step.cancelReason : null} WHERE id=${exchange.id}`;
  const owners = (await membersOf(db, exchange.id)).flatMap(({ owner }) => owner ?? []);
  await recordChange(db, { kind: 'exchange', resourceId: exchange.id, roundId: exchange.round_id, version, occurredAt: now,
    correlationId, ...step }, owners);
}

/** Dissolves the whole exchange. `requeue` lists who returns to the next round with priority. */
export async function dissolve(db: Sql, exchange: Exchange, cancelReason: (Step & { state: 'cancelled' })['cancelReason'],
  requeue: string[], cause: Cause) {
  const { now } = cause;
  await advance(db, exchange, { state: 'cancelled', cancelReason }, cause);
  // A scheduled session that already ended did take place. One that was never scheduled did not, whatever its time.
  await db.$executeRaw`UPDATE grupo2.sessions SET state='cancelled'
    WHERE exchange_id=${exchange.id} AND (state='proposed' OR (state='scheduled' AND end_at>${now}))`;
  if (exchange.state !== 'proposed') {
    // Calendar may hold events. An attempt to create them can still be running, so wait until its turn is over.
    await db.$executeRaw`UPDATE grupo2.exchanges SET next_attempt_at=greatest(next_attempt_at,${now}) WHERE id=${exchange.id}`;
  }
  const ids = JSON.stringify(requeue);
  await db.$queryRaw`SELECT participant_id FROM grupo2.profiles
    WHERE participant_id IN (SELECT jsonb_array_elements_text(${ids}::jsonb)) ORDER BY participant_id FOR UPDATE`;
  await db.$executeRaw`UPDATE grupo2.profiles SET queue_priority=true
    WHERE participant_id IN (SELECT jsonb_array_elements_text(${ids}::jsonb))`;
  await db.$executeRaw`UPDATE grupo2.exchange_members SET requeued=true WHERE exchange_id=${exchange.id}
    AND participant_id IN (SELECT jsonb_array_elements_text(${ids}::jsonb))`;
}
