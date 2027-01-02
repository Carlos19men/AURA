import { setTimeout as sleep } from 'node:timers/promises';
import { Inject, Injectable, Logger, type OnModuleDestroy } from '@nestjs/common';
import { Jobs } from '../../operations/jobs.js';
import { APP_CONFIG, type AppConfig } from '../../shared/config.js';
import { failureType } from '../../shared/problem.js';
import { LookupCache } from '../providers/cache.js';
import { Retention } from '../retention/retention.js';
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
    @Inject(Retention) private readonly retention: Retention,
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

  private report(error: unknown) {
    this.logger.error(`type=${failureType(error)}`);
  }

  private async loop() {
    const { signal } = this.stop;
    let nextPurge = 0;
    while (!signal.aborted) {
      let wait = IDLE_MS;
      try {
        if (Date.now() >= nextPurge) {
          nextPurge = Date.now() + PURGE_MS;
          // A purge that fails waits for the next hour. It must not stop the audits or the other purge.
          await this.jobs.purge().catch((error: unknown) => { this.report(error); });
          // Without lookups its table may not exist yet.
          if (this.config.lookups) await this.cache.purge().catch((error: unknown) => { this.report(error); });
          await this.retention.purge().catch((error: unknown) => { this.report(error); });
        }
        if (await this.tick()) wait = 0;
      } catch (error) {
        this.report(error);
        wait = FAILURE_MS;
      }
      await sleep(wait, undefined, { signal }).catch(() => undefined);
    }
  }
}
