import { Module } from '@nestjs/common';
import { ThrottlerModule } from '@nestjs/throttler';
import { AgentModule } from '../agent/agent.module.js';
import { DocumentsModule } from '../documents/documents.module.js';
import { G1CatalogModule } from '../g1-catalog/g1-catalog.module.js';
import { ConversationsUseCase } from './application/conversations.use-case.js';
import {
  CONVERSATIONS_REPOSITORY,
  MESSAGE_RATE_LIMIT_MAX,
  MESSAGE_RATE_LIMIT_NAME,
  MESSAGE_RATE_LIMIT_TTL_MS,
} from './conversations.constants.js';
import { PrismaConversationsRepository } from './infrastructure/persistence/prisma-conversations.repository.js';
import { ConversationsController } from './presentation/conversations.controller.js';
import { UserMessageThrottlerGuard } from './presentation/user-message-throttler.guard.js';

/** Conversations module exposing private conversation endpoints and persistence providers. */
@Module({
  imports: [
    AgentModule,
    DocumentsModule,
    G1CatalogModule,
    ThrottlerModule.forRoot([
      {
        name: MESSAGE_RATE_LIMIT_NAME,
        ttl: MESSAGE_RATE_LIMIT_TTL_MS,
        limit: MESSAGE_RATE_LIMIT_MAX,
      },
    ]),
  ],
  controllers: [ConversationsController],
  providers: [
    ConversationsUseCase,
    UserMessageThrottlerGuard,
    PrismaConversationsRepository,
    {
      provide: CONVERSATIONS_REPOSITORY,
      useExisting: PrismaConversationsRepository,
    },
  ],
  exports: [ConversationsUseCase, CONVERSATIONS_REPOSITORY, PrismaConversationsRepository],
})
export class ConversationsModule {}
