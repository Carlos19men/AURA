import { setTimeout as sleep } from 'node:timers/promises';
import { Inject, Injectable, Logger, type OnModuleDestroy } from '@nestjs/common';
import { Jobs } from '../../operations/jobs.js';
import { APP_CONFIG, type AppConfig } from '../../shared/config.js';
import { ProblemException } from '../../shared/problem.js';
import { LookupCache } from '../providers/cache.js';
import { AuditIntake } from './intake.js';

const IDLE_MS = 1000;
const FAILURE_MS = 5000;
const PURGE_MS = 60 * 60 * 1000;

/** Processes pending audits in the background, one at a time per process. */
@Injectable()
export class IntakeWorker implements OnModuleDestroy {
  private readonly logger = new Logger(IntakeWorker.name);
  private readonly stop = new AbortController();
  private running: Promise<void> | undefined;

  constructor(
    @Inject(AuditIntake) private readonly intake: AuditIntake,
    @Inject(Jobs) private readonly jobs: Jobs,
    @Inject(LookupCache) private readonly cache: LookupCache,
    @Inject(APP_CONFIG) private readonly config: AppConfig,
  ) {}

  start() {
    if (this.config.databaseUrl) this.running ??= this.loop();
  }

  tick() {
    return this.intake.processNext();
  }

  async onModuleDestroy() {
    this.stop.abort();
    await this.running;
  }

  private async loop() {
    const { signal } = this.stop;
    let nextPurge = 0;
    while (!signal.aborted) {
      let wait = IDLE_MS;
      try {
        if (Date.now() >= nextPurge) {
          await this.jobs.purge();
          // Without lookups its table may not exist yet.
          if (this.config.lookups) await this.cache.purge();
          nextPurge = Date.now() + PURGE_MS;
        }
        if (await this.tick()) wait = 0;
      } catch (error) {
        // The message can carry user data.
        const type = error instanceof ProblemException ? error.code : error instanceof Error ? error.name : typeof error;
        this.logger.error(`type=${type}`);
        wait = FAILURE_MS;
      }
      await sleep(wait, undefined, { signal }).catch(() => undefined);
    }
  }
}
