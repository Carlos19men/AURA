import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module.js';
import { ACTOR_CONTEXT_PORT } from './application/ports/actor-context.port.js';
import { CONFIRMATION_VERIFIER_PORT } from './application/ports/confirmation-verifier.port.js';
import { DOCUMENT_STORAGE_PORT } from './application/ports/document-storage.port.js';
import { RESOURCE_CATALOG_REPOSITORY_PORT } from './application/ports/resource-catalog-repository.port.js';
import { SCHEDULE_IMPORT_REPOSITORY_PORT } from './application/ports/schedule-import-repository.port.js';
import { ResourceCatalogService } from './application/resource-catalog.service.js';
import { SyncacademiaService } from './application/syncacademia.service.js';
import { LocalActorContextAdapter } from './infrastructure/adapters/local-actor-context.adapter.js';
import { LocalConfirmationVerifierAdapter } from './infrastructure/adapters/local-confirmation-verifier.adapter.js';
import { LocalDocumentStorageAdapter } from './infrastructure/adapters/local-document-storage.adapter.js';
import { PrismaResourceCatalogRepository } from './infrastructure/persistence/prisma-resource-catalog.repository.js';
import { PrismaScheduleImportRepository } from './infrastructure/persistence/prisma-schedule-import.repository.js';
import { ActorContextGuard } from './presentation/guards/actor-context.guard.js';
import { ResourceCatalogController } from './presentation/resource-catalog.controller.js';
import { SyncacademiaController } from './presentation/syncacademia.controller.js';

/** NestJS module wiring SyncAcademia presentation, application, and infrastructure layers. */
@Module({
  imports: [PrismaModule],
  controllers: [SyncacademiaController, ResourceCatalogController],
  providers: [
    SyncacademiaService,
    ResourceCatalogService,
    ActorContextGuard,
    LocalDocumentStorageAdapter,
    LocalActorContextAdapter,
    LocalConfirmationVerifierAdapter,
    PrismaScheduleImportRepository,
    PrismaResourceCatalogRepository,
    {
      provide: DOCUMENT_STORAGE_PORT,
      useExisting: LocalDocumentStorageAdapter,
    },
    {
      provide: ACTOR_CONTEXT_PORT,
      useExisting: LocalActorContextAdapter,
    },
    {
      provide: CONFIRMATION_VERIFIER_PORT,
      useExisting: LocalConfirmationVerifierAdapter,
    },
    {
      provide: SCHEDULE_IMPORT_REPOSITORY_PORT,
      useExisting: PrismaScheduleImportRepository,
    },
    {
      provide: RESOURCE_CATALOG_REPOSITORY_PORT,
      useExisting: PrismaResourceCatalogRepository,
    },
  ],
  exports: [
    SyncacademiaService,
    ResourceCatalogService,
    DOCUMENT_STORAGE_PORT,
    ACTOR_CONTEXT_PORT,
    CONFIRMATION_VERIFIER_PORT,
    SCHEDULE_IMPORT_REPOSITORY_PORT,
    RESOURCE_CATALOG_REPOSITORY_PORT,
  ],
})
export class SyncacademiaModule {}
