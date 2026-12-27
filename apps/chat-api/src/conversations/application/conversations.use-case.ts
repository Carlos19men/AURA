import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import { AgentExecutionService } from '../../agent/application/agent-execution.service.js';
import type { AgentRunRecord } from '../../agent/domain/agent.types.js';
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

/** Result of sending a user message and completing an assistant turn. */
export interface SendUserMessageResult {
  userMessage: ConversationMessage;
  assistantMessage: ConversationMessage;
  agentRun: AgentRunRecord;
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
    private readonly agentExecutionService: AgentExecutionService,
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

  /** Lists persisted agent execution runs for an owned conversation without re-executing the LLM. */
  async listConversationRuns(conversationId: string, ownerId: string): Promise<AgentRunRecord[]> {
    const conversation = await this.conversationsRepository.getConversationWithMessages(
      conversationId,
      ownerId,
    );

    if (!conversation) {
      throw new NotFoundException(
        buildConversationError(ConversationErrorCode.CONVERSATION_NOT_FOUND),
      );
    }

    return this.agentExecutionService.listRunsForConversation(conversationId, ownerId);
  }

  /**
   * Persists a new user message in sequence order for an owned conversation,
   * executes a bounded LLM turn via the configured provider, persists the assistant
   * reply, and records the AgentRun execution state.
   */
  async sendMessage(input: SendUserMessageInput): Promise<SendUserMessageResult> {
    const userMessage = await this.conversationsRepository.addMessage({
      conversationId: input.conversationId,
      ownerId: input.ownerId,
      role: ChatMessageRole.USER,
      content: input.content.trim(),
    });

    if (!userMessage) {
      throw new NotFoundException(
        buildConversationError(ConversationErrorCode.CONVERSATION_NOT_FOUND),
      );
    }

    const conversation = await this.conversationsRepository.getConversationWithMessages(
      input.conversationId,
      input.ownerId,
    );

    const history = conversation ? conversation.messages : [userMessage];

    const execution = await this.agentExecutionService.executeTurn({
      conversationId: input.conversationId,
      history,
      persistAssistantMessage: async (assistantContent: string): Promise<ConversationMessage> => {
        const persistedAssistant = await this.conversationsRepository.addMessage({
          conversationId: input.conversationId,
          ownerId: input.ownerId,
          role: ChatMessageRole.ASSISTANT,
          content: assistantContent,
        });

        if (!persistedAssistant) {
          throw new NotFoundException(
            buildConversationError(ConversationErrorCode.CONVERSATION_NOT_FOUND),
          );
        }

        return persistedAssistant;
      },
    });

    return {
      userMessage,
      assistantMessage: execution.assistantMessage,
      agentRun: execution.run,
    };
  }
}
