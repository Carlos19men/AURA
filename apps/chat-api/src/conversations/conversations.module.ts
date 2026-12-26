import { Module } from '@nestjs/common';
import { CONVERSATIONS_REPOSITORY } from './conversations.constants.js';
import { PrismaConversationsRepository } from './infrastructure/persistence/prisma-conversations.repository.js';

/** Conversations module exposing the persistence repository provider. */
@Module({
  providers: [
    PrismaConversationsRepository,
    {
      provide: CONVERSATIONS_REPOSITORY,
      useExisting: PrismaConversationsRepository,
    },
  ],
  exports: [CONVERSATIONS_REPOSITORY, PrismaConversationsRepository],
})
export class ConversationsModule {}
