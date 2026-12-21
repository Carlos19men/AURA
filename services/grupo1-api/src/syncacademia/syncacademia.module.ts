import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module.js';
import { LocalActorContextAdapter } from './adapters/local-actor-context.adapter.js';
import { LocalDocumentStorageAdapter } from './adapters/local-document-storage.adapter.js';
import { ActorContextGuard } from './guards/actor-context.guard.js';
import { ACTOR_CONTEXT_PORT } from './ports/actor-context.port.js';
import { DOCUMENT_STORAGE_PORT } from './ports/document-storage.port.js';
import { SyncacademiaController } from './syncacademia.controller.js';
import { SyncacademiaService } from './syncacademia.service.js';

@Module({
  imports: [PrismaModule],
  controllers: [SyncacademiaController],
  providers: [
    SyncacademiaService,
    ActorContextGuard,
    LocalDocumentStorageAdapter,
    LocalActorContextAdapter,
    {
      provide: DOCUMENT_STORAGE_PORT,
      useExisting: LocalDocumentStorageAdapter,
    },
    {
      provide: ACTOR_CONTEXT_PORT,
      useExisting: LocalActorContextAdapter,
    },
  ],
  exports: [SyncacademiaService, DOCUMENT_STORAGE_PORT, ACTOR_CONTEXT_PORT],
})
export class SyncacademiaModule {}
