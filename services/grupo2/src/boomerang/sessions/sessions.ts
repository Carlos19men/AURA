import { Inject, Injectable } from '@nestjs/common';
import { type Sql, unavailable } from '../../operations/database.js';
import { Jobs } from '../../operations/jobs.js';
import { CLOCK, type Clock } from '../../shared/clock.js';
import type { Call } from '../../shared/http.js';
import { ProblemException } from '../../shared/problem.js';
import { WriteExecutor } from '../../shared/write-executor.js';
import type { Exchange } from '../exchanges/transitions.js';
import { credit, POINTS_RULES, type PointsRules } from '../points/points.js';
import { ratingWindow } from '../settlement/settle.js';
import { closeSession, finishOne, settleOne, touch } from './closure.js';

const missing = () => new ProblemException('RESOURCE_NOT_FOUND');
const conflict = () => new ProblemException('STATE_CONFLICT');
type Totals = { taught: number; received: number; completed: number; ratings: number; reputation: number | null };

async function ownSession(db: Sql, subject: string, id: string) {
  // Membership of a three-person exchange alone does not authorize a report.
  const [row] = await db.$queryRaw<(Exchange & { participant_id: string })[]>`
    SELECT e.id,e.round_id,e.version,e.state,e.response_deadline,p.participant_id
    FROM grupo2.sessions s JOIN grupo2.exchanges e ON e.id=s.exchange_id
    JOIN grupo2.profiles p ON p.participant_id IN (s.teacher_id,s.learner_id)
    WHERE s.id=${id} AND p.owner=${subject} FOR UPDATE OF e`;
  if (!row) throw missing();
  return row;
}

@Injectable()
export class Sessions {
  constructor(
    @Inject(Jobs) private readonly jobs: Jobs,
    @Inject(WriteExecutor) private readonly writes: WriteExecutor,
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(POINTS_RULES) private readonly rules: PointsRules,
  ) {}

  async tick() {
    const closed = await this.jobs.transaction(db => finishOne(db, this.clock(), this.rules));
    const settled = await this.jobs.transaction(db => settleOne(db, this.clock(), this.rules));
    return closed || settled;
  }

  rate(call: Call) {
    const { actor: { subject }, input: { path: { sessionId }, body } } = call;
    if (!sessionId) throw missing();
    const { held, rating } = body as { held: boolean; rating: number | null };
    return this.writes.execute(call, {
      apply: async ({ db }) => {
        if (!db) return unavailable();
        const exchange = await ownSession(db, subject, sessionId);
        // Re-read after the exchange lock. The previous writer may have closed or cancelled it.
        const [session] = await db.$queryRaw<{ state: string; end_at: Date; settled: boolean }[]>`
          SELECT state,end_at,points_due_at IS NULL AND
            EXISTS (SELECT 1 FROM grupo2.earned_points WHERE session_id=s.id) AS settled
          FROM grupo2.sessions s WHERE id=${sessionId}`;
        const now = this.clock();
        // A slower replica must not reopen a session already settled at the deadline.
        if (!session || session.settled || now < session.end_at || +now >= +session.end_at + ratingWindow) throw conflict();
        if (session.state === 'scheduled') {
          if (!await closeSession(db, exchange, sessionId, { now, correlationId: call.requestId }, this.rules)) throw conflict();
        } else if (session.state !== 'completed' && session.state !== 'not_held') throw conflict();

        const inserted = await db.$executeRaw`INSERT INTO grupo2.ratings(session_id,participant_id,held,rating,recorded_at)
          VALUES (${sessionId},${exchange.participant_id},${held},${rating}::int,${now}) ON CONFLICT DO NOTHING`;
        if (!inserted) throw conflict();
        if (!held && session.state !== 'not_held') {
          await db.$executeRaw`UPDATE grupo2.sessions SET state='not_held',points_due_at=NULL WHERE id=${sessionId}`;
          // A lazy close already versioned this change and may have emitted the final exchange event.
          if (session.state !== 'scheduled') await touch(db, exchange.id, now);
        } else if (held && session.state !== 'not_held' && this.rules.pointsPerTaughtMinute > 0) {
          await credit(db, sessionId, now, this.rules);
          // Leave the deadline in place while the other participant can still report a no-show.
          await db.$executeRaw`UPDATE grupo2.sessions SET points_due_at=NULL WHERE id=${sessionId}
            AND (SELECT count(*) FROM grupo2.ratings WHERE session_id=${sessionId} AND held)=2`;
        }
        return { sessionId, held, rating, recordedAt: now.toISOString() };
      },
      authorizeReplay: async ({ db }) => {
        if (!db) return unavailable();
        await ownSession(db, subject, sessionId);
      },
    });
  }

  async balance(call: Call) {
    if (!call.actor.permissions.has('boomerang:read')) throw new ProblemException('ACCESS_DENIED');
    // The view has one row per participant. LIMIT keeps the lateral lookup scoped to that
    // participant so PostgreSQL can use both partial indexes before grouping sessions.
    const [row] = await this.jobs.transaction(db => db.$queryRaw<Totals[]>`
      SELECT coalesce(b.taught,0) AS taught, coalesce(b.received,0) AS received, coalesce(b.completed,0) AS completed,
        coalesce(b.ratings,0) AS ratings, b.reputation
      FROM grupo2.profiles p
      LEFT JOIN LATERAL (
        SELECT taught,received,completed,ratings,reputation
        FROM grupo2.session_balances WHERE participant_id=p.participant_id
        LIMIT 1
      ) b ON true
      WHERE p.owner=${call.actor.subject}`);
    if (!row) throw missing();
    return { hoursTaught: row.taught / 60, hoursReceived: row.received / 60, balanceHours: (row.taught - row.received) / 60,
      completedSessions: row.completed, reputation: { average: row.reputation, ratingsCount: row.ratings },
      asOf: this.clock().toISOString() };
  }
}
