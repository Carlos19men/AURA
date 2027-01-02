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
  IMPORT_SERVICE_SYNCNOTES,
  NotesAnswerStatus,
  NotesImportStatus,
} from '../conversations.constants.js';
import type {
  ConversationMessage,
  ConversationSummary,
  ConversationWithMessages,
  ImportReferenceRecord,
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
  let renameConversationMock: ReturnType<
    typeof vi.fn<ConversationsRepositoryPort['renameConversation']>
  >;
  let deleteConversationMock: ReturnType<
    typeof vi.fn<ConversationsRepositoryPort['deleteConversation']>
  >;
  let listImportReferencesByOwnerMock: ReturnType<
    typeof vi.fn<ConversationsRepositoryPort['listImportReferencesByOwner']>
  >;
  let addMessageMock: ReturnType<typeof vi.fn<ConversationsRepositoryPort['addMessage']>>;
  let getConversationWithMessagesMock: ReturnType<
    typeof vi.fn<ConversationsRepositoryPort['getConversationWithMessages']>
  >;
  let createImportReferenceMock: ReturnType<
    typeof vi.fn<ConversationsRepositoryPort['createImportReference']>
  >;
  let listImportReferencesByConversationMock: ReturnType<
    typeof vi.fn<ConversationsRepositoryPort['listImportReferencesByConversation']>
  >;
  let findImportReferenceByIdMock: ReturnType<
    typeof vi.fn<ConversationsRepositoryPort['findImportReferenceById']>
  >;
  let findImportReferenceByOperationIdMock: ReturnType<
    typeof vi.fn<ConversationsRepositoryPort['findImportReferenceByOperationId']>
  >;
  let updateImportReferenceStatusMock: ReturnType<
    typeof vi.fn<ConversationsRepositoryPort['updateImportReferenceStatus']>
  >;
  let executeTurnMock: ReturnType<typeof vi.fn<AgentExecutionService['executeTurn']>>;
  let listRunsForConversationMock: ReturnType<
    typeof vi.fn<AgentExecutionService['listRunsForConversation']>
  >;
  let g1ExecuteMock: ReturnType<typeof vi.fn<G1CatalogExecutorService['execute']>>;
  let getDocumentMetadataMock: ReturnType<typeof vi.fn<DocumentsUseCase['getDocumentMetadata']>>;
  let listRecentDocumentsMock: ReturnType<typeof vi.fn<DocumentsUseCase['listRecentDocuments']>>;
  let useCase: ConversationsUseCase;

  beforeEach(() => {
    createConversationMock = vi.fn<ConversationsRepositoryPort['createConversation']>();
    listConversationsByOwnerMock = vi
      .fn<ConversationsRepositoryPort['listConversationsByOwner']>()
      .mockResolvedValue([]);
    renameConversationMock = vi.fn<ConversationsRepositoryPort['renameConversation']>();
    deleteConversationMock = vi.fn<ConversationsRepositoryPort['deleteConversation']>();
    listImportReferencesByOwnerMock = vi
      .fn<ConversationsRepositoryPort['listImportReferencesByOwner']>()
      .mockResolvedValue([]);
    addMessageMock = vi.fn<ConversationsRepositoryPort['addMessage']>();
    getConversationWithMessagesMock =
      vi.fn<ConversationsRepositoryPort['getConversationWithMessages']>();
    createImportReferenceMock = vi.fn<ConversationsRepositoryPort['createImportReference']>();
    listImportReferencesByConversationMock = vi
      .fn<ConversationsRepositoryPort['listImportReferencesByConversation']>()
      .mockResolvedValue([]);
    findImportReferenceByIdMock = vi.fn<ConversationsRepositoryPort['findImportReferenceById']>();
    findImportReferenceByOperationIdMock = vi
      .fn<ConversationsRepositoryPort['findImportReferenceByOperationId']>()
      .mockResolvedValue(null);
    updateImportReferenceStatusMock =
      vi.fn<ConversationsRepositoryPort['updateImportReferenceStatus']>();
    executeTurnMock = vi.fn<AgentExecutionService['executeTurn']>();
    listRunsForConversationMock = vi.fn<AgentExecutionService['listRunsForConversation']>();
    g1ExecuteMock = vi.fn<G1CatalogExecutorService['execute']>();
    getDocumentMetadataMock = vi.fn<DocumentsUseCase['getDocumentMetadata']>();
    listRecentDocumentsMock = vi
      .fn<DocumentsUseCase['listRecentDocuments']>()
      .mockResolvedValue([]);

    const repository: ConversationsRepositoryPort = {
      getOrCreateUserByGoogleSub:
        vi.fn<ConversationsRepositoryPort['getOrCreateUserByGoogleSub']>(),
      createConversation: createConversationMock,
      listConversationsByOwner: listConversationsByOwnerMock,
      renameConversation: renameConversationMock,
      deleteConversation: deleteConversationMock,
      listImportReferencesByOwner: listImportReferencesByOwnerMock,
      addMessage: addMessageMock,
      getConversationWithMessages: getConversationWithMessagesMock,
      createImportReference: createImportReferenceMock,
      listImportReferencesByConversation: listImportReferencesByConversationMock,
      findImportReferenceById: findImportReferenceByIdMock,
      findImportReferenceByOperationId: findImportReferenceByOperationIdMock,
      updateImportReferenceStatus: updateImportReferenceStatusMock,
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
      listRecentDocuments: listRecentDocumentsMock,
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

  it('should answer 404 when renaming or deleting a conversation that is not owned', async () => {
    renameConversationMock.mockResolvedValue(null);
    deleteConversationMock.mockResolvedValue(false);

    await expect(useCase.renameConversation(CONVERSATION_ID, OWNER_ID, 'Repaso')).rejects.toThrow(
      NotFoundException,
    );
    await expect(useCase.deleteConversation(CONVERSATION_ID, OWNER_ID)).rejects.toThrow(
      NotFoundException,
    );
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
      user: OWNER_USER,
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
    expect(listRecentDocumentsMock).toHaveBeenCalledWith(OWNER_ID);
    expect(executeTurnMock).toHaveBeenCalledWith(
      expect.objectContaining({
        conversationId: CONVERSATION_ID,
        user: OWNER_USER,
        recentDocuments: [],
      }),
    );
    expect(result).toEqual({
      userMessage: persistedUser,
      assistantMessage: persistedAssistant,
      agentRun: persistedRun,
    });
  });

  it('should pass recent owner documents to the agent and persist consultation metadata', async () => {
    const persistedUser: ConversationMessage = {
      id: '6c4598c4-ef7f-4a45-8c04-7bc49f359e0d',
      conversationId: CONVERSATION_ID,
      role: ChatMessageRole.USER,
      content: '¿Qué es serverless?',
      sequence: 1,
      answerStatus: null,
      citations: null,
      limitations: null,
      createdAt: new Date('2026-12-26T22:05:00.000Z'),
    };
    const citation = {
      materialId: '33333333-3333-4333-8333-333333333331',
      title: 'Apuntes Nube',
      locator: 'página 3',
      excerpt: 'Serverless delega la gestión de servidores.',
    };
    const persistedAssistant: ConversationMessage = {
      id: '7d5609d5-fa80-4b56-9d15-8cd50a460f1e',
      conversationId: CONVERSATION_ID,
      role: ChatMessageRole.ASSISTANT,
      content: 'Respuesta con citas',
      sequence: 2,
      answerStatus: NotesAnswerStatus.ANSWERED,
      citations: [citation],
      limitations: ['Solo se evaluaron apuntes propios.'],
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
    const recentDocument: PublicStoredDocument = {
      documentId: 'doc-1',
      fileName: 'Apuntes Nube.pdf',
      mediaType: 'application/pdf',
      extension: '.pdf',
      sizeBytes: 2_048,
      checksumSha256: 'a'.repeat(64),
      purpose: 'academic_notes',
      createdAt: new Date('2026-12-26T21:00:00.000Z'),
      expiresAt: new Date('2027-01-25T21:00:00.000Z'),
    };
    addMessageMock.mockResolvedValueOnce(persistedUser).mockResolvedValueOnce(persistedAssistant);
    getConversationWithMessagesMock.mockResolvedValue({
      id: CONVERSATION_ID,
      ownerId: OWNER_ID,
      title: 'Apuntes',
      createdAt: new Date('2026-12-26T22:00:00.000Z'),
      updatedAt: new Date('2026-12-26T22:05:00.000Z'),
      messages: [persistedUser],
    });
    listRecentDocumentsMock.mockResolvedValue([recentDocument]);
    executeTurnMock.mockImplementation(async (turnInput) => {
      const assistantMessage = await turnInput.persistAssistantMessage('Respuesta con citas', {
        answerStatus: NotesAnswerStatus.ANSWERED,
        citations: [citation],
        limitations: ['Solo se evaluaron apuntes propios.'],
      });
      return { run: persistedRun, assistantMessage, model: 'gemini-3.5-flash-lite' };
    });

    const result = await useCase.sendMessage({
      conversationId: CONVERSATION_ID,
      user: OWNER_USER,
      content: '  ¿Qué es serverless?  ',
    });

    expect(listRecentDocumentsMock).toHaveBeenCalledWith(OWNER_ID);
    expect(executeTurnMock).toHaveBeenCalledWith(
      expect.objectContaining({
        conversationId: CONVERSATION_ID,
        user: OWNER_USER,
        recentDocuments: [recentDocument],
      }),
    );
    expect(addMessageMock).toHaveBeenNthCalledWith(2, {
      conversationId: CONVERSATION_ID,
      ownerId: OWNER_ID,
      role: ChatMessageRole.ASSISTANT,
      content: 'Respuesta con citas',
      answerStatus: NotesAnswerStatus.ANSWERED,
      citations: [citation],
      limitations: ['Solo se evaluaron apuntes propios.'],
    });
    expect(result.assistantMessage).toEqual(persistedAssistant);
  });

  it('should expose only imported document aliases and resolve their authorized material reference on the server', async () => {
    const persistedUser: ConversationMessage = {
      id: '6c4598c4-ef7f-4a45-8c04-7bc49f359e0d',
      conversationId: CONVERSATION_ID,
      role: ChatMessageRole.USER,
      content: 'resume ese documento',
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
      content: 'Resumen',
      sequence: 2,
      answerStatus: null,
      citations: null,
      limitations: null,
      createdAt: new Date('2026-12-26T22:05:01.000Z'),
    };
    const failedImport: ImportReferenceRecord = {
      id: 'import-failed',
      ownerId: OWNER_ID,
      conversationId: CONVERSATION_ID,
      documentId: 'doc-failed',
      documentName: 'Fallido.pdf',
      service: IMPORT_SERVICE_SYNCNOTES,
      operationId: 'op-failed',
      statusUrl: '/api/v1/syncnotes/operations/op-failed',
      materialId: 'mat-failed',
      status: NotesImportStatus.FAILED,
      errorCode: 'IMPORT_PROCESSING_FAILED',
      errorMessage: 'failed',
      expiresAt: null,
      createdAt: new Date('2026-12-26T22:01:00.000Z'),
      updatedAt: new Date('2026-12-26T22:01:00.000Z'),
    };
    const succeededImport: ImportReferenceRecord = {
      ...failedImport,
      id: 'import-calc',
      documentId: 'doc-calc',
      documentName: 'Juan_Perez_apuntes_calculo.pdf',
      operationId: 'op-calc',
      statusUrl: '/api/v1/syncnotes/operations/op-calc',
      materialId: 'mat-real',
      status: NotesImportStatus.SUCCEEDED,
      errorCode: null,
      errorMessage: null,
    };
    addMessageMock.mockResolvedValueOnce(persistedUser).mockResolvedValueOnce(persistedAssistant);
    getConversationWithMessagesMock.mockResolvedValue({
      id: CONVERSATION_ID,
      ownerId: OWNER_ID,
      title: 'Apuntes',
      createdAt: new Date('2026-12-26T22:00:00.000Z'),
      updatedAt: new Date('2026-12-26T22:05:00.000Z'),
      messages: [],
    });
    listImportReferencesByConversationMock.mockResolvedValue([failedImport, succeededImport]);

    let capturedInput: Parameters<AgentExecutionService['executeTurn']>[0] | undefined;
    executeTurnMock.mockImplementation(async (turnInput) => {
      capturedInput = turnInput;
      const assistantMessage = await turnInput.persistAssistantMessage('Resumen');
      return {
        run: {
          id: RUN_ID,
          conversationId: CONVERSATION_ID,
          status: AgentRunStatus.SUCCEEDED,
          startedAt: null,
          finishedAt: null,
          errorCode: null,
          createdAt: new Date(),
        },
        assistantMessage,
        model: 'gemini-3.5-flash-lite',
      };
    });

    await useCase.sendMessage({
      conversationId: CONVERSATION_ID,
      user: OWNER_USER,
      content: 'resume ese documento',
    });

    expect(capturedInput?.importedDocuments).toEqual([
      {
        documentId: 'doc-calc',
        documentName: 'Juan_Perez_apuntes_calculo.pdf',
        status: NotesImportStatus.SUCCEEDED,
      },
    ]);
    expect(JSON.stringify(capturedInput?.importedDocuments)).not.toContain('mat-real');
    await expect(capturedInput?.resolveImportedDocument?.()).resolves.toMatchObject({
      documentId: 'doc-calc',
      materialId: 'mat-real',
    });
    await expect(capturedInput?.resolveImportedDocument?.('doc-failed')).resolves.toBeNull();
  });

  it('should persist the agent import reference so later turns can resolve the material', async () => {
    const persistedUser: ConversationMessage = {
      id: '6c4598c4-ef7f-4a45-8c04-7bc49f359e0d',
      conversationId: CONVERSATION_ID,
      role: ChatMessageRole.USER,
      content: 'importa el archivo',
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
      content: 'Importado',
      sequence: 2,
      answerStatus: null,
      citations: null,
      limitations: null,
      createdAt: new Date('2026-12-26T22:05:01.000Z'),
    };
    addMessageMock.mockResolvedValueOnce(persistedUser).mockResolvedValueOnce(persistedAssistant);
    getConversationWithMessagesMock.mockResolvedValue({
      id: CONVERSATION_ID,
      ownerId: OWNER_ID,
      title: 'Apuntes',
      createdAt: new Date('2026-12-26T22:00:00.000Z'),
      updatedAt: new Date('2026-12-26T22:05:00.000Z'),
      messages: [],
    });
    createImportReferenceMock.mockResolvedValue({
      id: 'import-new',
      ownerId: OWNER_ID,
      conversationId: CONVERSATION_ID,
      documentId: 'doc-1',
      documentName: 'apuntes.pdf',
      service: IMPORT_SERVICE_SYNCNOTES,
      operationId: 'op-new',
      statusUrl: '/api/v1/syncnotes/operations/op-new',
      materialId: 'mat-new',
      status: NotesImportStatus.SUCCEEDED,
      errorCode: null,
      errorMessage: null,
      expiresAt: null,
      createdAt: new Date('2026-12-26T22:05:00.000Z'),
      updatedAt: new Date('2026-12-26T22:05:00.000Z'),
    });

    executeTurnMock.mockImplementation(async (turnInput) => {
      await turnInput.persistImportReference?.({
        documentId: 'doc-1',
        documentName: 'apuntes.pdf',
        operationId: 'op-new',
        statusUrl: '/api/v1/syncnotes/operations/op-new',
        materialId: 'mat-new',
        status: 'succeeded',
        errorCode: null,
        errorMessage: null,
        expiresAt: null,
      });
      const assistantMessage = await turnInput.persistAssistantMessage('Importado');
      return {
        run: {
          id: RUN_ID,
          conversationId: CONVERSATION_ID,
          status: AgentRunStatus.SUCCEEDED,
          startedAt: null,
          finishedAt: null,
          errorCode: null,
          createdAt: new Date(),
        },
        assistantMessage,
        model: 'gemini-3.5-flash-lite',
      };
    });

    await useCase.sendMessage({
      conversationId: CONVERSATION_ID,
      user: OWNER_USER,
      content: 'importa el archivo',
    });

    expect(createImportReferenceMock).toHaveBeenCalledWith({
      ownerId: OWNER_ID,
      conversationId: CONVERSATION_ID,
      documentId: 'doc-1',
      documentName: 'apuntes.pdf',
      service: IMPORT_SERVICE_SYNCNOTES,
      operationId: 'op-new',
      statusUrl: '/api/v1/syncnotes/operations/op-new',
      materialId: 'mat-new',
      status: NotesImportStatus.SUCCEEDED,
      errorCode: null,
      errorMessage: null,
      expiresAt: null,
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
        user: OTHER_USER,
        content: 'Intento no autorizado',
      });
      expect.unreachable('Expected NotFoundException to be thrown');
    } catch (error) {
      expect(error).toBeInstanceOf(NotFoundException);
      expect((error as NotFoundException).getResponse()).toMatchObject({
        code: ConversationErrorCode.CONVERSATION_NOT_FOUND,
      });
    }
    expect(listRecentDocumentsMock).not.toHaveBeenCalled();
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

  it('should create a SyncNotes import via PLATFORM_INTERNAL with server idempotencyKey and persist ImportReference', async () => {
    const documentId = '550e8400-e29b-41d4-a716-446655440001';
    const importId = '8a1c3f40-51a4-4f6a-8c3e-6b4e93db1a22';
    const now = new Date('2026-12-28T16:00:00.000Z');
    const expiresAt = new Date('2027-01-04T16:00:00.000Z');

    getConversationWithMessagesMock.mockResolvedValue({
      id: CONVERSATION_ID,
      ownerId: OWNER_ID,
      title: 'Importaciones',
      createdAt: now,
      updatedAt: now,
      messages: [],
    });

    const storedDocument: PublicStoredDocument = {
      documentId,
      fileName: 'apuntes-nube.pdf',
      mediaType: 'application/pdf',
      extension: '.pdf',
      sizeBytes: 4_096,
      checksumSha256: 'a'.repeat(64),
      purpose: 'academic_schedule_import',
      createdAt: now,
      expiresAt,
    };
    getDocumentMetadataMock.mockResolvedValue(storedDocument);

    g1ExecuteMock.mockResolvedValue({
      operationId: G1OperationId.SYNCNOTES_INCORPORAR_MATERIAL,
      service: DelegatedAudience.SYNCNOTES,
      method: G1HttpMethod.POST,
      resolvedPath: '/api/v1/syncnotes/materials/import',
      status: 202,
      durationMs: 31,
      data: {
        operationId: 'op-sync-1',
        status: 'queued',
        statusUrl: '/api/v1/syncnotes/operations/op-sync-1',
        materialId: 'mat-sync-1',
        expiresAt: expiresAt.toISOString(),
      },
    });

    const persistedRecord: ImportReferenceRecord = {
      id: importId,
      ownerId: OWNER_ID,
      conversationId: CONVERSATION_ID,
      documentId,
      documentName: 'apuntes-nube.pdf',
      service: IMPORT_SERVICE_SYNCNOTES,
      operationId: 'op-sync-1',
      statusUrl: '/api/v1/syncnotes/operations/op-sync-1',
      materialId: 'mat-sync-1',
      status: NotesImportStatus.QUEUED,
      errorCode: null,
      errorMessage: null,
      expiresAt,
      createdAt: now,
      updatedAt: now,
    };
    createImportReferenceMock.mockResolvedValue(persistedRecord);

    const result = await useCase.createNotesImport({
      conversationId: CONVERSATION_ID,
      user: OWNER_USER,
      documentId,
      subjectId: 'INF-101',
      periodId: '2026-1',
    });

    expect(getDocumentMetadataMock).toHaveBeenCalledWith(documentId, OWNER_ID);
    expect(g1ExecuteMock).toHaveBeenCalledWith({
      operationId: G1OperationId.SYNCNOTES_INCORPORAR_MATERIAL,
      callerContext: G1CallerContext.PLATFORM_INTERNAL,
      user: OWNER_USER,
      idempotencyKey: expect.stringMatching(/^[0-9a-f-]{36}$/i),
      input: {
        body: {
          documentId,
          subjectId: 'INF-101',
          periodId: '2026-1',
          purpose: 'study',
          fileName: 'apuntes-nube.pdf',
          fileSize: 4_096,
          mediaType: 'application/pdf',
          extension: '.pdf',
        },
      },
    });
    expect(createImportReferenceMock).toHaveBeenCalledWith(
      expect.objectContaining({
        ownerId: OWNER_ID,
        conversationId: CONVERSATION_ID,
        documentId,
        documentName: 'apuntes-nube.pdf',
        service: IMPORT_SERVICE_SYNCNOTES,
        operationId: 'op-sync-1',
        status: NotesImportStatus.QUEUED,
      }),
    );
    expect(result).toEqual({
      importId,
      documentId,
      documentName: 'apuntes-nube.pdf',
      operationId: 'op-sync-1',
      statusUrl: '/api/v1/syncnotes/operations/op-sync-1',
      materialId: 'mat-sync-1',
      status: NotesImportStatus.QUEUED,
      errorCode: null,
      errorMessage: null,
      expiresAt,
      createdAt: now,
      updatedAt: now,
    });
  });

  it('should not call G1 or persist ImportReference when document is foreign or expired', async () => {
    const now = new Date('2026-12-28T16:00:00.000Z');
    getConversationWithMessagesMock.mockResolvedValue({
      id: CONVERSATION_ID,
      ownerId: OWNER_ID,
      title: 'Importaciones',
      createdAt: now,
      updatedAt: now,
      messages: [],
    });
    getDocumentMetadataMock.mockRejectedValue(
      new NotFoundException({
        code: DocumentErrorCode.DOCUMENT_NOT_FOUND,
        message: 'Document was not found.',
      }),
    );

    await expect(
      useCase.createNotesImport({
        conversationId: CONVERSATION_ID,
        user: OWNER_USER,
        documentId: '550e8400-e29b-41d4-a716-446655440099',
        subjectId: 'INF-101',
        periodId: '2026-1',
      }),
    ).rejects.toThrow(NotFoundException);

    expect(g1ExecuteMock).not.toHaveBeenCalled();
    expect(createImportReferenceMock).not.toHaveBeenCalled();
  });

  it('should refresh import status using only syncnotes_consultar_operacion and persist failure details', async () => {
    const importId = '8a1c3f40-51a4-4f6a-8c3e-6b4e93db1a22';
    const now = new Date('2026-12-28T16:00:00.000Z');
    const updatedAt = new Date('2026-12-28T16:01:00.000Z');

    getConversationWithMessagesMock.mockResolvedValue({
      id: CONVERSATION_ID,
      ownerId: OWNER_ID,
      title: 'Importaciones',
      createdAt: now,
      updatedAt: now,
      messages: [],
    });

    const existing: ImportReferenceRecord = {
      id: importId,
      ownerId: OWNER_ID,
      conversationId: CONVERSATION_ID,
      documentId: '550e8400-e29b-41d4-a716-446655440001',
      documentName: 'apuntes.pdf',
      service: IMPORT_SERVICE_SYNCNOTES,
      operationId: 'op-sync-1',
      statusUrl: '/api/v1/syncnotes/operations/op-sync-1',
      materialId: 'mat-sync-1',
      status: NotesImportStatus.QUEUED,
      errorCode: null,
      errorMessage: null,
      expiresAt: null,
      createdAt: now,
      updatedAt: now,
    };
    findImportReferenceByIdMock.mockResolvedValue(existing);

    g1ExecuteMock.mockResolvedValue({
      operationId: G1OperationId.SYNCNOTES_CONSULTAR_OPERACION,
      service: DelegatedAudience.SYNCNOTES,
      method: G1HttpMethod.GET,
      resolvedPath: '/api/v1/syncnotes/operations/op-sync-1',
      status: 200,
      durationMs: 14,
      data: {
        operationId: 'op-sync-1',
        status: 'failed',
        statusUrl: '/api/v1/syncnotes/operations/op-sync-1',
        materialId: 'mat-sync-1',
        error: {
          code: 'INGESTION_FAILED',
          message: 'No se pudo extraer texto del PDF.',
        },
      },
    });

    updateImportReferenceStatusMock.mockResolvedValue({
      ...existing,
      status: NotesImportStatus.FAILED,
      errorCode: 'INGESTION_FAILED',
      errorMessage: 'No se pudo extraer texto del PDF.',
      updatedAt,
    });

    const result = await useCase.refreshNotesImportStatus({
      conversationId: CONVERSATION_ID,
      importId,
      user: OWNER_USER,
    });

    expect(g1ExecuteMock).toHaveBeenCalledWith({
      operationId: G1OperationId.SYNCNOTES_CONSULTAR_OPERACION,
      callerContext: G1CallerContext.PLATFORM_INTERNAL,
      user: OWNER_USER,
      input: {
        pathParams: {
          operationId: 'op-sync-1',
        },
      },
    });
    expect(result.status).toBe(NotesImportStatus.FAILED);
    expect(result.errorCode).toBe('INGESTION_FAILED');
    expect(result.errorMessage).toBe('No se pudo extraer texto del PDF.');
  });

  it('should return existing import reference for this user when operationId already exists', async () => {
    const documentId = '550e8400-e29b-41d4-a716-446655440001';
    const importId = '8a1c3f40-51a4-4f6a-8c3e-6b4e93db1a22';
    const now = new Date('2026-12-28T16:00:00.000Z');
    const updatedAt = new Date('2026-12-28T16:05:00.000Z');

    getConversationWithMessagesMock.mockResolvedValue({
      id: CONVERSATION_ID,
      ownerId: OWNER_ID,
      title: 'Importaciones',
      createdAt: now,
      updatedAt: now,
      messages: [],
    });
    getDocumentMetadataMock.mockResolvedValue({
      documentId,
      fileName: 'apuntes-nube.pdf',
      mediaType: 'application/pdf',
      extension: '.pdf',
      sizeBytes: 4_096,
      checksumSha256: 'a'.repeat(64),
      purpose: 'academic_notes',
      createdAt: now,
      expiresAt: null,
    });
    g1ExecuteMock.mockResolvedValue({
      operationId: G1OperationId.SYNCNOTES_INCORPORAR_MATERIAL,
      service: DelegatedAudience.SYNCNOTES,
      method: G1HttpMethod.POST,
      resolvedPath: '/api/v1/syncnotes/materials/import',
      status: 200,
      durationMs: 25,
      data: {
        operationId: 'op-sync-existing',
        status: 'queued',
        statusUrl: '/api/v1/syncnotes/operations/op-sync-existing',
        materialId: 'mat-sync-existing',
      },
    });
    const existing: ImportReferenceRecord = {
      id: importId,
      ownerId: OWNER_ID,
      conversationId: CONVERSATION_ID,
      documentId,
      documentName: 'apuntes-nube.pdf',
      service: IMPORT_SERVICE_SYNCNOTES,
      operationId: 'op-sync-existing',
      statusUrl: '/api/v1/syncnotes/operations/op-sync-existing',
      materialId: 'mat-sync-existing',
      status: NotesImportStatus.SUCCEEDED,
      errorCode: null,
      errorMessage: null,
      expiresAt: null,
      createdAt: now,
      updatedAt,
    };
    findImportReferenceByOperationIdMock.mockResolvedValue(existing);

    const result = await useCase.createNotesImport({
      conversationId: CONVERSATION_ID,
      user: OWNER_USER,
      documentId,
      subjectId: 'INF-101',
      periodId: '2026-1',
    });

    expect(findImportReferenceByOperationIdMock).toHaveBeenCalledWith('op-sync-existing', OWNER_ID);
    expect(createImportReferenceMock).not.toHaveBeenCalled();
    expect(result).toEqual({
      importId,
      documentId,
      documentName: 'apuntes-nube.pdf',
      operationId: 'op-sync-existing',
      statusUrl: '/api/v1/syncnotes/operations/op-sync-existing',
      materialId: 'mat-sync-existing',
      status: NotesImportStatus.SUCCEEDED,
      errorCode: null,
      errorMessage: null,
      expiresAt: null,
      createdAt: now,
      updatedAt,
    });
  });

  it('should not return another user import reference when operationId belongs to someone else', async () => {
    const documentId = '550e8400-e29b-41d4-a716-446655440001';
    const now = new Date('2026-12-28T16:00:00.000Z');

    getConversationWithMessagesMock.mockResolvedValue({
      id: CONVERSATION_ID,
      ownerId: OWNER_ID,
      title: 'Importaciones',
      createdAt: now,
      updatedAt: now,
      messages: [],
    });
    getDocumentMetadataMock.mockResolvedValue({
      documentId,
      fileName: 'apuntes-nube.pdf',
      mediaType: 'application/pdf',
      extension: '.pdf',
      sizeBytes: 4_096,
      checksumSha256: 'a'.repeat(64),
      purpose: 'academic_notes',
      createdAt: now,
      expiresAt: null,
    });
    g1ExecuteMock.mockResolvedValue({
      operationId: G1OperationId.SYNCNOTES_INCORPORAR_MATERIAL,
      service: DelegatedAudience.SYNCNOTES,
      method: G1HttpMethod.POST,
      resolvedPath: '/api/v1/syncnotes/materials/import',
      status: 200,
      durationMs: 25,
      data: {
        operationId: 'op-sync-other',
        status: 'queued',
        statusUrl: '/api/v1/syncnotes/operations/op-sync-other',
        materialId: 'mat-sync-other',
      },
    });
    findImportReferenceByOperationIdMock.mockResolvedValue(null);
    createImportReferenceMock.mockRejectedValue(new Error('Unique constraint failed'));

    await expect(
      useCase.createNotesImport({
        conversationId: CONVERSATION_ID,
        user: OWNER_USER,
        documentId,
        subjectId: 'INF-101',
        periodId: '2026-1',
      }),
    ).rejects.toThrow('Unique constraint failed');

    expect(findImportReferenceByOperationIdMock).toHaveBeenCalledWith('op-sync-other', OWNER_ID);
    expect(createImportReferenceMock).toHaveBeenCalledTimes(1);
  });

  it('should resolve imported documents from other conversations of the same owner when missing in current conversation', async () => {
    const otherConversationId = '3f7f3822-2ce4-4b2c-9881-51a653924c73';
    const userMessage: ConversationMessage = {
      id: '00000000-0000-4000-8000-000000000010',
      conversationId: CONVERSATION_ID,
      role: ChatMessageRole.USER,
      content: 'Resume mis apuntes de cálculo',
      sequence: 1,
      createdAt: new Date('2026-12-30T22:00:00.000Z'),
    };
    const assistantMessage: ConversationMessage = {
      id: '00000000-0000-4000-8000-000000000011',
      conversationId: CONVERSATION_ID,
      role: ChatMessageRole.ASSISTANT,
      content: 'Resumen',
      sequence: 2,
      createdAt: new Date('2026-12-30T22:00:01.000Z'),
    };
    const olderImport: ImportReferenceRecord = {
      id: 'imp-old',
      ownerId: OWNER_ID,
      conversationId: otherConversationId,
      documentId: 'doc-old',
      documentName: 'old.pdf',
      service: IMPORT_SERVICE_SYNCNOTES,
      operationId: 'op-old',
      statusUrl: '/ops/old',
      materialId: 'mat-old',
      status: NotesImportStatus.SUCCEEDED,
      errorCode: null,
      errorMessage: null,
      expiresAt: null,
      createdAt: new Date('2026-12-28T10:00:00.000Z'),
      updatedAt: new Date('2026-12-28T10:00:00.000Z'),
    };
    const recentImport: ImportReferenceRecord = {
      id: 'imp-new',
      ownerId: OWNER_ID,
      conversationId: otherConversationId,
      documentId: 'doc-calc',
      documentName: 'calculo.pdf',
      service: IMPORT_SERVICE_SYNCNOTES,
      operationId: 'op-new',
      statusUrl: '/ops/new',
      materialId: 'mat-calc',
      status: NotesImportStatus.SUCCEEDED,
      errorCode: null,
      errorMessage: null,
      expiresAt: null,
      createdAt: new Date('2026-12-30T10:00:00.000Z'),
      updatedAt: new Date('2026-12-30T10:00:00.000Z'),
    };
    addMessageMock.mockResolvedValueOnce(userMessage).mockResolvedValueOnce(assistantMessage);
    getConversationWithMessagesMock.mockResolvedValue({
      id: CONVERSATION_ID,
      ownerId: OWNER_ID,
      title: 'Nueva',
      createdAt: new Date('2026-12-30T22:00:00.000Z'),
      updatedAt: new Date('2026-12-30T22:00:00.000Z'),
      messages: [userMessage],
    });
    listImportReferencesByOwnerMock.mockResolvedValue([recentImport, olderImport]);
    executeTurnMock.mockImplementation(async (turnInput) => {
      const resolvedLatest = await turnInput.resolveImportedDocument?.();
      const resolvedById = await turnInput.resolveImportedDocument?.('doc-old');
      expect(resolvedLatest).toEqual({
        importId: 'imp-new',
        documentId: 'doc-calc',
        documentName: 'calculo.pdf',
        materialId: 'mat-calc',
        status: NotesImportStatus.SUCCEEDED,
      });
      expect(resolvedById).toEqual({
        importId: 'imp-old',
        documentId: 'doc-old',
        documentName: 'old.pdf',
        materialId: 'mat-old',
        status: NotesImportStatus.SUCCEEDED,
      });
      return {
        run: {
          id: RUN_ID,
          conversationId: CONVERSATION_ID,
          status: AgentRunStatus.SUCCEEDED,
          startedAt: new Date(),
          finishedAt: new Date(),
          errorCode: null,
          createdAt: new Date(),
        },
        assistantMessage,
        model: 'gemini-3.5-flash-lite',
      };
    });

    await useCase.sendMessage({
      conversationId: CONVERSATION_ID,
      user: OWNER_USER,
      content: 'Resume mis apuntes de cálculo',
    });

    expect(listImportReferencesByOwnerMock).toHaveBeenCalledWith(OWNER_ID);
  });
});
