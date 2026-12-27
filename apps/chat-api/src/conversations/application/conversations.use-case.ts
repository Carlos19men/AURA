import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import {
  ChatMessageRole,
  CONVERSATION_ERROR_MESSAGES,
  CONVERSATIONS_REPOSITORY,
  ConversationErrorBody,
  ConversationErrorCode,
} from '../conversations.constants.js';
import type {
  ConversationMessage,
  ConversationSummary,
  ConversationWithMessages,
} from '../domain/conversations.types.js';
import type { ConversationsRepositoryPort } from './conversations.repository.port.js';

/** Input accepted by the use case when creating a conversation for an authenticated owner. */
export interface CreateOwnedConversationInput {
  ownerId: string;
  title?: string | null;
}

/** Input accepted by the use case when appending a user message to an owned conversation. */
export interface SendUserMessageInput {
  conversationId: string;
  ownerId: string;
  content: string;
}

function buildConversationError(code: ConversationErrorCode): ConversationErrorBody {
  return {
    code,
    message: CONVERSATION_ERROR_MESSAGES[code],
  };
}

function normalizeTitle(title?: string | null): string | null {
  if (title === undefined || title === null) {
    return null;
  }

  const trimmed = title.trim();
  return trimmed.length > 0 ? trimmed : null;
}

/** Application use case enforcing owner-scoped access to private conversations and messages. */
@Injectable()
export class ConversationsUseCase {
  constructor(
    @Inject(CONVERSATIONS_REPOSITORY)
    private readonly conversationsRepository: ConversationsRepositoryPort,
  ) {}

  /** Creates a new private conversation owned by the authenticated user. */
  async createConversation(input: CreateOwnedConversationInput): Promise<ConversationSummary> {
    return this.conversationsRepository.createConversation({
      ownerId: input.ownerId,
      title: normalizeTitle(input.title),
    });
  }

  /** Lists all conversations owned by the authenticated user ordered by recent activity. */
  async listConversations(ownerId: string): Promise<ConversationSummary[]> {
    return this.conversationsRepository.listConversationsByOwner(ownerId);
  }

  /** Retrieves a single conversation with ordered messages when owned by the authenticated user. */
  async getConversation(
    conversationId: string,
    ownerId: string,
  ): Promise<ConversationWithMessages> {
    const conversation = await this.conversationsRepository.getConversationWithMessages(
      conversationId,
      ownerId,
    );

    if (!conversation) {
      throw new NotFoundException(
        buildConversationError(ConversationErrorCode.CONVERSATION_NOT_FOUND),
      );
    }

    return conversation;
  }

  /** Persists a new user message in sequence order for an owned conversation. */
  async sendMessage(input: SendUserMessageInput): Promise<ConversationMessage> {
    const message = await this.conversationsRepository.addMessage({
      conversationId: input.conversationId,
      ownerId: input.ownerId,
      role: ChatMessageRole.USER,
      content: input.content.trim(),
    });

    if (!message) {
      throw new NotFoundException(
        buildConversationError(ConversationErrorCode.CONVERSATION_NOT_FOUND),
      );
    }

    return message;
  }
}
