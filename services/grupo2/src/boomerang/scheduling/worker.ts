import { setTimeout as sleep } from 'node:timers/promises';
import { Inject, Injectable, Logger, type OnApplicationBootstrap, type OnModuleDestroy } from '@nestjs/common';
import { Jobs } from '../../operations/jobs.js';
import { CLOCK, type Clock } from '../../shared/clock.js';
import { APP_CONFIG, type AppConfig } from '../../shared/config.js';
import { FREE_BUSY, type ReadFreeBusy } from '../availability/adapters.js';
import { calculateAvailability } from '../availability/windows.js';
import { advance, dissolve, lockExchange, membersOf } from '../exchanges/transitions.js';
import { marginMs } from '../rounds/repository.js';
import { type Meeting, type MeetingEvent, MEETINGS, type Meetings } from './meetings.js';

const retryMs = 60_000;
// Shorter than the retry. Nobody else touches these events until this attempt has ended.
const timeoutMs = 20_000;
const giveUpMs = 24 * 3600_000;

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
      const [row] = await db.$queryRaw<{ id: string; state: string; updated: Date; confirmedAt: Date | null; retry: boolean }[]>`
        WITH due AS MATERIALIZED (
          SELECT id, next_attempt_at FROM grupo2.exchanges WHERE next_attempt_at<=${now}
          ORDER BY next_attempt_at,id LIMIT 1 FOR UPDATE SKIP LOCKED)
        UPDATE grupo2.exchanges x SET next_attempt_at=${new Date(+now + retryMs)} FROM due
        WHERE x.id=due.id RETURNING x.id, x.state, x.updated, x.confirmed_at AS "confirmedAt", due.next_attempt_at>x.confirmed_at AS retry`;
      if (!row) return null;
      if (row.state === 'cancelled') {
        const events = await db.$queryRaw<{ eventId: string }[]>`SELECT event_id AS "eventId" FROM grupo2.sessions
          WHERE exchange_id=${row.id} AND state='cancelled' AND event_state<>'removed' ORDER BY id`;
        return { ...row, events: events.map(e => e.eventId), meetings: [] };
      }
      // Before any request, so that a process that stops halfway leaves the name of what it may have created.
      await db.$executeRaw`UPDATE grupo2.sessions SET event_id='g2'||encode(sha256(convert_to(id,'UTF8')),'hex'), event_state='requested'
        WHERE exchange_id=${row.id} AND state='proposed' AND event_id IS NULL`;
      const meetings = await db.$queryRaw<Meeting[]>`SELECT id AS "sessionId", event_id AS "eventId", start_at AS "startAt",
          end_at AS "endAt", modality, campus_id AS "campusId",
          ARRAY(SELECT p.owner FROM grupo2.profiles p WHERE p.participant_id IN (s.teacher_id,s.learner_id) ORDER BY p.owner) AS attendees
        FROM grupo2.sessions s WHERE exchange_id=${row.id} AND state='proposed' ORDER BY start_at,id`;
      return { ...row, events: [], meetings };
    });
    if (!task) return false;
    await (task.state === 'cancelled' ? this.remove(task) : this.create(task));
    return true;
  }

  private async create({ id, meetings, confirmedAt, retry }: { id: string; meetings: Meeting[]; confirmedAt: Date | null; retry: boolean }) {
    const first = Math.min(...meetings.map(m => +m.startAt));
    const limit = Math.min(+(confirmedAt ?? this.clock()) + giveUpMs, first - marginMs);
    const events = new Map<string, MeetingEvent>();
    // A late confirmation still gets one attempt, as long as no session has started.
    if (+this.clock() < (retry ? limit : first)) {
      try {
        await this.arrange(meetings, events, AbortSignal.timeout(timeoutMs));
      } catch {
        // The provider's message can carry personal data.
      }
    }
    const ready = meetings.every(m => events.has(m.sessionId) && (m.modality === 'in_person' || events.get(m.sessionId)?.link));
    if (!ready) Logger.warn(`exchange=${id} calendar events were not created`, ExchangeWorker.name);
    await this.jobs.transaction(async db => {
      const exchange = await lockExchange(db, id);
      await db.$executeRaw`UPDATE grupo2.sessions SET event_state='created' WHERE event_state='requested'
        AND id IN (SELECT jsonb_array_elements_text(${JSON.stringify([...events.keys()])}::jsonb))`;
      // Someone cancelled meanwhile. That change already asked for the events to be removed.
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
  private async arrange(meetings: Meeting[], events: Map<string, MeetingEvent>, signal: AbortSignal) {
    // The answer of an earlier attempt may have been lost, so look before creating.
    for (const meeting of meetings) {
      const event = await this.meetings.find(meeting, signal);
      if (event) events.set(meeting.sessionId, event);
    }
    // An existing event already fills its own hour in both calendars, so only the missing ones are checked.
    const missing = meetings.filter(m => !events.has(m.sessionId));
    await this.assertFree(missing, signal);
    for (const meeting of missing) {
      events.set(meeting.sessionId, await this.meetings.create(meeting, signal));
    }
  }

  /** Calendars may have changed since the round. The session never moves, so a clash waits for the next attempt. */
  private async assertFree(meetings: Meeting[], signal: AbortSignal) {
    const people = new Map<string, Meeting[]>();
    for (const meeting of meetings) {
      if (meeting.attendees.length !== 2) throw new Error('A member left');
      for (const owner of meeting.attendees) people.set(owner, [...people.get(owner) ?? [], meeting]);
    }
    await Promise.all([...people].map(async ([owner, own]) => {
      const [from, to] = [Math.min(...own.map(m => +m.startAt)), Math.max(...own.map(m => +m.endAt))];
      const reading = await this.freeBusy(owner, { from: new Date(from).toISOString(), to: new Date(to).toISOString() }, signal);
      for (const { startAt, endAt } of own) {
        const hour = [{ startAt: startAt.toISOString(), endAt: endAt.toISOString() }];
        const { windows } = calculateAvailability({ start: +startAt, end: +endAt }, +endAt - +startAt === 3600_000 ? 60 : 45, [hour], reading);
        if (!windows.length) throw new Error('Busy');
      }
    }));
  }

  private async remove({ id, updated, events: eventIds }: { id: string; updated: Date; events: string[] }) {
    const signal = AbortSignal.timeout(timeoutMs);
    const removed: string[] = [];
    for (const eventId of eventIds) {
      await this.meetings.remove(eventId, signal).then(() => removed.push(eventId), () => undefined);
    }
    const now = this.clock();
    const elapsed = +now - +updated;
    const done = removed.length === eventIds.length;
    const giveUp = !done && elapsed >= giveUpMs;
    if (giveUp) Logger.error(`exchange=${id} calendar events must be removed by hand`, ExchangeWorker.name);
    else if (!done) Logger.warn(`exchange=${id} calendar events were not removed`, ExchangeWorker.name);
    await this.jobs.transaction(async db => {
      await db.$executeRaw`UPDATE grupo2.sessions SET event_state='removed'
        WHERE event_id IN (SELECT jsonb_array_elements_text(${JSON.stringify(removed)}::jsonb))`;
      if (giveUp) {
        await db.$executeRaw`UPDATE grupo2.sessions SET event_state='remove_failed'
          WHERE exchange_id=${id} AND state='cancelled' AND event_state<>'removed'`;
      }
      // Each pause is as long as the time since the cancellation, so a long outage gets few attempts.
      const next = done || giveUp ? null : new Date(+now + Math.max(retryMs, elapsed));
      await db.$executeRaw`UPDATE grupo2.exchanges SET next_attempt_at=${next} WHERE id=${id} AND state='cancelled'`;
    });
  }
}
