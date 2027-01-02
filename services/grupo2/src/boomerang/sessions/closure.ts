import { recordChange } from '../../events/outbox.js';
import type { Sql } from '../../operations/database.js';
import { advance, type Cause, type Exchange } from '../exchanges/transitions.js';
import { credit, type PointsRules } from '../points/points.js';
import { ratingWindow } from '../settlement/settle.js';

export async function touch(db: Sql, exchangeId: string, now: Date) {
  await db.$executeRaw`UPDATE grupo2.exchanges SET version=version+1,updated=${now} WHERE id=${exchangeId}`;
}

/** The exchange must be locked first, including when the rating request beats the worker. */
export async function closeSession(db: Sql, exchange: Exchange, id: string, cause: Cause, rules: PointsRules) {
  const { now, correlationId } = cause;
  const [session] = await db.$queryRaw<{ teacher_id: string; learner_id: string; end_at: Date }[]>`
    UPDATE grupo2.sessions SET state='completed'
    WHERE id=${id} AND exchange_id=${exchange.id} AND state='scheduled' AND end_at<=${now}
    RETURNING teacher_id,learner_id,end_at`;
  if (!session) return false;
  const due = new Date(+session.end_at + ratingWindow);
  const owners = await db.$queryRaw<{ owner: string }[]>`SELECT owner FROM grupo2.profiles
    WHERE participant_id IN (${session.teacher_id},${session.learner_id})`;
  await recordChange(db, { kind: 'session', resourceId: id, exchangeId: exchange.id, occurredAt: now,
    ratingDueAt: due, correlationId }, owners.map(o => o.owner));

  // A cancellation can leave earlier, already finished sessions to close.
  // It must never resurrect the exchange or cancel a lesson that took place.
  const [unfinished] = await db.$queryRaw<unknown[]>`SELECT 1::int FROM grupo2.sessions
    WHERE exchange_id=${exchange.id} AND state NOT IN ('completed','not_held') LIMIT 1`;
  if (exchange.state === 'scheduled' && !unfinished) {
    await advance(db, exchange, { state: 'completed' }, cause);
  } else {
    await touch(db, exchange.id, now);
  }

  if (rules.pointsPerTaughtMinute > 0) {
    if (due <= now) await credit(db, id, now, rules);
    else await db.$executeRaw`UPDATE grupo2.sessions SET points_due_at=${due} WHERE id=${id}`;
  }
  return true;
}

export async function finishOne(db: Sql, now: Date, rules: PointsRules) {
  const [row] = await db.$queryRaw<(Exchange & { session_id: string })[]>`
    SELECT e.id,e.round_id,e.version,e.state,e.response_deadline,s.id AS session_id
    FROM grupo2.sessions s JOIN grupo2.exchanges e ON e.id=s.exchange_id
    WHERE s.state='scheduled' AND s.end_at<=${now} AND e.state IN ('scheduled','cancelled')
    ORDER BY s.end_at,s.id LIMIT 1 FOR UPDATE OF e SKIP LOCKED`;
  if (!row) return false;
  return closeSession(db, row, row.session_id, { now, correlationId: null }, rules);
}

export async function settleOne(db: Sql, now: Date, rules: PointsRules) {
  if (!rules.pointsPerTaughtMinute) return false;
  const [row] = await db.$queryRaw<{ id: string }[]>`
    SELECT s.id FROM grupo2.sessions s JOIN grupo2.exchanges e ON e.id=s.exchange_id
    WHERE s.points_due_at<=${now} ORDER BY s.points_due_at,s.id LIMIT 1 FOR UPDATE OF e SKIP LOCKED`;
  if (!row) return false;
  await credit(db, row.id, now, rules);
  await db.$executeRaw`UPDATE grupo2.sessions SET points_due_at=NULL WHERE id=${row.id}`;
  return true;
}
