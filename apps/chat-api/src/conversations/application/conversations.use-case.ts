import { randomUUID } from 'node:crypto';
import { HttpException, HttpStatus, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { AgentExecutionService } from '../../agent/application/agent-execution.service.js';
import type {
  AgentImportReferenceInput,
  AgentImportedDocument,
  AgentProgressEvent,
  AgentRunRecord,
  ResolvedImportedDocument,
} from '../../agent/domain/agent.types.js';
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
  NotesImportStatus,
} from '../conversations.constants.js';
import { buildAutomaticTitle } from '../domain/conversation-title.policy.js';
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
  normalizeNotesImportStatus,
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
  user: AuthenticatedUser;
  content: string;
  onProgress?: (event: AgentProgressEvent) => void;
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
  nrc?: string;
  teacherName?: string;
  termCut?: number;
  topic?: string;
  createdFrom?: string;
  createdTo?: string;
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
  nrc?: string;
  teacherName?: string;
  termCut?: number;
  topic?: string;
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
  // ponytail: one process answers each turn; with several replicas, share the stop over Redis.
  private readonly activeTurns = new Map<string, AbortController>();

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

  /** Renames an owned conversation. */
  async renameConversation(
    conversationId: string,
    ownerId: string,
    title: string,
  ): Promise<ConversationSummary> {
    const renamed = await this.conversationsRepository.renameConversation(
      conversationId,
      ownerId,
      title,
    );
    if (!renamed) {
      throw new NotFoundException(
        buildConversationError(ConversationErrorCode.CONVERSATION_NOT_FOUND),
      );
    }
    return renamed;
  }

  /** Deletes an owned conversation, stopping first the answer being written in it. */
  async deleteConversation(conversationId: string, ownerId: string): Promise<void> {
    this.stopAnswer(conversationId, ownerId);
    if (!(await this.conversationsRepository.deleteConversation(conversationId, ownerId))) {
      throw new NotFoundException(
        buildConversationError(ConversationErrorCode.CONVERSATION_NOT_FOUND),
      );
    }
  }

  /** Stops the answer being written in an owned conversation; does nothing when there is none. */
  stopAnswer(conversationId: string, ownerId: string): void {
    this.activeTurns.get(`${ownerId}:${conversationId}`)?.abort();
  }

  /** Names an untitled conversation after the question that opens it. */
  private async titleFromQuestion(
    conversation: ConversationSummary | null,
    question: string,
  ): Promise<void> {
    if (conversation && !conversation.title) {
      await this.conversationsRepository.renameConversation(
        conversation.id,
        conversation.ownerId,
        buildAutomaticTitle(question),
      );
    }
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
    const ownerId = input.user.userId;
    const userMessage = await this.conversationsRepository.addMessage({
      conversationId: input.conversationId,
      ownerId,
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
      ownerId,
    );

    await this.titleFromQuestion(conversation, userMessage.content);

    const history = conversation ? conversation.messages : [userMessage];
    const recentDocuments = await this.documentsUseCase.listRecentDocuments(ownerId);
    const importReferences = await this.conversationsRepository.listImportReferencesByConversation(
      input.conversationId,
      ownerId,
    );
    const importedDocuments: AgentImportedDocument[] = importReferences
      .filter(
        (reference) =>
          reference.materialId !== null && reference.status !== NotesImportStatus.FAILED,
      )
      .map((reference) => ({
        documentId: reference.documentId,
        documentName: reference.documentName,
        status: reference.status,
      }));
    const resolveImportedDocument = async (
      documentId?: string,
    ): Promise<ResolvedImportedDocument | null> => {
      const currentReferences =
        await this.conversationsRepository.listImportReferencesByConversation(
          input.conversationId,
          ownerId,
        );
      const currentCandidates = currentReferences.filter(
        (reference) =>
          reference.materialId !== null && reference.status !== NotesImportStatus.FAILED,
      );
      let match = documentId
        ? currentCandidates.find((reference) => reference.documentId === documentId)
        : currentCandidates[0];

      if (!match) {
        const otherReferences =
          await this.conversationsRepository.listImportReferencesByOwner(ownerId);
        const otherCandidates = otherReferences.filter(
          (reference) =>
            reference.materialId !== null && reference.status !== NotesImportStatus.FAILED,
        );
        match = documentId
          ? otherCandidates.find((reference) => reference.documentId === documentId)
          : otherCandidates[0];
      }

      if (!match || !match.materialId) {
        return null;
      }
      return {
        importId: match.id,
        documentId: match.documentId,
        documentName: match.documentName,
        materialId: match.materialId,
        status: match.status,
      };
    };
    const persistImportReference = async (data: AgentImportReferenceInput): Promise<void> => {
      const currentReferences =
        await this.conversationsRepository.listImportReferencesByConversation(
          input.conversationId,
          ownerId,
        );
      const existing = currentReferences.find(
        (reference) => reference.operationId === data.operationId,
      );
      const status = normalizeNotesImportStatus(data.status) ?? NotesImportStatus.QUEUED;
      if (existing) {
        await this.conversationsRepository.updateImportReferenceStatus({
          id: existing.id,
          conversationId: input.conversationId,
          ownerId,
          status,
          statusUrl: data.statusUrl,
          materialId: data.materialId,
          errorCode: data.errorCode,
          errorMessage: data.errorMessage,
          expiresAt: data.expiresAt,
        });
        return;
      }
      await this.conversationsRepository.createImportReference({
        ownerId,
        conversationId: input.conversationId,
        documentId: data.documentId,
        documentName: data.documentName,
        service: IMPORT_SERVICE_SYNCNOTES,
        operationId: data.operationId,
        statusUrl: data.statusUrl,
        materialId: data.materialId,
        status,
        errorCode: data.errorCode,
        errorMessage: data.errorMessage,
        expiresAt: data.expiresAt,
      });
    };

    const turnKey = `${ownerId}:${input.conversationId}`;
    const turn = new AbortController();
    this.activeTurns.set(turnKey, turn);
    const execution = await this.agentExecutionService
      .executeTurn({
        signal: turn.signal,
        conversationId: input.conversationId,
        user: input.user,
        history,
        recentDocuments,
        importedDocuments,
        resolveImportedDocument,
        persistImportReference,
        ...(input.onProgress ? { onProgress: input.onProgress } : {}),
        persistAssistantMessage: async (
          assistantContent,
          metadata,
        ): Promise<ConversationMessage> => {
          const persistedAssistant = await this.conversationsRepository.addMessage({
            conversationId: input.conversationId,
            ownerId,
            role: ChatMessageRole.ASSISTANT,
            content: assistantContent,
            ...(metadata?.answerStatus !== undefined
              ? { answerStatus: metadata.answerStatus }
              : {}),
            ...(metadata?.citations !== undefined ? { citations: metadata.citations } : {}),
            ...(metadata?.limitations !== undefined ? { limitations: metadata.limitations } : {}),
          });

          if (!persistedAssistant) {
            throw new NotFoundException(
              buildConversationError(ConversationErrorCode.CONVERSATION_NOT_FOUND),
            );
          }

          return persistedAssistant;
        },
      })
      .finally(() => {
        if (this.activeTurns.get(turnKey) === turn) {
          this.activeTurns.delete(turnKey);
        }
      });

    return {
      userMessage: normalizeConversationMessage(userMessage),
      assistantMessage: normalizeConversationMessage(execution.assistantMessage),
      agentRun: execution.run,
    };
  }

  /**
   * Verifies conversation ownership, invokes SyncNotes through the closed G1 catalog
   * without calling the LLM, and persists both USER question and cited ASSISTANT reply
   * only when G1 responds successfully.
   */
  async consultNotes(input: ConsultNotesUseCaseInput): Promise<ConsultNotesResult> {
    const ownerId = input.user.userId;
    const conversation = await this.conversationsRepository.getConversationWithMessages(
      input.conversationId,
      ownerId,
    );

    if (!conversation) {
      throw new NotFoundException(
        buildConversationError(ConversationErrorCode.CONVERSATION_NOT_FOUND),
      );
    }

    const normalizedQuestion = input.question.trim();
    const requestBody: Record<string, unknown> = {
      question: normalizedQuestion,
      ...(input.subjectId !== undefined ? { subjectId: input.subjectId } : {}),
      ...(input.periodId !== undefined ? { periodId: input.periodId } : {}),
      ...(input.materialId !== undefined ? { materialId: input.materialId } : {}),
      ...(input.maxCitations !== undefined ? { maxCitations: input.maxCitations } : {}),
      ...(input.nrc !== undefined ? { nrc: input.nrc } : {}),
      ...(input.teacherName !== undefined ? { teacherName: input.teacherName } : {}),
      ...(input.termCut !== undefined ? { termCut: input.termCut } : {}),
      ...(input.topic !== undefined ? { topic: input.topic } : {}),
      ...(input.createdFrom !== undefined ? { createdFrom: input.createdFrom } : {}),
      ...(input.createdTo !== undefined ? { createdTo: input.createdTo } : {}),
    };

    let executionData: Record<string, unknown>;
    try {
      const execution = await this.g1CatalogExecutor.execute<Record<string, unknown>>({
        operationId: G1OperationId.SYNCNOTES_CONSULTAR_APUNTES,
        callerContext: G1CallerContext.AGENT,
        user: input.user,
        input: {
          body: requestBody,
        },
      });
      executionData = execution.data;
    } catch (error) {
      if (error instanceof G1CatalogError) {
        throw mapG1CatalogErrorToHttpException(error);
      }
      throw error;
    }

    const sanitized = sanitizeNotesConsultationOutput(executionData);
    if (!sanitized.answerStatus || !sanitized.answer) {
      throw new HttpException(
        {
          code: G1CatalogErrorCode.G1_INVALID_OUTPUT,
          message: G1_CATALOG_ERROR_MESSAGES[G1CatalogErrorCode.G1_INVALID_OUTPUT],
          details: { operationId: G1OperationId.SYNCNOTES_CONSULTAR_APUNTES },
        },
        HttpStatus.BAD_GATEWAY,
      );
    }

    const userMessage = await this.conversationsRepository.addMessage({
      conversationId: input.conversationId,
      ownerId,
      role: ChatMessageRole.USER,
      content: normalizedQuestion,
    });

    if (!userMessage) {
      throw new NotFoundException(
        buildConversationError(ConversationErrorCode.CONVERSATION_NOT_FOUND),
      );
    }

    await this.titleFromQuestion(conversation, normalizedQuestion);

    const assistantMessage = await this.conversationsRepository.addMessage({
      conversationId: input.conversationId,
      ownerId,
      role: ChatMessageRole.ASSISTANT,
      content: sanitized.answer,
      answerStatus: sanitized.answerStatus,
      citations: sanitized.citations,
      limitations: sanitized.limitations,
    });

    if (!assistantMessage) {
      throw new NotFoundException(
        buildConversationError(ConversationErrorCode.CONVERSATION_NOT_FOUND),
      );
    }

    return {
      userMessage: normalizeConversationMessage(userMessage),
      assistantMessage: normalizeConversationMessage(assistantMessage),
    };
  }

  /**
   * Verifies conversation and private document ownership, invokes SyncNotes
   * syncnotes_incorporar_material via the closed G1 catalog with a server-generated
   * idempotency key, and persists the ImportReference only when G1 accepts the operation.
   */
  async createNotesImport(input: CreateNotesImportUseCaseInput): Promise<PublicImportReference> {
    const ownerId = input.user.userId;
    const conversation = await this.conversationsRepository.getConversationWithMessages(
      input.conversationId,
      ownerId,
    );

    if (!conversation) {
      throw new NotFoundException(
        buildConversationError(ConversationErrorCode.CONVERSATION_NOT_FOUND),
      );
    }

    const document = await this.documentsUseCase.getDocumentMetadata(input.documentId, ownerId);
    const resolvedPurpose = resolveSyncnotesImportPurpose(input.purpose, document.purpose);

    let executionData: Record<string, unknown>;
    try {
      const execution = await this.g1CatalogExecutor.execute<Record<string, unknown>>({
        operationId: G1OperationId.SYNCNOTES_INCORPORAR_MATERIAL,
        callerContext: G1CallerContext.PLATFORM_INTERNAL,
        user: input.user,
        idempotencyKey: randomUUID(),
        input: {
          body: {
            documentId: document.documentId,
            subjectId: input.subjectId,
            periodId: input.periodId,
            purpose: resolvedPurpose,
            fileName: document.fileName,
            fileSize: document.sizeBytes,
            mediaType: document.mediaType,
            extension: document.extension,
            ...(input.nrc !== undefined ? { nrc: input.nrc } : {}),
            ...(input.teacherName !== undefined ? { teacherName: input.teacherName } : {}),
            ...(input.termCut !== undefined ? { termCut: input.termCut } : {}),
            ...(input.topic !== undefined ? { topic: input.topic } : {}),
          },
        },
      });
      executionData = execution.data;
    } catch (error) {
      if (error instanceof G1CatalogError) {
        throw mapG1CatalogErrorToHttpException(error);
      }
      throw error;
    }

    const accepted = extractImportAcceptedOutput(executionData);
    if (!accepted) {
      throw new HttpException(
        {
          code: G1CatalogErrorCode.G1_INVALID_OUTPUT,
          message: G1_CATALOG_ERROR_MESSAGES[G1CatalogErrorCode.G1_INVALID_OUTPUT],
          details: { operationId: G1OperationId.SYNCNOTES_INCORPORAR_MATERIAL },
        },
        HttpStatus.BAD_GATEWAY,
      );
    }

    const existing = await this.conversationsRepository.findImportReferenceByOperationId(
      accepted.operationId,
      ownerId,
    );
    if (existing) {
      return toPublicImportReference(existing);
    }

    const created = await this.conversationsRepository.createImportReference({
      ownerId,
      conversationId: input.conversationId,
      documentId: document.documentId,
      documentName: document.fileName,
      service: IMPORT_SERVICE_SYNCNOTES,
      operationId: accepted.operationId,
      statusUrl: accepted.statusUrl,
      materialId: accepted.materialId,
      status: accepted.status,
      errorCode: null,
      errorMessage: null,
      expiresAt: accepted.expiresAt,
    });

    return toPublicImportReference(created);
  }

  /**
   * Lists persisted SyncNotes import references for an owned conversation ordered most recent first.
   * Never invokes Grupo 1.
   */
  async listNotesImports(
    conversationId: string,
    ownerId: string,
  ): Promise<PublicImportReference[]> {
    const conversation = await this.conversationsRepository.getConversationWithMessages(
      conversationId,
      ownerId,
    );

    if (!conversation) {
      throw new NotFoundException(
        buildConversationError(ConversationErrorCode.CONVERSATION_NOT_FOUND),
      );
    }

    const imports = await this.conversationsRepository.listImportReferencesByConversation(
      conversationId,
      ownerId,
    );
    return imports.map(toPublicImportReference);
  }

  /**
   * Verifies conversation and import ownership, polls SyncNotes via syncnotes_consultar_operacion
   * (never re-invoking syncnotes_incorporar_material), updates the persisted ImportReference,
   * and returns the updated public representation.
   */
  async refreshNotesImportStatus(
    input: RefreshNotesImportStatusUseCaseInput,
  ): Promise<PublicImportReference> {
    const ownerId = input.user.userId;
    const conversation = await this.conversationsRepository.getConversationWithMessages(
      input.conversationId,
      ownerId,
    );

    if (!conversation) {
      throw new NotFoundException(
        buildConversationError(ConversationErrorCode.CONVERSATION_NOT_FOUND),
      );
    }

    const existing = await this.conversationsRepository.findImportReferenceById(
      input.importId,
      input.conversationId,
      ownerId,
    );

    if (!existing) {
      throw new NotFoundException(buildConversationError(ConversationErrorCode.IMPORT_NOT_FOUND));
    }

    let executionData: Record<string, unknown>;
    try {
      const execution = await this.g1CatalogExecutor.execute<Record<string, unknown>>({
        operationId: G1OperationId.SYNCNOTES_CONSULTAR_OPERACION,
        callerContext: G1CallerContext.PLATFORM_INTERNAL,
        user: input.user,
        input: {
          pathParams: {
            operationId: existing.operationId,
          },
        },
      });
      executionData = execution.data;
    } catch (error) {
      if (error instanceof G1CatalogError) {
        throw mapG1CatalogErrorToHttpException(error);
      }
      throw error;
    }

    const refreshed = extractOperationStatusOutput(executionData, {
      statusUrl: existing.statusUrl,
      materialId: existing.materialId,
      expiresAt: existing.expiresAt,
    });
    if (!refreshed) {
      throw new HttpException(
        {
          code: G1CatalogErrorCode.G1_INVALID_OUTPUT,
          message: G1_CATALOG_ERROR_MESSAGES[G1CatalogErrorCode.G1_INVALID_OUTPUT],
          details: { operationId: G1OperationId.SYNCNOTES_CONSULTAR_OPERACION },
        },
        HttpStatus.BAD_GATEWAY,
      );
    }

    const updated = await this.conversationsRepository.updateImportReferenceStatus({
      id: existing.id,
      conversationId: input.conversationId,
      ownerId,
      status: refreshed.status,
      statusUrl: refreshed.statusUrl,
      materialId: refreshed.materialId,
      errorCode: refreshed.errorCode,
      errorMessage: refreshed.errorMessage,
      expiresAt: refreshed.expiresAt,
    });

    if (!updated) {
      throw new NotFoundException(buildConversationError(ConversationErrorCode.IMPORT_NOT_FOUND));
    }

    return toPublicImportReference(updated);
  }
}
