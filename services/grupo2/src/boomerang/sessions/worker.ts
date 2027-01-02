import { setTimeout as sleep } from 'node:timers/promises';
import { Inject, Injectable, Logger, type OnApplicationBootstrap, type OnModuleDestroy } from '@nestjs/common';
import { APP_CONFIG, type AppConfig } from '../../shared/config.js';
import { Sessions } from './sessions.js';

/** Closing a finished session must not wait for an unrelated Calendar request. */
@Injectable()
export class SessionWorker implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly stop = new AbortController();
  private running?: Promise<void>;

  constructor(
    @Inject(Sessions) private readonly sessions: Sessions,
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
        if (await this.sessions.tick()) continue;
      } catch {
        Logger.error('Session closure or settlement failed', SessionWorker.name);
      }
      await sleep(1000, undefined, { signal }).catch(() => undefined);
    }
  }
}
