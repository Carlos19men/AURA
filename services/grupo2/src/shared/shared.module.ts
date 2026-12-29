import { type DynamicModule, Global, Module } from '@nestjs/common';
import { APP_FILTER, APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { PostgresStore } from '../operations/database.js';
import { Jobs } from '../operations/jobs.js';
import { OperationsController } from '../operations/operations.controller.js';
import { CLOCK, type Clock } from './clock.js';
import { APP_CONFIG, type AppConfig } from './config.js';
import { CONFIRMATIONS, LocalConfirmations, rejectAllConfirmations } from './confirmations.js';
import { ContractValidator } from './contract-validator.js';
import { EnvelopeInterceptor } from './envelope.js';
import { HealthController } from './health.controller.js';
import { PolicyGuard } from './policy.guard.js';
import { ProblemFilter } from './problem.js';
import { RateLimiter } from './rate-limiter.js';
import { WriteExecutor } from './write-executor.js';
import { MemoryWriteStore, unavailableWriteStore, WRITE_STORE } from './write-store.js';

// Fits the 200 000 characters allowed for pasted references even if JSON escapes each one in 12 bytes.
const MAX_BODY = '2500kb';

/** Turns off the default parsers, which would also accept forms. Use it with configureHttp. */
export const HTTP_OPTIONS = { bodyParser: false } as const;

export function configureHttp(app: NestExpressApplication) {
  app.disable('x-powered-by');
  app.useBodyParser('json', { limit: MAX_BODY });
}

@Global()
@Module({ controllers: [HealthController] })
export class SharedModule {
  static register(config: AppConfig): DynamicModule {
    const local = config.mode === 'local';
    return {
      module: SharedModule,
      controllers: [OperationsController],
      providers: [
        { provide: APP_CONFIG, useValue: config },
        { provide: CLOCK, useValue: () => new Date() },
        { provide: CONFIRMATIONS, useValue: local ? new LocalConfirmations() : rejectAllConfirmations },
        {
          provide: WRITE_STORE,
          useFactory: () => config.databaseUrl ? new PostgresStore(config.databaseUrl)
            : local ? new MemoryWriteStore() : unavailableWriteStore,
        },
        {
          provide: Jobs,
          inject: [WRITE_STORE, WriteExecutor, CLOCK],
          useFactory: (store: unknown, writes: WriteExecutor, clock: Clock) =>
            new Jobs(store instanceof PostgresStore ? store : null, writes, clock),
        },
        ContractValidator,
        RateLimiter,
        WriteExecutor,
        { provide: APP_GUARD, useClass: PolicyGuard },
        { provide: APP_INTERCEPTOR, useClass: EnvelopeInterceptor },
        { provide: APP_FILTER, useClass: ProblemFilter },
      ],
      exports: [APP_CONFIG, CLOCK, WriteExecutor, Jobs],
    };
  }
}
