import { HttpException, HttpStatus, NotFoundException } from '@nestjs/common';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AgentRunStatus } from '../../agent/agent.constants.js';
import type { AgentExecutionService } from '../../agent/application/agent-execution.service.js';
import type { AgentRunRecord } from '../../agent/domain/agent.types.js';
import { DelegatedAudience } from '../../auth/domain/delegated-token.types.js';
import type { AuthenticatedUser } from '../../auth/domain/session.types.js';
import type { DocumentsUseCase } from '../../documents/application/documents.use-case.js';
import { DocumentErrorCode } from '../../documents/documents.constants.js';
import type { PublicStoredDocument } from '../../documents/domain/documents.types.js';
import type { G1CatalogExecutorService } from '../../g1-catalog/application/g1-catalog-executor.service.js';
import { G1CatalogError } from '../../g1-catalog/domain/g1-operation.types.js';
import {
  G1CallerContext,
  G1CatalogErrorCode,
  G1HttpMethod,
  G1OperationId,
} from '../../g1-catalog/g1-catalog.constants.js';
import {
  ChatMessageRole,
  ChatUserRole,
  ConversationErrorCode,
} from '../conversations.constants.js';
import type {
  ConversationMessage,
  ConversationSummary,
  ConversationWithMessages,
} from '../domain/conversations.types.js';
import type { ConversationsRepositoryPort } from './conversations.repository.port.js';
import { ConversationsUseCase } from './conversations.use-case.js';

const OWNER_ID = '00000000-0000-4000-8000-000000000001';
const OTHER_USER_ID = '00000000-0000-4000-8000-000000000002';
const CONVERSATION_ID = '2f7f3822-2ce4-4b2c-9881-51a653924c72';
const RUN_ID = '91a1c3f4-51a4-4f6a-8c3e-6b4e93db1a22';

const OWNER_USER: AuthenticatedUser = {
  userId: OWNER_ID,
  email: 'owner@est.ucab.edu.ve',
  displayName: 'Owner Student',
  role: ChatUserRole.USER,
  sessionId: '00000000-0000-4000-8000-000000000101',
};

const OTHER_USER: AuthenticatedUser = {
  userId: OTHER_USER_ID,
  email: 'other@est.ucab.edu.ve',
  displayName: 'Other Student',
  role: ChatUserRole.USER,
  sessionId: '00000000-0000-4000-8000-000000000102',
};

describe('ConversationsUseCase', () => {
  let createConversationMock: ReturnType<
    typeof vi.fn<ConversationsRepositoryPort['createConversation']>
  >;
  let listConversationsByOwnerMock: ReturnType<
    typeof vi.fn<ConversationsRepositoryPort['listConversationsByOwner']>
  >;
  let addMessageMock: ReturnType<typeof vi.fn<ConversationsRepositoryPort['addMessage']>>;
  let getConversationWithMessagesMock: ReturnType<
    typeof vi.fn<ConversationsRepositoryPort['getConversationWithMessages']>
  >;
  let executeTurnMock: ReturnType<typeof vi.fn<AgentExecutionService['executeTurn']>>;
  let listRunsForConversationMock: ReturnType<
    typeof vi.fn<AgentExecutionService['listRunsForConversation']>
  >;
  let g1ExecuteMock: ReturnType<typeof vi.fn<G1CatalogExecutorService['execute']>>;
  let getDocumentMetadataMock: ReturnType<typeof vi.fn<DocumentsUseCase['getDocumentMetadata']>>;
  let useCase: ConversationsUseCase;

  beforeEach(() => {
    createConversationMock = vi.fn<ConversationsRepositoryPort['createConversation']>();
    listConversationsByOwnerMock = vi.fn<ConversationsRepositoryPort['listConversationsByOwner']>();
    addMessageMock = vi.fn<ConversationsRepositoryPort['addMessage']>();
    getConversationWithMessagesMock =
      vi.fn<ConversationsRepositoryPort['getConversationWithMessages']>();
    executeTurnMock = vi.fn<AgentExecutionService['executeTurn']>();
    listRunsForConversationMock = vi.fn<AgentExecutionService['listRunsForConversation']>();
    g1ExecuteMock = vi.fn<G1CatalogExecutorService['execute']>();
    getDocumentMetadataMock = vi.fn<DocumentsUseCase['getDocumentMetadata']>();

    const repository: ConversationsRepositoryPort = {
      getOrCreateUserByGoogleSub: vi.fn<ConversationsRepositoryPort['getOrCreateUserByGoogleSub']>(),
      createConversation: createConversationMock,
      listConversationsByOwner: listConversationsByOwnerMock,
      addMessage: addMessageMock,
      getConversationWithMessages: getConversationWithMessagesMock,
    };
    const agentExecutionService = {
      executeTurn: executeTurnMock,
      listRunsForConversation: listRunsForConversationMock,
    } as unknown as AgentExecutionService;
    const g1CatalogExecutor = {
      execute: g1ExecuteMock,
    } as unknown as G1CatalogExecutorService;
    const documentsUseCase = {
      getDocumentMetadata: getDocumentMetadataMock,
    } as unknown as DocumentsUseCase;

    useCase = new ConversationsUseCase(
      repository,
      agentExecutionService,
      g1CatalogExecutor,
      documentsUseCase,
    );
  });

  it('should create a conversation with normalized title for the given ownerId', async () => {
    const created: ConversationSummary = {
      id: CONVERSATION_ID,
      ownerId: OWNER_ID,
      title: 'Calculo II',
      createdAt: new Date('2026-12-26T22:00:00.000Z'),
      updatedAt: new Date('2026-12-26T22:00:00.000Z'),
    };
    createConversationMock.mockResolvedValue(created);

    const result = await useCase.createConversation({
      ownerId: OWNER_ID,
      title: '   Calculo II   ',
    });

    expect(createConversationMock).toHaveBeenCalledWith({
      ownerId: OWNER_ID,
      title: 'Calculo II',
    });
    expect(result).toEqual(created);
  });

  it('should normalize whitespace-only title to null when creating a conversation', async () => {
    const created: ConversationSummary = {
      id: CONVERSATION_ID,
      ownerId: OWNER_ID,
      title: null,
      createdAt: new Date('2026-12-26T22:00:00.000Z'),
      updatedAt: new Date('2026-12-26T22:00:00.000Z'),
    };
    createConversationMock.mockResolvedValue(created);

    await useCase.createConversation({
      ownerId: OWNER_ID,
      title: '   ',
    });

    expect(createConversationMock).toHaveBeenCalledWith({
      ownerId: OWNER_ID,
      title: null,
    });
  });

  it('should list conversations scoped to the authenticated ownerId', async () => {
    const expected: ConversationSummary[] = [
      {
        id: CONVERSATION_ID,
        ownerId: OWNER_ID,
        title: 'Mi horario',
        createdAt: new Date('2026-12-26T22:00:00.000Z'),
        updatedAt: new Date('2026-12-26T22:05:00.000Z'),
      },
    ];
    listConversationsByOwnerMock.mockResolvedValue(expected);

    const result = await useCase.listConversations(OWNER_ID);

    expect(listConversationsByOwnerMock).toHaveBeenCalledWith(OWNER_ID);
    expect(result).toEqual(expected);
  });

  it('should return conversation detail when owned by the user', async () => {
    const detail: ConversationWithMessages = {
      id: CONVERSATION_ID,
      ownerId: OWNER_ID,
      title: 'Mi horario',
      createdAt: new Date('2026-12-26T22:00:00.000Z'),
      updatedAt: new Date('2026-12-26T22:05:00.000Z'),
      messages: [
        {
          id: '6c4598c4-ef7f-4a45-8c04-7bc49f359e0d',
          conversationId: CONVERSATION_ID,
          role: ChatMessageRole.USER,
          content: 'Hola AURA',
          sequence: 1,
          answerStatus: null,
          citations: null,
          limitations: null,
          createdAt: new Date('2026-12-26T22:05:00.000Z'),
        },
      ],
    };
    getConversationWithMessagesMock.mockResolvedValue(detail);

    const result = await useCase.getConversation(CONVERSATION_ID, OWNER_ID);

    expect(getConversationWithMessagesMock).toHaveBeenCalledWith(CONVERSATION_ID, OWNER_ID);
    expect(result).toEqual(detail);
  });

  it('should throw NotFoundException when conversation does not exist or belongs to another user', async () => {
    getConversationWithMessagesMock.mockResolvedValue(null);

    await expect(useCase.getConversation(CONVERSATION_ID, OTHER_USER_ID)).rejects.toThrow(
      NotFoundException,
    );

    try {
      await useCase.getConversation(CONVERSATION_ID, OTHER_USER_ID);
    } catch (error) {
      expect(error).toBeInstanceOf(NotFoundException);
      expect((error as NotFoundException).getResponse()).toMatchObject({
        code: ConversationErrorCode.CONVERSATION_NOT_FOUND,
      });
    }
  });

  it('should persist USER and ASSISTANT messages and return agentRun for an owned conversation', async () => {
    const persistedUser: ConversationMessage = {
      id: '6c4598c4-ef7f-4a45-8c04-7bc49f359e0d',
      conversationId: CONVERSATION_ID,
      role: ChatMessageRole.USER,
      content: 'Primer mensaje',
      sequence: 1,
      answerStatus: null,
      citations: null,
      limitations: null,
      createdAt: new Date('2026-12-26T22:05:00.000Z'),
    };
    const persistedAssistant: ConversationMessage = {
      id: '7d5609d5-fa80-4b56-9d15-8cd50a460f1e',
      conversationId: CONVERSATION_ID,
      role: ChatMessageRole.ASSISTANT,
      content: 'Respuesta del asistente',
      sequence: 2,
      answerStatus: null,
      citations: null,
      limitations: null,
      createdAt: new Date('2026-12-26T22:05:01.000Z'),
    };
    const persistedRun: AgentRunRecord = {
      id: RUN_ID,
      conversationId: CONVERSATION_ID,
      status: AgentRunStatus.SUCCEEDED,
      startedAt: new Date('2026-12-26T22:05:00.100Z'),
      finishedAt: new Date('2026-12-26T22:05:01.000Z'),
      errorCode: null,
      createdAt: new Date('2026-12-26T22:05:00.050Z'),
    };

    addMessageMock.mockResolvedValueOnce(persistedUser).mockResolvedValueOnce(persistedAssistant);
    getConversationWithMessagesMock.mockResolvedValue({
      id: CONVERSATION_ID,
      ownerId: OWNER_ID,
      title: 'Mi horario',
      createdAt: new Date('2026-12-26T22:00:00.000Z'),
      updatedAt: new Date('2026-12-26T22:05:00.000Z'),
      messages: [persistedUser],
    });
    executeTurnMock.mockImplementation(async (turnInput) => {
      const assistantMessage = await turnInput.persistAssistantMessage('Respuesta del asistente');
      return {
        run: persistedRun,
        assistantMessage,
        model: 'gemini-3.5-flash-lite',
      };
    });

    const result = await useCase.sendMessage({
      conversationId: CONVERSATION_ID,
      ownerId: OWNER_ID,
      content: '  Primer mensaje  ',
    });

    expect(addMessageMock).toHaveBeenNthCalledWith(1, {
      conversationId: CONVERSATION_ID,
      ownerId: OWNER_ID,
      role: ChatMessageRole.USER,
      content: 'Primer mensaje',
    });
    expect(addMessageMock).toHaveBeenNthCalledWith(2, {
      conversationId: CONVERSATION_ID,
      ownerId: OWNER_ID,
      role: ChatMessageRole.ASSISTANT,
      content: 'Respuesta del asistente',
    });
    expect(result).toEqual({
      userMessage: persistedUser,
      assistantMessage: persistedAssistant,
      agentRun: persistedRun,
    });
  });

  it('should list persisted agent runs for an owned conversation', async () => {
    const expectedRuns: AgentRunRecord[] = [
      {
        id: RUN_ID,
        conversationId: CONVERSATION_ID,
        status: AgentRunStatus.SUCCEEDED,
        startedAt: new Date('2026-12-26T22:05:00.100Z'),
        finishedAt: new Date('2026-12-26T22:05:01.000Z'),
        errorCode: null,
        createdAt: new Date('2026-12-26T22:05:00.050Z'),
      },
    ];
    getConversationWithMessagesMock.mockResolvedValue({
      id: CONVERSATION_ID,
      ownerId: OWNER_ID,
      title: 'Mi horario',
      createdAt: new Date('2026-12-26T22:00:00.000Z'),
      updatedAt: new Date('2026-12-26T22:05:00.000Z'),
      messages: [],
    });
    listRunsForConversationMock.mockResolvedValue(expectedRuns);

    const result = await useCase.listConversationRuns(CONVERSATION_ID, OWNER_ID);

    expect(listRunsForConversationMock).toHaveBeenCalledWith(CONVERSATION_ID, OWNER_ID);
    expect(result).toEqual(expectedRuns);
  });

  it('should throw NotFoundException when sending a message to a conversation owned by another user', async () => {
    addMessageMock.mockResolvedValue(null);

    try {
      await useCase.sendMessage({
        conversationId: CONVERSATION_ID,
        ownerId: OTHER_USER_ID,
        content: 'Intento no autorizado',
      });
      expect.unreachable('Expected NotFoundException to be thrown');
    } catch (error) {
      expect(error).toBeInstanceOf(NotFoundException);
      expect((error as NotFoundException).getResponse()).toMatchObject({
        code: ConversationErrorCode.CONVERSATION_NOT_FOUND,
      });
    }
    expect(executeTurnMock).not.toHaveBeenCalled();
  });

  it('should consult SyncNotes via G1CatalogExecutorService without calling Gemini and persist sanitized citations', async () => {
    getConversationWithMessagesMock.mockResolvedValue({
      id: CONVERSATION_ID,
      ownerId: OWNER_ID,
      title: 'Apuntes Nube',
      createdAt: new Date('2026-12-26T22:00:00.000Z'),
      updatedAt: new Date('2026-12-26T22:05:00.000Z'),
      messages: [],
    });

    g1ExecuteMock.mockResolvedValue({
      operationId: G1OperationId.SYNCNOTES_CONSULTAR_APUNTES,
      service: DelegatedAudience.SYNCNOTES,
      method: G1HttpMethod.POST,
      resolvedPath: '/api/v1/syncnotes/consultas',
      status: 200,
      durationMs: 42,
      data: {
        answerStatus: NotesAnswerStatus.ANSWERED,
        answer: 'Según tus apuntes, serverless delega la gestión de servidores al proveedor.',
        citations: [
          {
            materialId: '33333333-3333-4333-8333-333333333331',
            fragmentId: '44444444-4444-4444-8444-444444444441',
            blockId: '44444444-4444-4444-8444-444444444441',
            versionId: '55555555-5555-4555-8555-555555555551',
            versionNumber: 2,
            title: 'Apuntes Nube - Unidad 2',
            subjectId: 'INF-101',
            periodId: '2026-1',
            locator: 'página 4',
            excerpt: 'Serverless delega la gestión de servidores al proveedor cloud.',
            documentId: 'doc-apuntes-01',
            url: '/api/v1/syncnotes/materials/33333333-3333-4333-8333-333333333331/content?version=2',
            authorizationToken: 'must-be-dropped',
            rawHtml: '<script>alert(1)</script>',
          },
          {
            materialId: '33333333-3333-4333-8333-333333333332',
            title: 'Enlace inseguro filtrado',
            url: 'javascript:alert(1)',
          },
        ],
        limitations: ['Solo se evaluaron materiales de INF-101.'],
      },
    });

    const persistedUser: ConversationMessage = {
      id: '11111111-1111-4111-8111-111111111111',
      conversationId: CONVERSATION_ID,
      role: ChatMessageRole.USER,
      content: '¿Qué es serverless?',
      sequence: 1,
      answerStatus: null,
      citations: null,
      limitations: null,
      createdAt: new Date('2026-12-28T10:00:00.000Z'),
    };
    const persistedAssistant: ConversationMessage = {
      id: '22222222-2222-4222-8222-222222222222',
      conversationId: CONVERSATION_ID,
      role: ChatMessageRole.ASSISTANT,
      content: 'Según tus apuntes, serverless delega la gestión de servidores al proveedor.',
      sequence: 2,
      answerStatus: NotesAnswerStatus.ANSWERED,
      citations: [
        {
          materialId: '33333333-3333-4333-8333-333333333331',
          fragmentId: '44444444-4444-4444-8444-444444444441',
          blockId: '44444444-4444-4444-8444-444444444441',
          versionId: '55555555-5555-4555-8555-555555555551',
          versionNumber: 2,
          title: 'Apuntes Nube - Unidad 2',
          subjectId: 'INF-101',
          periodId: '2026-1',
          locator: 'página 4',
          excerpt: 'Serverless delega la gestión de servidores al proveedor cloud.',
          documentId: 'doc-apuntes-01',
          url: '/api/v1/syncnotes/materials/33333333-3333-4333-8333-333333333331/content?version=2',
        },
        {
          materialId: '33333333-3333-4333-8333-333333333332',
          title: 'Enlace inseguro filtrado',
        },
      ],
      limitations: ['Solo se evaluaron materiales de INF-101.'],
      createdAt: new Date('2026-12-28T10:00:01.000Z'),
    };

    addMessageMock.mockResolvedValueOnce(persistedUser).mockResolvedValueOnce(persistedAssistant);

    const result = await useCase.consultNotes({
      conversationId: CONVERSATION_ID,
      user: OWNER_USER,
      question: '  ¿Qué es serverless?  ',
      subjectId: 'INF-101',
      maxCitations: 3,
    });

    expect(g1ExecuteMock).toHaveBeenCalledWith({
      operationId: G1OperationId.SYNCNOTES_CONSULTAR_APUNTES,
      callerContext: G1CallerContext.AGENT,
      user: OWNER_USER,
      input: {
        body: {
          question: '¿Qué es serverless?',
          subjectId: 'INF-101',
          maxCitations: 3,
        },
      },
    });
    expect(executeTurnMock).not.toHaveBeenCalled();
    expect(addMessageMock).toHaveBeenNthCalledWith(1, {
      conversationId: CONVERSATION_ID,
      ownerId: OWNER_ID,
      role: ChatMessageRole.USER,
      content: '¿Qué es serverless?',
    });
    expect(addMessageMock).toHaveBeenNthCalledWith(2, {
      conversationId: CONVERSATION_ID,
      ownerId: OWNER_ID,
      role: ChatMessageRole.ASSISTANT,
      content: 'Según tus apuntes, serverless delega la gestión de servidores al proveedor.',
      answerStatus: NotesAnswerStatus.ANSWERED,
      citations: persistedAssistant.citations,
      limitations: ['Solo se evaluaron materiales de INF-101.'],
    });
    expect(result).toEqual({
      userMessage: persistedUser,
      assistantMessage: persistedAssistant,
    });
  });

  it('should persist insufficient_evidence as a normal consultation response rather than a technical error', async () => {
    getConversationWithMessagesMock.mockResolvedValue({
      id: CONVERSATION_ID,
      ownerId: OWNER_ID,
      title: 'Apuntes Nube',
      createdAt: new Date('2026-12-26T22:00:00.000Z'),
      updatedAt: new Date('2026-12-26T22:05:00.000Z'),
      messages: [],
    });

    g1ExecuteMock.mockResolvedValue({
      operationId: G1OperationId.SYNCNOTES_CONSULTAR_APUNTES,
      service: DelegatedAudience.SYNCNOTES,
      method: G1HttpMethod.POST,
      resolvedPath: '/api/v1/syncnotes/consultas',
      status: 200,
      durationMs: 18,
      data: {
        answerStatus: NotesAnswerStatus.INSUFFICIENT_EVIDENCE,
        answer: 'No se encontró evidencia suficiente en tus apuntes autorizados.',
        citations: [],
        limitations: ['No hay fragmentos relevantes para la pregunta.'],
      },
    });

    const persistedUser: ConversationMessage = {
      id: '11111111-1111-4111-8111-111111111113',
      conversationId: CONVERSATION_ID,
      role: ChatMessageRole.USER,
      content: '¿Qué es computación cuántica?',
      sequence: 1,
      answerStatus: null,
      citations: null,
      limitations: null,
      createdAt: new Date('2026-12-28T10:00:00.000Z'),
    };
    const persistedAssistant: ConversationMessage = {
      id: '22222222-2222-4222-8222-222222222223',
      conversationId: CONVERSATION_ID,
      role: ChatMessageRole.ASSISTANT,
      content: 'No se encontró evidencia suficiente en tus apuntes autorizados.',
      sequence: 2,
      answerStatus: NotesAnswerStatus.INSUFFICIENT_EVIDENCE,
      citations: [],
      limitations: ['No hay fragmentos relevantes para la pregunta.'],
      createdAt: new Date('2026-12-28T10:00:01.000Z'),
    };
    addMessageMock.mockResolvedValueOnce(persistedUser).mockResolvedValueOnce(persistedAssistant);

    const result = await useCase.consultNotes({
      conversationId: CONVERSATION_ID,
      user: OWNER_USER,
      question: '¿Qué es computación cuántica?',
    });

    expect(result.assistantMessage.answerStatus).toBe(NotesAnswerStatus.INSUFFICIENT_EVIDENCE);
    expect(result.assistantMessage.citations).toEqual([]);
    expect(result.assistantMessage.limitations).toEqual([
      'No hay fragmentos relevantes para la pregunta.',
    ]);
  });

  it('should throw NotFoundException without invoking G1 when consulting notes on another user conversation', async () => {
    getConversationWithMessagesMock.mockResolvedValue(null);

    try {
      await useCase.consultNotes({
        conversationId: CONVERSATION_ID,
        user: OTHER_USER,
        question: 'Intento ajeno',
      });
      expect.unreachable('Expected NotFoundException to be thrown');
    } catch (error) {
      expect(error).toBeInstanceOf(NotFoundException);
      expect((error as NotFoundException).getResponse()).toMatchObject({
        code: ConversationErrorCode.CONVERSATION_NOT_FOUND,
      });
    }

    expect(g1ExecuteMock).not.toHaveBeenCalled();
    expect(addMessageMock).not.toHaveBeenCalled();
  });

  it('should map G1CatalogError to HttpException with status, code, and details without persisting messages', async () => {
    getConversationWithMessagesMock.mockResolvedValue({
      id: CONVERSATION_ID,
      ownerId: OWNER_ID,
      title: 'Apuntes Nube',
      createdAt: new Date('2026-12-26T22:00:00.000Z'),
      updatedAt: new Date('2026-12-26T22:05:00.000Z'),
      messages: [],
    });

    g1ExecuteMock.mockRejectedValueOnce(
      new G1CatalogError(G1CatalogErrorCode.G1_UPSTREAM_TIMEOUT, {
        httpStatus: HttpStatus.GATEWAY_TIMEOUT,
        details: {
          operationId: G1OperationId.SYNCNOTES_CONSULTAR_APUNTES,
          service: DelegatedAudience.SYNCNOTES,
        },
      }),
    );

    try {
      await useCase.consultNotes({
        conversationId: CONVERSATION_ID,
        user: OWNER_USER,
        question: 'Pregunta con timeout',
      });
      expect.unreachable('Expected HttpException to be thrown');
    } catch (error) {
      expect(error).toBeInstanceOf(HttpException);
      const httpError = error as HttpException;
      expect(httpError.getStatus()).toBe(HttpStatus.GATEWAY_TIMEOUT);
      expect(httpError.getResponse()).toMatchObject({
        code: G1CatalogErrorCode.G1_UPSTREAM_TIMEOUT,
        details: {
          operationId: G1OperationId.SYNCNOTES_CONSULTAR_APUNTES,
          service: DelegatedAudience.SYNCNOTES,
        },
      });
    }

    expect(addMessageMock).not.toHaveBeenCalled();
    expect(executeTurnMock).not.toHaveBeenCalled();
  });

});
