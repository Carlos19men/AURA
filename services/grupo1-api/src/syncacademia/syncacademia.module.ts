import { Module } from '@nestjs/common';
import { PlatformDelegatedTokenVerifierService } from '../common/auth/platform-delegated-token-verifier.service.js';
import { PrismaModule } from '../prisma/prisma.module.js';
import { ACTOR_CONTEXT_PORT } from './application/ports/actor-context.port.js';
import { DOCUMENT_STORAGE_PORT } from './application/ports/document-storage.port.js';
import { SCHEDULE_IMPORT_REPOSITORY_PORT } from './application/ports/schedule-import-repository.port.js';
import { SyncacademiaService } from './application/syncacademia.service.js';
import { LocalActorContextAdapter } from './infrastructure/adapters/local-actor-context.adapter.js';
import { LocalDocumentStorageAdapter } from './infrastructure/adapters/local-document-storage.adapter.js';
import { PlatformActorContextAdapter } from './infrastructure/adapters/platform-actor-context.adapter.js';
import { PrismaScheduleImportRepository } from './infrastructure/persistence/prisma-schedule-import.repository.js';
import { ActorContextGuard } from './presentation/guards/actor-context.guard.js';
import { SyncacademiaController } from './presentation/syncacademia.controller.js';

/** NestJS module wiring SyncAcademia presentation, application, and infrastructure layers. */
@Module({
  imports: [PrismaModule],
  controllers: [SyncacademiaController],
  providers: [
    SyncacademiaService,
    ActorContextGuard,
    PlatformDelegatedTokenVerifierService,
    LocalDocumentStorageAdapter,
    LocalActorContextAdapter,
    PlatformActorContextAdapter,
    PrismaScheduleImportRepository,
    {
      provide: DOCUMENT_STORAGE_PORT,
      useExisting: LocalDocumentStorageAdapter,
    },
    {
      provide: ACTOR_CONTEXT_PORT,
      useExisting: PlatformActorContextAdapter,
    },
    {
      provide: SCHEDULE_IMPORT_REPOSITORY_PORT,
      useExisting: PrismaScheduleImportRepository,
    },
  ],
  exports: [
    SyncacademiaService,
    DOCUMENT_STORAGE_PORT,
    ACTOR_CONTEXT_PORT,
    SCHEDULE_IMPORT_REPOSITORY_PORT,
  ],
})
export class SyncacademiaModule {}
