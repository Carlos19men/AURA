import { Inject, Logger, Module, type OnApplicationBootstrap, type OnModuleDestroy } from '@nestjs/common';
import { APP_FILTER } from '@nestjs/core';
import { Access, Platform } from './access.js';
import { Database } from './database.js';
import { ProblemFilter } from './http.js';

@Module({
  providers: [Access, Platform, Database, { provide: APP_FILTER, useClass: ProblemFilter }],
  exports: [Access, Database],
})
export class SharedModule implements OnApplicationBootstrap, OnModuleDestroy {
  private timer?: NodeJS.Timeout;
  private unsubscribe?: () => void;
  constructor(
    @Inject(Access) private readonly access: Access,
    @Inject(Platform) private readonly platform: Platform,
    @Inject(Database) private readonly db: Database,
  ) {}

  async onApplicationBootstrap() {
    if (!this.platform.onRevocation) return;
    this.unsubscribe = this.platform.onRevocation(async (ownerId) => {
      try {
        await this.access.revoke(ownerId);
      } finally {
        await this.db.purgeOwner(ownerId);
      }
    });
    await this.db.purgeExpired();
    this.timer = setInterval(() => {
      this.db
        .purgeExpired()
        .catch(() => Logger.warn('Retention cleanup failed. Retrying on the next sweep.'));
    }, 60_000);
    this.timer.unref();
  }
  onModuleDestroy() {
    clearInterval(this.timer);
    this.unsubscribe?.();
  }
}
