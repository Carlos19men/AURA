import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../prisma/prisma.service.js';
import { ConversationsRepositoryPort } from '../../application/conversations.repository.port.js';
import { INITIAL_MESSAGE_SEQUENCE } from '../../conversations.constants.js';
import {
  AddMessageInput,
  ChatUser,
  ConversationMessage,
  ConversationSummary,
  ConversationWithMessages,
  CreateConversationInput,
  GetOrCreateUserInput,
} from '../../domain/conversations.types.js';

/** Prisma implementation of the conversations repository port. */
@Injectable()
export class PrismaConversationsRepository implements ConversationsRepositoryPort {
  constructor(private readonly prisma: PrismaService) {}

  async getOrCreateUserByGoogleSub(input: GetOrCreateUserInput): Promise<ChatUser> {
    return this.prisma.user.upsert({
      where: { googleSub: input.googleSub },
      create: {
        googleSub: input.googleSub,
        email: input.email,
        displayName: input.displayName ?? null,
      },
      update: {
        email: input.email,
        ...(input.displayName !== undefined ? { displayName: input.displayName } : {}),
      },
    });
  }

  async createConversation(input: CreateConversationInput): Promise<ConversationSummary> {
    return this.prisma.conversation.create({
      data: {
        ownerId: input.ownerId,
        title: input.title ?? null,
      },
    });
  }

  async listConversationsByOwner(ownerId: string): Promise<ConversationSummary[]> {
    return this.prisma.conversation.findMany({
      where: { ownerId },
      orderBy: { updatedAt: 'desc' },
    });
  }

  async addMessage(input: AddMessageInput): Promise<ConversationMessage | null> {
    return this.prisma.$transaction(async (transaction) => {
      // Lock the conversation row first so concurrent appends serialize on sequence allocation.
      const updated = await transaction.conversation.updateMany({
        where: {
          id: input.conversationId,
          ownerId: input.ownerId,
        },
        data: { updatedAt: new Date() },
      });

      if (updated.count === 0) {
        return null;
      }

      const lastMessage = await transaction.message.aggregate({
        where: { conversationId: input.conversationId },
        _max: { sequence: true },
      });

      const nextSequence = (lastMessage._max.sequence ?? 0) + INITIAL_MESSAGE_SEQUENCE;
      return transaction.message.create({
        data: {
          conversationId: input.conversationId,
          role: input.role,
          content: input.content,
          sequence: nextSequence,
        },
      });
    });
  }

  async getConversationWithMessages(
    conversationId: string,
    ownerId: string,
  ): Promise<ConversationWithMessages | null> {
    return this.prisma.conversation.findFirst({
      where: {
        id: conversationId,
        ownerId,
      },
      include: {
        messages: {
          orderBy: { sequence: 'asc' },
        },
      },
    });
  }
}
