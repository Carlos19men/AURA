import { setTimeout as sleep } from 'node:timers/promises';
import { Inject, Injectable, Logger, type OnApplicationBootstrap, type OnModuleDestroy } from '@nestjs/common';
import { Jobs } from '../../operations/jobs.js';
import { CLOCK, type Clock } from '../../shared/clock.js';
import { APP_CONFIG, type AppConfig } from '../../shared/config.js';
import { dissolve, lockExchange, membersOf } from '../exchanges/transitions.js';

/** Work that no request starts: answers that never came. */
@Injectable()
export class ExchangeWorker implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly stop = new AbortController();
  private running?: Promise<void>;

  constructor(
    @Inject(Jobs) private readonly jobs: Jobs,
    @Inject(CLOCK) private readonly clock: Clock,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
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

  /** Handles at most one overdue proposal. False when there was nothing to do. */
  tick() {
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
}
