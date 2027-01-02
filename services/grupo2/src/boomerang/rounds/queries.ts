import { createHmac, timingSafeEqual } from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { type Sql, unavailable } from '../../operations/database.js';
import { Jobs } from '../../operations/jobs.js';
import { APP_CONFIG, type AppConfig } from '../../shared/config.js';
import type { Call } from '../../shared/http.js';
import { ProblemException } from '../../shared/problem.js';

type RoundRow = {
  id: string;
  state: string;
  version: number;
  scheduled_at: Date;
  started_at: Date | null;
  completed_at: Date | null;
  horizon_from: Date;
  horizon_to: Date;
  response_deadline: Date | null;
  stats: unknown;
};

type SessionRow = {
  id: string;
  teacher_id: string;
  learner_id: string;
  subject_id: string;
  topic_ids: string[];
  start_at: string;
  end_at: string;
  modality: string;
  campus_id: string | null;
  room_text: string | null;
  meeting_url: string | null;
  state: string;
};

type ExchangeRow = {
  id: string;
  round_id: string;
  kind: string;
  state: string;
  cancel_reason: string | null;
  response_deadline: Date;
  version: number;
  participant_id: string;
  response: string;
  requeued: boolean;
  participants: number;
  pending: number;
  sessions: SessionRow[] | null;
  created: Date;
  updated: Date;
};

const missing = () => new ProblemException('RESOURCE_NOT_FOUND');
const badCursor = () => new ProblemException('INVALID_OR_INSUFFICIENT_INPUT', {
  errors: [{ path: '/cursor', message: 'No corresponde a este listado.' }],
});

// The position is public. Neither the subject nor the filter needs to appear in the cursor.
function paging(call: Call, secret: string, fallback: number) {
  const { actor, operationId, input: { query } } = call;
  if (!actor.permissions.has('boomerang:read')) throw new ProblemException('ACCESS_DENIED');
  const limit = Number(query.limit ?? fallback);
  const sign = (payload: string) => createHmac('sha256', secret)
    .update(JSON.stringify(['boomerang:cursor:v1', operationId, actor.subject, query.state ?? null, payload]))
    .digest('base64url');
  let at: Date | null = null;
  let id: string | null = null;
  let scheduled = false;
  if (query.cursor !== undefined) {
    if (typeof query.cursor !== 'string' || query.cursor.length > 1024) throw badCursor();
    const [payload, tag, ...extra] = query.cursor.split('.');
    if (!payload || !tag || extra.length || Buffer.byteLength(tag) !== 43 ||
        !timingSafeEqual(Buffer.from(tag), Buffer.from(sign(payload)))) throw badCursor();
    const [, first, instant, key] = /^([01]):(-?\d+):(.+)$/u.exec(Buffer.from(payload, 'base64url').toString()) ?? [];
    if (!key || !instant) throw badCursor();
    scheduled = first === '1';
    at = new Date(Number(instant));
    if (!Number.isFinite(at.getTime())) throw badCursor();
    id = key;
  }
  function encode(time: Date, key: string, first = false) {
    const payload = Buffer.from(`${Number(first)}:${time.getTime()}:${key}`).toString('base64url');
    return payload + '.' + sign(payload);
  }
  return { at, id, scheduled, limit, encode };
}

function round(row: RoundRow) {
  return {
    roundId: row.id, state: row.state, version: row.version, scheduledAt: row.scheduled_at.toISOString(),
    startedAt: row.started_at?.toISOString() ?? null, completedAt: row.completed_at?.toISOString() ?? null,
    horizon: { from: row.horizon_from.toISOString(), to: row.horizon_to.toISOString() },
    responseDeadline: row.state === 'completed' ? row.response_deadline?.toISOString() ?? null : null,
    stats: row.stats,
  };
}

// Opaque participant IDs are assigned at profile creation. Replace the alias once AURA supplies display names.
const participant = (participantId: string) => ({ participantId, displayName: 'Participante ' + participantId.slice(0, 8) });

function exchange(row: ExchangeRow) {
  // A missing leg must never look like free study time to ChronoStudy.
  if (!row.sessions?.length || row.sessions.length > 2) throw new ProblemException('DEPENDENCY_UNAVAILABLE');
  return {
    exchangeId: row.id, roundId: row.round_id, kind: row.kind, participantCount: row.participants,
    state: row.state, cancelReason: row.cancel_reason, responseDeadline: row.response_deadline.toISOString(),
    version: row.version, myResponse: row.response, pendingResponses: row.pending,
    requeuedWithPriority: row.requeued, createdAt: row.created.toISOString(), updatedAt: row.updated.toISOString(),
    sessions: row.sessions.map(session => {
      const arranged = (row.state === 'scheduled' || row.state === 'completed') &&
        (session.state === 'scheduled' || session.state === 'completed');
      return {
        sessionId: session.id, myRole: session.teacher_id === row.participant_id ? 'teacher' : 'learner',
        teacher: participant(session.teacher_id), learner: participant(session.learner_id),
        subjectId: session.subject_id, topicIds: session.topic_ids, timeZone: 'America/Caracas',
        startAt: new Date(session.start_at).toISOString(), endAt: new Date(session.end_at).toISOString(),
        modality: session.modality, state: session.state, myRating: null,
        location: arranged && session.modality === 'in_person' && session.campus_id
          ? { campusId: session.campus_id, roomText: session.room_text, roomAvailabilityGuaranteed: false } : null,
        meetingUrl: arranged && session.modality === 'online' ? session.meeting_url : null,
      };
    }),
  };
}

type Filter = { exchangeId: string | null; state: unknown; at: Date | null; id: string | null; limit: number };

/**
 * One statement gives the list, counts and own sessions the same snapshot, even during a cancellation.
 * `occupancy` names, in that snapshot, every exchange that takes time from this person, whatever the filter is.
 * `updated` could not tell, because a change can be saved after others that have a later time.
 * `exchanges.id` has another collation than the columns that refer to it, so joining by it would skip their indexes.
 */
async function ownRows(db: Sql, owner: string, { exchangeId, state, at, id, limit }: Filter) {
  const rows = await db.$queryRaw<(ExchangeRow & { occupancy: string } | { id: null; occupancy: string })[]>`
    WITH occupancy AS (
      SELECT encode(sha256(convert_to(coalesce(string_agg(e.id || ':' || e.version || ':' || (
        SELECT string_agg(s.id || ':' || s.state, ',' ORDER BY s.id) FROM grupo2.sessions s WHERE s.exchange_id = m.exchange_id
      ), ';' ORDER BY e.id), ''), 'UTF8')), 'hex') AS value
      FROM grupo2.profiles p
      JOIN grupo2.exchange_members m ON m.participant_id = p.participant_id
      JOIN grupo2.exchanges e ON e.id = m.exchange_id
      WHERE p.owner = ${owner} AND e.state IN ('confirmed', 'scheduled')
    ), mine AS (
      SELECT e.id, e.round_id, e.kind, e.state, e.cancel_reason, e.response_deadline, e.version,
             e.created, e.updated, m.exchange_id, m.participant_id, m.response, m.requeued
      FROM grupo2.profiles p
      JOIN grupo2.exchange_members m ON m.participant_id = p.participant_id
      JOIN grupo2.exchanges e ON e.id = m.exchange_id
      WHERE p.owner = ${owner} AND (${exchangeId}::text IS NULL OR e.id = ${exchangeId})
        AND (${state}::text IS NULL OR e.state = ${state})
        AND (${id}::text IS NULL OR (e.updated, e.id) < (${at}::timestamptz, ${id}::text))
      ORDER BY e.updated DESC, e.id DESC LIMIT ${limit}
    )
    SELECT occupancy.value AS occupancy, mine.*, members.participants, members.pending,
      (SELECT jsonb_agg(to_jsonb(s) ORDER BY s.start_at, s.id)
       FROM grupo2.sessions s WHERE s.exchange_id = mine.exchange_id
         AND mine.participant_id IN (s.teacher_id, s.learner_id)) AS sessions
    FROM occupancy
    LEFT JOIN mine ON true
    LEFT JOIN LATERAL (
      SELECT count(*)::int AS participants, (count(*) FILTER (WHERE response = 'pending'))::int AS pending
      FROM grupo2.exchange_members WHERE exchange_id = mine.exchange_id
    ) members ON true
    ORDER BY mine.updated DESC, mine.id DESC`;
  // Without exchanges there is still one row, which only has the occupancy.
  return { occupancy: rows[0]?.occupancy ?? unavailable(), rows: rows.filter(row => row.id !== null) };
}

/** What one member sees of an exchange, read inside the caller's transaction. */
export async function ownExchange(db: Sql, owner: string, exchangeId: string) {
  const { rows: [row] } = await ownRows(db, owner, { exchangeId, state: null, at: null, id: null, limit: 1 });
  if (!row) throw missing();
  return exchange(row);
}

@Injectable()
export class RoundQueries {
  constructor(
    @Inject(Jobs) private readonly jobs: Jobs,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  listRounds(call: Call) { return this.rounds(call, null); }

  async getRound(call: Call) {
    const { roundId } = call.input.path;
    if (!roundId) throw missing();
    const [item] = (await this.rounds(call, roundId)).items;
    if (!item) throw missing();
    return item;
  }

  /** `occupancy` is the same in two pages when both were read from the same occupations. */
  listExchanges(call: Call) { return this.exchanges(call, null); }

  async getExchange(call: Call) {
    const { exchangeId } = call.input.path;
    if (!exchangeId) throw missing();
    const { list: { items: [item] } } = await this.exchanges(call, exchangeId);
    if (!item) throw missing();
    return item;
  }

  private async rounds(call: Call, roundId: string | null) {
    const { role, permissions } = call.actor;
    const showStats = role === 'ADMIN' && (permissions.has('boomerang:admin') || permissions.has('boomerang:coordination'));
    const { at, id, scheduled, limit, encode } = paging(call, this.config.token.secret, 10);
    const rows = await this.jobs.transaction(db => db.$queryRaw<RoundRow[]>`
      SELECT id, state, version, scheduled_at, started_at, completed_at, horizon_from, horizon_to, response_deadline,
             CASE WHEN ${showStats}::boolean THEN stats END AS stats
      FROM grupo2.rounds
      WHERE (${roundId}::text IS NULL OR id = ${roundId})
        AND (${id}::text IS NULL OR (state = 'scheduled', scheduled_at, id) < (${scheduled}::boolean, ${at}::timestamptz, ${id}::text))
      ORDER BY (state = 'scheduled') DESC, scheduled_at DESC, id DESC LIMIT ${limit + 1}`);
    const last = rows[limit - 1];
    const nextCursor = rows.length > limit && last ? encode(last.scheduled_at, last.id, last.state === 'scheduled') : null;
    return { items: rows.slice(0, limit).map(round), page: { nextCursor } };
  }

  private async exchanges(call: Call, exchangeId: string | null) {
    const { at, id, limit, encode } = paging(call, this.config.token.secret, 20);
    const state = call.input.query.state ?? null;
    const { occupancy, rows } = await this.jobs.transaction(db => ownRows(db, call.actor.subject, { exchangeId, state, at, id, limit: limit + 1 }));
    const last = rows[limit - 1];
    const nextCursor = rows.length > limit && last ? encode(last.updated, last.id) : null;
    return { occupancy, list: { items: rows.slice(0, limit).map(exchange), page: { nextCursor } } };
  }
}
