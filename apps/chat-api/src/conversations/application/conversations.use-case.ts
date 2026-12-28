import { randomUUID } from 'node:crypto';
import { HttpException, HttpStatus, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { AgentExecutionService } from '../../agent/application/agent-execution.service.js';
import type { AgentRunRecord } from '../../agent/domain/agent.types.js';
import type { AuthenticatedUser } from '../../auth/domain/session.types.js';
import { DocumentsUseCase } from '../../documents/application/documents.use-case.js';
import { G1CatalogExecutorService } from '../../g1-catalog/application/g1-catalog-executor.service.js';
import { G1CatalogError } from '../../g1-catalog/domain/g1-operation.types.js';
import {
  G1_CATALOG_ERROR_MESSAGES,
  G1CallerContext,
  G1CatalogErrorCode,
  G1OperationId,
} from '../../g1-catalog/g1-catalog.constants.js';
import {
  ChatMessageRole,
  CONVERSATION_ERROR_MESSAGES,
  CONVERSATIONS_REPOSITORY,
  ConversationErrorBody,
  ConversationErrorCode,
  IMPORT_SERVICE_SYNCNOTES,
} from '../conversations.constants.js';
import type {
  ConversationMessage,
  ConversationSummary,
  ConversationWithMessages,
  PublicImportReference,
} from '../domain/conversations.types.js';
import {
  normalizeConversationMessage,
  sanitizeNotesConsultationOutput,
} from '../domain/notes-consultation.sanitizer.js';
import {
  extractImportAcceptedOutput,
  extractOperationStatusOutput,
  resolveSyncnotesImportPurpose,
  toPublicImportReference,
} from '../domain/notes-import.mapper.js';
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

/** Input accepted by the use case when consulting private SyncNotes notes inside a conversation. */
export interface ConsultNotesUseCaseInput {
  conversationId: string;
  user: AuthenticatedUser;
  question: string;
  subjectId?: string;
  periodId?: string;
  materialId?: string;
  maxCitations?: number;
}

/** Result of consulting private SyncNotes notes and persisting the question and cited answer. */
export interface ConsultNotesResult {
  userMessage: ConversationMessage;
  assistantMessage: ConversationMessage;
}

/** Input accepted by the use case when registering a private SyncNotes material import. */
export interface CreateNotesImportUseCaseInput {
  conversationId: string;
  user: AuthenticatedUser;
  documentId: string;
  subjectId: string;
  periodId: string;
  purpose?: string;
}

/** Input accepted by the use case when polling the status of a persisted SyncNotes import. */
export interface RefreshNotesImportStatusUseCaseInput {
  conversationId: string;
  importId: string;
  user: AuthenticatedUser;
}

function buildConversationError(code: ConversationErrorCode): ConversationErrorBody {
  return {
    code,
    message: CONVERSATION_ERROR_MESSAGES[code],
  };
}

function mapG1CatalogErrorToHttpException(error: G1CatalogError): HttpException {
  return new HttpException(
    {
      code: error.code,
      message: error.message,
      ...(error.details ? { details: error.details } : {}),
    },
    error.httpStatus,
  );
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
    private readonly g1CatalogExecutor: G1CatalogExecutorService,
    private readonly documentsUseCase: DocumentsUseCase,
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

    return {
      ...conversation,
      messages: conversation.messages.map(normalizeConversationMessage),
    };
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
      userMessage: normalizeConversationMessage(userMessage),
      assistantMessage: normalizeConversationMessage(execution.assistantMessage),
      agentRun: execution.run,
    };
  }
}
