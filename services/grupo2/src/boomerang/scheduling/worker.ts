import { setTimeout as sleep } from 'node:timers/promises';
import { Inject, Injectable, Logger, type OnApplicationBootstrap, type OnModuleDestroy } from '@nestjs/common';
import { Jobs } from '../../operations/jobs.js';
import { CLOCK, type Clock } from '../../shared/clock.js';
import { APP_CONFIG, type AppConfig } from '../../shared/config.js';
import { advance, dissolve, lockExchange, membersOf } from '../exchanges/transitions.js';
import { marginMs } from '../rounds/repository.js';
import { type Meeting, MEETINGS, type Meetings } from './meetings.js';

const retryMs = 60_000;
// Shorter than the retry. Nobody else touches these events until this attempt has ended.
const timeoutMs = 20_000;
const giveUpMs = 24 * 3600_000;

/** Work that no request starts: answers that never came and calendar events to create or remove. */
@Injectable()
export class ExchangeWorker implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly stop = new AbortController();
  private running?: Promise<void>;

  constructor(
    @Inject(Jobs) private readonly jobs: Jobs,
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
    @Inject(MEETINGS) private readonly meetings: Meetings,
  ) {}

  onApplicationBootstrap() {
    if (this.config.databaseUrl) this.running = this.loop();
  }

  async onModuleDestroy() {
    this.stop.abort();
    await this.running;
  }

  private async loop() {
    const { signal } = this.stop;
    while (!signal.aborted) {
      try {
        if (await this.tick()) continue;
      } catch {
        Logger.error('Exchange worker could not access the database', ExchangeWorker.name);
      }
      await sleep(1000, undefined, { signal }).catch(() => undefined);
    }
  }

  /** Handles at most one overdue proposal and one calendar task. False when there was nothing to do. */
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
      const [row] = await db.$queryRaw<{ id: string; state: string }[]>`
        UPDATE grupo2.exchanges SET next_attempt_at=${new Date(+now + retryMs)} WHERE id=(
          SELECT id FROM grupo2.exchanges WHERE next_attempt_at<=${now} ORDER BY next_attempt_at,id LIMIT 1 FOR UPDATE SKIP LOCKED)
        RETURNING id, state`;
      const meetings = row ? await db.$queryRaw<Meeting[]>`SELECT id AS "sessionId", start_at AS "startAt", end_at AS "endAt",
        modality, campus_id AS "campusId" FROM grupo2.sessions WHERE exchange_id=${row.id}
          AND state=${row.state === 'cancelled' ? 'cancelled' : 'proposed'} ORDER BY start_at,id` : [];
      return row && { ...row, meetings };
    });
    if (!task) return false;
    await (task.state === 'cancelled' ? this.remove(task.id, task.meetings.map(m => m.sessionId)) : this.create(task.id, task.meetings));
    return true;
  }

  private async create(id: string, meetings: Meeting[]) {
    const first = Math.min(...meetings.map(m => +m.startAt));
    let links: Map<string, string> | null = null;
    if (+this.clock() < first) {
      try {
        links = await this.meetings.create(meetings, AbortSignal.timeout(timeoutMs));
      } catch {
        // The provider's message can carry personal data.
      }
      if (meetings.some(m => m.modality === 'online' && !links?.get(m.sessionId))) links = null;
    }
    if (!links) Logger.warn(`exchange=${id} calendar events were not created`, ExchangeWorker.name);
    await this.jobs.transaction(async db => {
      const exchange = await lockExchange(db, id);
      // Someone cancelled meanwhile. That change already asked for the events to be removed.
      if (exchange?.state !== 'confirmed') return;
      const cause = { now: this.clock(), correlationId: null };
      if (links) {
        for (const { sessionId, modality } of meetings) {
          await db.$executeRaw`UPDATE grupo2.sessions SET state='scheduled',
            meeting_url=${modality === 'online' ? links.get(sessionId) : null} WHERE id=${sessionId}`;
        }
        await advance(db, exchange, { state: 'scheduled' }, cause);
        await db.$executeRaw`UPDATE grupo2.exchanges SET next_attempt_at=NULL WHERE id=${id}`;
      } else if (+cause.now >= Math.min(+(exchange.confirmed_at ?? cause.now) + giveUpMs, first - marginMs)) {
        // Nobody is at fault, so everyone returns with priority.
        await dissolve(db, exchange, 'scheduling_failed', (await membersOf(db, id)).map(m => m.id), cause);
      }
    });
  }

  private async remove(id: string, sessionIds: string[]) {
    try {
      await this.meetings.remove(sessionIds, AbortSignal.timeout(timeoutMs));
    } catch {
      Logger.warn(`exchange=${id} calendar events were not removed`, ExchangeWorker.name);
      return;
    }
    await this.jobs.transaction(db => db.$executeRaw`UPDATE grupo2.exchanges SET next_attempt_at=NULL
      WHERE id=${id} AND state='cancelled'`);
  }
}
