import { randomUUID } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { type Sql, unavailable } from '../../operations/database.js';
import { Jobs } from '../../operations/jobs.js';
import { CLOCK, type Clock } from '../../shared/clock.js';
import { APP_CONFIG, type AppConfig } from '../../shared/config.js';
import type { Call } from '../../shared/http.js';
import { ProblemException } from '../../shared/problem.js';
import { paging } from '../rounds/queries.js';
import { ratingWindow, type Rules } from '../settlement/settle.js';

export type PointsRules = Readonly<Rules>;
export const POINTS_RULES = Symbol('POINTS_RULES');
export const localRules: PointsRules = {
  rulesVersion: 'simulation-v1', pointsPerTaughtMinute: 1, pointsPerMaterialContribution: null,
};
export const disabledRules: PointsRules = {
  rulesVersion: 'disabled-d08', pointsPerTaughtMinute: 0, pointsPerMaterialContribution: null,
};

// The caller holds the exchange lock. Only the learner can trigger early credit.
// Use the business timestamp even if a worker runs late.
export async function credit(db: Sql, sessionId: string, now: Date, rules: PointsRules): Promise<void> {
  const rate = rules.pointsPerTaughtMinute;
  if (rate === 0) return;
  if (!Number.isSafeInteger(rate) || rate < 0 || rate * 60 > 2_147_483_647 || !rules.rulesVersion.trim()) unavailable();
  const cutoff = new Date(+now - ratingWindow);
  await db.$executeRaw`INSERT INTO grupo2.points_entries
      (entry_id,session_id,participant_id,points,rules_version,occurred_at)
    SELECT ${randomUUID()},s.id,s.teacher_id,
      (extract(epoch FROM s.end_at-s.start_at)/60)::int * ${rate}::int,${rules.rulesVersion},
      coalesce(learner.recorded_at,s.end_at + ${ratingWindow}::bigint * interval '1 millisecond')
    FROM grupo2.sessions s
    JOIN grupo2.profiles p ON p.participant_id=s.teacher_id
    LEFT JOIN grupo2.ratings learner ON learner.session_id=s.id AND learner.participant_id=s.learner_id
    WHERE s.id=${sessionId} AND s.state='completed' AND s.end_at<=${now}
      AND NOT EXISTS (SELECT 1 FROM grupo2.ratings WHERE session_id=s.id AND NOT held)
      AND (s.end_at<=${cutoff} OR learner.held)
    ON CONFLICT (session_id,participant_id) DO NOTHING`;
}

type Entry = {
  entry_id: string;
  session_id: string;
  points: number;
  rules_version: string;
  occurred_at: Date;
};

@Injectable()
export class Points {
  constructor(
    @Inject(Jobs) private readonly jobs: Jobs,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(POINTS_RULES) private readonly rules: PointsRules,
  ) {}

  async account(call: Call) {
    if (!call.actor.permissions.has('boomerang:read')) throw new ProblemException('ACCESS_DENIED');
    // Derive the balance from the ledger. Keep simulated entries invisible in integrated mode.
    const [row] = await this.jobs.transaction(db => db.$queryRaw<{ total: bigint }[]>`
      SELECT coalesce(sum(e.points),0) AS total FROM grupo2.profiles p
      LEFT JOIN grupo2.earned_points e ON e.participant_id=p.participant_id AND ${this.config.mode === 'local'}::boolean
      WHERE p.owner=${call.actor.subject} GROUP BY p.participant_id`);
    if (!row) throw new ProblemException('RESOURCE_NOT_FOUND');
    const balance = Number(row.total);
    if (!Number.isSafeInteger(balance)) unavailable();
    return { balance, earnedTotal: balance, transferable: false, rules: this.rules, asOf: this.clock().toISOString() };
  }

  async list(call: Call) {
    const { at, id, limit, encode } = paging(call, this.config.token.secret, 20);
    // The outer join distinguishes an empty page (one null row) from a missing profile.
    const rows = await this.jobs.transaction(db => db.$queryRaw<(Entry | { entry_id: null })[]>`
      SELECT e.entry_id,e.session_id,e.points,e.rules_version,e.occurred_at FROM grupo2.profiles p
      LEFT JOIN grupo2.earned_points e ON e.participant_id=p.participant_id AND ${this.config.mode === 'local'}::boolean
        AND (${id}::text IS NULL OR (e.occurred_at,e.entry_id)<(${at}::timestamptz,${id}::text))
      WHERE p.owner=${call.actor.subject}
      ORDER BY e.occurred_at DESC,e.entry_id DESC LIMIT ${limit + 1}`);
    if (!rows.length) throw new ProblemException('RESOURCE_NOT_FOUND');
    const entries = rows.filter(row => row.entry_id !== null);
    const last = entries[limit - 1];
    const nextCursor = entries.length > limit && last ? encode(last.occurred_at, last.entry_id) : null;
    const items = entries.slice(0, limit).map(row => ({
      entryId: row.entry_id, kind: 'session_taught', points: row.points,
      source: { kind: 'session', id: row.session_id }, rulesVersion: row.rules_version,
      occurredAt: row.occurred_at.toISOString(),
    }));
    return { items, page: { nextCursor } };
  }
}
