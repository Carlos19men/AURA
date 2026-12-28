import { Module } from '@nestjs/common';
import { ConversationsUseCase } from './application/conversations.use-case.js';
import { CONVERSATIONS_REPOSITORY } from './conversations.constants.js';
import { PrismaConversationsRepository } from './infrastructure/persistence/prisma-conversations.repository.js';
import { ConversationsController } from './presentation/conversations.controller.js';

/** Conversations module exposing private conversation endpoints and persistence providers. */
@Module({
  controllers: [ConversationsController],
  providers: [
    ConversationsUseCase,
    PrismaConversationsRepository,
    {
      provide: CONVERSATIONS_REPOSITORY,
      useExisting: PrismaConversationsRepository,
    },
  ],
  exports: [ConversationsUseCase, CONVERSATIONS_REPOSITORY, PrismaConversationsRepository],
})
export class ConversationsModule {}
