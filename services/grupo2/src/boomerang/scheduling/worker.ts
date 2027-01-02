import { setTimeout as sleep } from 'node:timers/promises';
import { Inject, Injectable, Logger, type OnApplicationBootstrap, type OnModuleDestroy } from '@nestjs/common';
import { Jobs } from '../../operations/jobs.js';
import { CLOCK, type Clock } from '../../shared/clock.js';
import { APP_CONFIG, type AppConfig } from '../../shared/config.js';
import { ProblemException } from '../../shared/problem.js';
import { FREE_BUSY, type ReadFreeBusy } from '../availability/adapters.js';
import { calculateAvailability } from '../availability/windows.js';
import { CALENDAR_CONNECTIONS, type CalendarConnections } from '../calendar.js';
import { advance, dissolve, lockExchange, membersOf } from '../exchanges/transitions.js';
import { marginMs } from '../rounds/repository.js';
import { type Meeting, type MeetingEvent, MEETINGS, type Meetings } from './meetings.js';

const retryMs = 60_000;
// Shorter than the retry. Nobody else touches these events until this attempt has ended.
const timeoutMs = 20_000;
const giveUpMs = 24 * 3600_000;

interface Event { eventId: string; state: string }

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
    const task = await this.jobs.transaction(async db => {
      // The confirmation asks for the first attempt at its own time. Any later time is a retry.
      // MATERIALIZED, because a repeated subquery would claim several rows.
      const [row] = await db.$queryRaw<{ id: string; state: string; confirmedAt: Date | null; retry: boolean }[]>`
        WITH due AS MATERIALIZED (
          SELECT id, next_attempt_at FROM grupo2.exchanges WHERE next_attempt_at<=${now}
          ORDER BY next_attempt_at,id LIMIT 1 FOR UPDATE SKIP LOCKED)
        UPDATE grupo2.exchanges x SET next_attempt_at=${new Date(+now + retryMs)} FROM due
        WHERE x.id=due.id RETURNING x.id, x.state, x.confirmed_at AS "confirmedAt", due.next_attempt_at>x.confirmed_at AS retry`;
      if (!row) return null;
      if (row.state === 'cancelled') {
        const [started] = await db.$queryRaw<{ since: Date }[]>`UPDATE grupo2.exchanges
          SET removal_started_at=coalesce(removal_started_at,${now}) WHERE id=${row.id} RETURNING removal_started_at AS since`;
        const events = await db.$queryRaw<Event[]>`SELECT event_id AS "eventId", event_state AS state FROM grupo2.sessions
          WHERE exchange_id=${row.id} AND state='cancelled' AND event_state<>'removed' ORDER BY id`;
        return { ...row, since: started!.since, events, meetings: [] };
      }
      // Before any request, so that a process that stops halfway leaves the name of what it may have created.
      await db.$executeRaw`UPDATE grupo2.sessions SET event_id='g2'||encode(sha256(convert_to(id,'UTF8')),'hex'), event_state='requested'
        WHERE exchange_id=${row.id} AND state='proposed' AND event_id IS NULL`;
      const meetings = await db.$queryRaw<Meeting[]>`SELECT id AS "sessionId", event_id AS "eventId", start_at AS "startAt",
          end_at AS "endAt", modality, campus_id AS "campusId",
          ARRAY(SELECT p.owner FROM grupo2.profiles p WHERE p.participant_id IN (s.teacher_id,s.learner_id) ORDER BY p.owner) AS attendees
        FROM grupo2.sessions s WHERE exchange_id=${row.id} AND state='proposed' ORDER BY start_at,id`;
      return { ...row, since: now, events: [], meetings };
    });
    if (!task) return false;
    await (task.state === 'cancelled' ? this.remove(task) : this.create(task));
    return true;
  }

  private async create({ id, meetings, confirmedAt, retry }: { id: string; meetings: Meeting[]; confirmedAt: Date | null; retry: boolean }) {
    const first = Math.min(...meetings.map(m => +m.startAt));
    const limit = Math.min(+(confirmedAt ?? this.clock()) + giveUpMs, first - marginMs);
    const events = new Map<string, MeetingEvent>();
    let reason = 'NOT_READY';
    // A late confirmation still gets one attempt, as long as no session has started.
    if (+this.clock() < (retry ? limit : first)) {
      try {
        await this.arrange(id, meetings, events, AbortSignal.timeout(timeoutMs));
      } catch (error) {
        reason = reasonOf(error);
      }
    }
    const ready = meetings.every(m => events.has(m.sessionId) && (m.modality === 'in_person' || events.get(m.sessionId)?.link));
    if (!ready) Logger.warn(`exchange=${id} calendar events were not created reason=${reason}`, ExchangeWorker.name);
    await this.jobs.transaction(async db => {
      const exchange = await lockExchange(db, id);
      await db.$executeRaw`UPDATE grupo2.sessions SET event_state='created' WHERE exchange_id=${id}
        AND event_state IN ('requested','removed') AND id IN (SELECT jsonb_array_elements_text(${JSON.stringify([...events.keys()])}::jsonb))`;
      if (exchange?.state === 'cancelled' && events.size) {
        // The cancellation asked for the removal, but it may have ended before these events existed.
        await db.$executeRaw`UPDATE grupo2.exchanges SET next_attempt_at=coalesce(next_attempt_at,${this.clock()}) WHERE id=${id}`;
      }
      if (exchange?.state !== 'confirmed') return;
      const cause = { now: this.clock(), correlationId: null };
      if (ready) {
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

  /** Fills `events` as it goes, because those created before a failure exist too. */
  private async arrange(id: string, meetings: Meeting[], events: Map<string, MeetingEvent>, signal: AbortSignal) {
    // The answer of an earlier attempt may have been lost, so look before creating.
    for (const meeting of meetings) {
      const event = await this.meetings.find(meeting, signal);
      if (event) events.set(meeting.sessionId, event);
    }
    // An existing event already fills its own hour in both calendars, so only the missing ones are checked.
    const missing = meetings.filter(m => !events.has(m.sessionId));
    await this.assertFree(missing, signal);
    for (const meeting of missing) {
      // Google invites at once, so look for a cancellation before each event.
      const [current] = await this.jobs.transaction(db => db.$queryRaw<{ state: string }[]>`SELECT state FROM grupo2.exchanges WHERE id=${id}`);
      if (current?.state !== 'confirmed') throw new ProblemException('STATE_CONFLICT');
      events.set(meeting.sessionId, await this.meetings.create(meeting, signal));
    }
  }

  /** Calendars may have changed since the round. The session never moves, so a clash waits for the next attempt. */
  private async assertFree(meetings: Meeting[], signal: AbortSignal) {
    const people = new Map<string, Meeting[]>();
    for (const meeting of meetings) {
      if (meeting.attendees.length !== 2) throw new ProblemException('RESOURCE_NOT_FOUND');
      for (const owner of meeting.attendees) people.set(owner, [...people.get(owner) ?? [], meeting]);
    }
    await Promise.all([...people].map(async ([owner, own]) => {
      if ((await this.connections.of(owner)).state === 'revoked') throw new ProblemException('EXTERNAL_AUTHORIZATION_REQUIRED');
      const [from, to] = [Math.min(...own.map(m => +m.startAt)), Math.max(...own.map(m => +m.endAt))];
      const reading = await this.freeBusy(owner, { from: new Date(from).toISOString(), to: new Date(to).toISOString() }, signal);
      for (const { startAt, endAt } of own) {
        const hour = [{ startAt: startAt.toISOString(), endAt: endAt.toISOString() }];
        const { windows } = calculateAvailability({ start: +startAt, end: +endAt }, +endAt - +startAt === 3600_000 ? 60 : 45, [hour], reading);
        if (!windows.length) throw new ProblemException('STATE_CONFLICT');
      }
    }));
  }

  private async remove({ id, since, events }: { id: string; since: Date; events: Event[] }) {
    const signal = AbortSignal.timeout(timeoutMs);
    const removed: string[] = [];
    let reason = '';
    for (const { eventId, state } of events) {
      try {
        const outcome = await this.meetings.remove(eventId, signal);
        // Google keeps deleted events. One it had confirmed cannot be unknown, unless this is another calendar.
        if (outcome === 'missing' && state === 'created') throw new ProblemException('RESOURCE_NOT_FOUND');
        removed.push(eventId);
      } catch (error) {
        reason = reasonOf(error);
      }
    }
    const now = this.clock();
    const limit = +since + giveUpMs;
    const giveUp = Boolean(reason) && +now >= limit;
    if (giveUp) Logger.error(`exchange=${id} calendar events must be removed by hand reason=${reason}`, ExchangeWorker.name);
    else if (reason) Logger.warn(`exchange=${id} calendar events were not removed reason=${reason}`, ExchangeWorker.name);
    await this.jobs.transaction(async db => {
      await db.$executeRaw`UPDATE grupo2.sessions SET event_state='removed' WHERE exchange_id=${id}
        AND event_id IN (SELECT jsonb_array_elements_text(${JSON.stringify(removed)}::jsonb))`;
      if (giveUp) {
        await db.$executeRaw`UPDATE grupo2.sessions SET event_state='remove_failed'
          WHERE exchange_id=${id} AND state='cancelled' AND event_state<>'removed'`;
      }
      // Each pause is as long as the time since the first attempt, so a long outage gets few attempts.
      const next = !reason || giveUp ? null : new Date(Math.min(limit, +now + Math.max(retryMs, +now - +since)));
      await db.$executeRaw`UPDATE grupo2.exchanges SET next_attempt_at=${next} WHERE id=${id} AND state='cancelled'`;
    });
  }
}
