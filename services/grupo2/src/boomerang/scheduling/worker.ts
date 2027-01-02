import { setTimeout as sleep } from 'node:timers/promises';
import { Inject, Injectable, Logger, type OnApplicationBootstrap, type OnModuleDestroy } from '@nestjs/common';
import type { Sql } from '../../operations/database.js';
import { Jobs } from '../../operations/jobs.js';
import { CLOCK, type Clock } from '../../shared/clock.js';
import { APP_CONFIG, type AppConfig } from '../../shared/config.js';
import { ProblemException } from '../../shared/problem.js';
import { FREE_BUSY, type ReadFreeBusy } from '../availability/adapters.js';
import { calculateAvailability } from '../availability/windows.js';
import { CALENDAR_CONNECTIONS, type CalendarConnections } from '../calendar.js';
import { advance, dissolve, lockExchange, membersOf } from '../exchanges/transitions.js';
import { marginMs } from '../rounds/repository.js';
import { type Meeting, type MeetingEvent, MEETINGS, type Meetings, Refused } from './meetings.js';

const retryMs = 60_000;
// Shorter than the retry. Nobody else touches these events until this attempt has ended.
const timeoutMs = 20_000;
const giveUpMs = 24 * 3600_000;

/** `sent` when Google may have received the creation and never confirmed it. */
interface Event { eventId: string; state: string; sent: boolean }
/**
 * `turn` is the time this process wrote when it took the task. Another value means that someone else has it.
 * `refused` has the sessions whose event Google declined to create.
 */
interface Attempt { id: string; turn: Date; meetings: Meeting[]; ends: number; refused: string[] }

/** When the attempt with this turn began. It marks the invitations that it was the first to send. */
const startOf = (turn: Date) => new Date(+turn - retryMs);

const ownersOf = (meetings: Meeting[]) => [...new Set(meetings.flatMap(m => m.attendees))];

// The provider's message can carry personal data, so only the code is logged.
const reasonOf = (error: unknown) => error instanceof ProblemException ? error.code : 'UNEXPECTED';

/** Work that no request starts: answers that never came and calendar events to create or remove. */
@Injectable()
export class ExchangeWorker implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly stop = new AbortController();
  private running?: Promise<unknown>;

  constructor(
    @Inject(Jobs) private readonly jobs: Jobs,
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @Inject(MEETINGS) private readonly meetings: Meetings,
    @Inject(FREE_BUSY) private readonly freeBusy: ReadFreeBusy,
    @Inject(CALENDAR_CONNECTIONS) private readonly connections: CalendarConnections,
  ) {}

  onApplicationBootstrap() {
    // Apart, so that a slow calendar never delays an overdue answer.
    if (this.config.databaseUrl) this.running = Promise.all([this.loop(() => this.expire()), this.loop(() => this.calendar())]);
  }

  async onModuleDestroy() {
    this.stop.abort();
    await this.running;
  }

  private async loop(work: () => Promise<boolean>) {
    const { signal } = this.stop;
    while (!signal.aborted) {
      try {
        if (await work()) continue;
      } catch {
        Logger.error('Exchange worker could not access the database', ExchangeWorker.name);
      }
      await sleep(1000, undefined, { signal }).catch(() => undefined);
    }
  }

  /** One turn of each loop, for tests. Handles at most one overdue proposal and one calendar task. False when there was nothing to do. */
  async tick() {
    const expired = await this.expire();
    return (await this.calendar()) || expired;
  }

  private expire() {
    return this.jobs.transaction(async db => {
      const now = this.clock();
      const [due] = await db.$queryRaw<{ id: string }[]>`SELECT id FROM grupo2.exchanges
        WHERE state='proposed' AND response_deadline<=${now} ORDER BY response_deadline,id LIMIT 1 FOR UPDATE SKIP LOCKED`;
      const exchange = due && await lockExchange(db, due.id);
      if (!exchange) return false;
      const accepted = (await membersOf(db, exchange.id)).filter(m => m.response === 'accepted').map(m => m.id);
      await dissolve(db, exchange, 'response_expired', accepted, { now, correlationId: null });
      return true;
    });
  }

  private async calendar() {
    const now = this.clock();
    const turn = new Date(+now + retryMs);
    const task = await this.jobs.transaction(async db => {
      // The confirmation asks for the first attempt at its own time. Any later time is a retry.
      // MATERIALIZED, because a repeated subquery would claim several rows.
      const [row] = await db.$queryRaw<{ id: string; state: string; confirmedAt: Date | null; retry: boolean }[]>`
        WITH due AS MATERIALIZED (
          SELECT id, next_attempt_at FROM grupo2.exchanges WHERE next_attempt_at<=${now}
          ORDER BY next_attempt_at,id LIMIT 1 FOR UPDATE SKIP LOCKED)
        UPDATE grupo2.exchanges x SET next_attempt_at=${turn} FROM due
        WHERE x.id=due.id RETURNING x.id, x.state, x.confirmed_at AS "confirmedAt", due.next_attempt_at>x.confirmed_at AS retry`;
      if (!row) return null;
      if (row.state === 'cancelled') {
        const [started] = await db.$queryRaw<{ since: Date }[]>`UPDATE grupo2.exchanges
          SET removal_started_at=coalesce(removal_started_at,${now}) WHERE id=${row.id} RETURNING removal_started_at AS since`;
        const events = await db.$queryRaw<Event[]>`SELECT event_id AS "eventId", event_state AS state, event_sent_at IS NOT NULL AS sent FROM grupo2.sessions
          WHERE exchange_id=${row.id} AND state='cancelled' AND event_state<>'removed' ORDER BY id`;
        return { ...row, turn, since: started!.since, events, meetings: [] };
      }
      // Before any request, so that a process that stops halfway leaves the name of what it may have created.
      await db.$executeRaw`UPDATE grupo2.sessions SET event_id='g2'||encode(sha256(convert_to(id,'UTF8')),'hex'), event_state='requested'
        WHERE exchange_id=${row.id} AND state='proposed' AND event_id IS NULL`;
      const meetings = await db.$queryRaw<Meeting[]>`SELECT id AS "sessionId", event_id AS "eventId", start_at AS "startAt",
          end_at AS "endAt", modality, campus_id AS "campusId",
          ARRAY(SELECT p.owner FROM grupo2.profiles p WHERE p.participant_id IN (s.teacher_id,s.learner_id) ORDER BY p.owner) AS attendees
        FROM grupo2.sessions s WHERE exchange_id=${row.id} AND state='proposed' ORDER BY start_at,id`;
      return { ...row, turn, since: now, events: [], meetings };
    });
    if (!task) return false;
    await (task.state === 'cancelled' ? this.remove(task) : this.create(task));
    return true;
  }

  private async create({ id, turn, meetings, confirmedAt, retry }: { id: string; turn: Date; meetings: Meeting[]; confirmedAt: Date | null; retry: boolean }) {
    const first = Math.min(...meetings.map(m => +m.startAt));
    const limit = Math.min(+(confirmedAt ?? this.clock()) + giveUpMs, first - marginMs);
    // A late confirmation still gets one attempt, as long as no session has started.
    const attempt: Attempt = { id, turn, meetings, ends: retry ? limit : first, refused: [] };
    const events = new Map<string, MeetingEvent>();
    let ready = false;
    let reason = 'NOT_READY';
    try {
      ready = await this.arrange(attempt, events, AbortSignal.timeout(timeoutMs));
    } catch (error) {
      reason = reasonOf(error);
    }
    if (!ready) Logger.warn(`exchange=${id} calendar events were not created reason=${reason}`, ExchangeWorker.name);
    await this.jobs.transaction(async db => {
      const exchange = await lockExchange(db, id);
      await db.$executeRaw`UPDATE grupo2.sessions SET event_state='created' WHERE exchange_id=${id}
        AND event_state IN ('requested','removed') AND id IN (SELECT jsonb_array_elements_text(${JSON.stringify([...events.keys()])}::jsonb))`;
      // Only this attempt's own mark: an earlier one may still be on its way.
      await db.$executeRaw`UPDATE grupo2.sessions SET event_sent_at=NULL WHERE exchange_id=${id} AND event_sent_at=${startOf(turn)}
        AND id IN (SELECT jsonb_array_elements_text(${JSON.stringify(attempt.refused)}::jsonb))`;
      if (exchange?.state === 'cancelled' && events.size) {
        // The removal may have looked for these events before they existed. Now they are known, so it starts again at once.
        await db.$executeRaw`UPDATE grupo2.exchanges SET next_attempt_at=${this.clock()} WHERE id=${id}`;
      }
      if (exchange?.state !== 'confirmed' || !await this.holds(db, attempt)) return;
      // Someone may have withdrawn the permission while this waited for the exchange.
      if (ready) {
        try {
          await this.assertPermitted(meetings);
        } catch (error) {
          ready = false;
          Logger.warn(`exchange=${id} links were not published reason=${reasonOf(error)}`, ExchangeWorker.name);
        }
      }
      const cause = { now: this.clock(), correlationId: null };
      if (ready && +cause.now < attempt.ends) {
        for (const [sessionId, { link }] of events) {
          await db.$executeRaw`UPDATE grupo2.sessions SET state='scheduled', meeting_url=${link} WHERE id=${sessionId}`;
        }
        await advance(db, exchange, { state: 'scheduled' }, cause);
        await db.$executeRaw`UPDATE grupo2.exchanges SET next_attempt_at=NULL WHERE id=${id}`;
      } else if (+cause.now >= limit) {
        // Nobody is at fault, so everyone returns with priority.
        await dissolve(db, exchange, 'scheduling_failed', (await membersOf(db, id)).map(m => m.id), cause);
      }
    });
  }

  private async holds(db: Sql, { id, turn }: Pick<Attempt, 'id' | 'turn'>) {
    const [row] = await db.$queryRaw<{ held: boolean | null }[]>`SELECT next_attempt_at=${turn} AS held FROM grupo2.exchanges WHERE id=${id}`;
    return row?.held === true;
  }

  /** True when every event is ready. Fills `events` as it goes, because those created before a failure exist too. */
  private async arrange(attempt: Attempt, events: Map<string, MeetingEvent>, signal: AbortSignal) {
    const { meetings } = attempt;
    await this.assertAllowed(attempt, signal);
    // The answer of an earlier attempt may have been lost, so look before creating.
    for (const meeting of meetings) {
      const event = await this.meetings.find(meeting, { signal, check: () => this.assertAllowed(attempt, signal) });
      if (event) events.set(meeting.sessionId, event);
    }
    const missing = meetings.filter(m => !events.has(m.sessionId));
    for (const [i, meeting] of missing.entries()) {
      // A clash in a later session must be known before the first invitation.
      const check = () => this.assertAllowed(attempt, signal, missing.slice(i), meeting.sessionId);
      try {
        events.set(meeting.sessionId, await this.meetings.create(meeting, { signal, check }));
      } catch (error) {
        if (error instanceof Refused) attempt.refused.push(meeting.sessionId);
        throw error;
      }
    }
    if (!meetings.every(m => m.modality === 'in_person' || events.get(m.sessionId)?.link)) return false;
    await this.assertAllowed(attempt, signal);
    return true;
  }

  /**
   * Google invites at once, so this runs before every change and before publishing the links. Each calendar is read
   * again even without a new event, because that is what proves the permission. An existing event already fills its
   * own hour, so only `missing` must be free. The session never moves, and a clash waits for the next attempt.
   * `sending` is the session whose invitation goes out right after this.
   */
  private async assertAllowed(attempt: Attempt, signal: AbortSignal, missing: Meeting[] = [], sending?: string) {
    const { id, turn, meetings, ends } = attempt;
    if (meetings.some(m => m.attendees.length !== 2)) throw new ProblemException('RESOURCE_NOT_FOUND');
    await this.assertPermitted(meetings);
    await Promise.all(ownersOf(meetings).map(async owner => {
      const own = missing.filter(m => m.attendees.includes(owner));
      const asked = own.length ? own : meetings.slice(0, 1);
      const [from, to] = [Math.min(...asked.map(m => +m.startAt)), Math.max(...asked.map(m => +m.endAt))];
      const reading = await this.freeBusy(owner, { from: new Date(from).toISOString(), to: new Date(to).toISOString() }, signal);
      for (const { startAt, endAt } of own) {
        const hour = [{ startAt: startAt.toISOString(), endAt: endAt.toISOString() }];
        const { windows } = calculateAvailability({ start: +startAt, end: +endAt }, +endAt - +startAt === 3600_000 ? 60 : 45, [hour], reading);
        if (!windows.length) throw new ProblemException('STATE_CONFLICT');
      }
    }));
    // Again, because reading the calendars takes time.
    await this.assertPermitted(meetings);
    if (+this.clock() >= ends) throw new ProblemException('STATE_CONFLICT');
    // Last, because a cancellation is final as soon as it is saved. One that arrives later finds the mark and looks for the event.
    const current = await this.jobs.transaction(async db => {
      const held = sending
        ? await db.$executeRaw`UPDATE grupo2.sessions SET event_sent_at=coalesce(event_sent_at,${startOf(turn)}) WHERE id=${sending} AND exchange_id IN (
            SELECT id FROM grupo2.exchanges WHERE id=${id} AND state='confirmed' AND next_attempt_at=${turn} FOR UPDATE SKIP LOCKED)`
        : (await db.$queryRaw<unknown[]>`SELECT 1::int AS n FROM grupo2.exchanges
            WHERE id=${id} AND state='confirmed' AND next_attempt_at=${turn} FOR UPDATE SKIP LOCKED`).length;
      if (held !== 1) return false;
      // Either query can wait. A recovered event can still require a PATCH to request its Meet link.
      await this.assertPermitted(meetings);
      if (signal.aborted || +this.clock() >= ends) throw new ProblemException('STATE_CONFLICT');
      return true;
    });
    if (!current) throw new ProblemException('STATE_CONFLICT');
  }

  /** The last known state of each permission. It never calls Google, so it can run while the exchange is locked. */
  private async assertPermitted(meetings: Meeting[]) {
    const known = await Promise.all(ownersOf(meetings).map(owner => this.connections.of(owner)));
    if (known.some(({ state }) => state === 'revoked')) throw new ProblemException('EXTERNAL_AUTHORIZATION_REQUIRED');
  }

  private async remove({ id, turn, since, events }: { id: string; turn: Date; since: Date; events: Event[] }) {
    const signal = AbortSignal.timeout(timeoutMs);
    const removed: string[] = [];
    let reason = '';
    for (const { eventId, state, sent } of events) {
      try {
        const outcome = await this.meetings.remove(eventId, signal);
        // Google keeps deleted events. One it had confirmed cannot be unknown, unless this is another calendar.
        if (outcome === 'missing' && state === 'created') throw new ProblemException('RESOURCE_NOT_FOUND');
        // An invitation that was sent can still arrive, so its absence proves nothing.
        if (outcome === 'missing' && sent) reason ||= 'UNCONFIRMED';
        else removed.push(eventId);
      } catch (error) {
        reason = reasonOf(error);
      }
    }
    await this.jobs.transaction(async db => {
      await lockExchange(db, id);
      await db.$executeRaw`UPDATE grupo2.sessions SET event_state='removed' WHERE exchange_id=${id}
        AND event_id IN (SELECT jsonb_array_elements_text(${JSON.stringify(removed)}::jsonb))`;
      if (!await this.holds(db, { id, turn })) return;
      const now = this.clock();
      const limit = +since + giveUpMs;
      if (reason && +now >= limit) {
        Logger.error(`exchange=${id} calendar events must be removed by hand reason=${reason}`, ExchangeWorker.name);
        await db.$executeRaw`UPDATE grupo2.sessions SET event_state='remove_failed'
          WHERE exchange_id=${id} AND state='cancelled' AND event_state<>'removed'`;
      } else if (reason) Logger.warn(`exchange=${id} calendar events were not removed reason=${reason}`, ExchangeWorker.name);
      const left = await db.$queryRaw<unknown[]>`SELECT 1::int AS n FROM grupo2.sessions
        WHERE exchange_id=${id} AND state='cancelled' AND event_state IN ('requested','created') LIMIT 1`;
      // Each pause is as long as the time since the first attempt, so a long outage gets few attempts.
      const pause = Math.max(retryMs, +now - +since);
      const next = left.length ? new Date(reason ? Math.min(limit, +now + pause) : +now) : null;
      await db.$executeRaw`UPDATE grupo2.exchanges SET next_attempt_at=${next} WHERE id=${id}`;
    });
  }
}
