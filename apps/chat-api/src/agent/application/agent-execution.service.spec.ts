import { HttpException, HttpStatus } from '@nestjs/common';
import { AGENT_STOPPED_MESSAGE } from '../agent.constants.js';
import { ConfigService } from '@nestjs/config';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { EnvKey } from '../../common/constants/app.constants.js';
import {
  ChatMessageRole,
  ChatUserRole,
  NotesAnswerStatus,
} from '../../conversations/conversations.constants.js';
import type { ConversationMessage } from '../../conversations/domain/conversations.types.js';
import { DelegatedAudience } from '../../auth/domain/delegated-token.types.js';
import type { AuthenticatedUser } from '../../auth/domain/session.types.js';
import type { DocumentsUseCase } from '../../documents/application/documents.use-case.js';
import type { PublicStoredDocument } from '../../documents/domain/documents.types.js';
import type { G1CatalogExecutorService } from '../../g1-catalog/application/g1-catalog-executor.service.js';
import {
  G1CallerContext,
  G1CatalogErrorCode,
  G1HttpMethod,
  G1OperationId,
} from '../../g1-catalog/g1-catalog.constants.js';
import { G1CatalogError } from '../../g1-catalog/domain/g1-operation.types.js';
import type { LlmProviderPort } from '../../providers/application/llm-provider.port.js';
import { LlmProviderError, LlmRole } from '../../providers/domain/llm-provider.types.js';
import { LlmErrorCode, LlmProviderName } from '../../providers/providers.constants.js';
import {
  AGENT_DOCUMENT_READ_FAILURE_MESSAGES,
  AGENT_IMPORT_GUARD_ERROR_MESSAGES,
  AgentDocumentReadFailureCode,
  AgentErrorCode,
  AgentImportGuardErrorCode,
  AgentRunStatus,
  AgentToolResultStatus,
} from '../agent.constants.js';
import type { AgentRunRecord, AssistantMessageMetadata } from '../domain/agent.types.js';
import { AgentExecutionService } from './agent-execution.service.js';
import type { AgentRunsRepositoryPort } from './agent-runs.repository.port.js';

const CONVERSATION_ID = '2f7f3822-2ce4-4b2c-9881-51a653924c72';
const RUN_ID = '91a1c3f4-51a4-4f6a-8c3e-6b4e93db1a22';

const OWNER_USER: AuthenticatedUser = {
  userId: '00000000-0000-4000-8000-000000000001',
  email: 'owner@est.ucab.edu.ve',
  displayName: 'Owner Student',
  role: ChatUserRole.USER,
};

function makeRun(overrides: Partial<AgentRunRecord> = {}): AgentRunRecord {
  return {
    id: RUN_ID,
    conversationId: CONVERSATION_ID,
    status: AgentRunStatus.QUEUED,
    startedAt: null,
    finishedAt: null,
    errorCode: null,
    createdAt: new Date('2026-12-27T15:00:00.000Z'),
    ...overrides,
  };
}

describe('AgentExecutionService', () => {
  let generateResponseMock: ReturnType<typeof vi.fn<LlmProviderPort['generateResponse']>>;
  let g1ExecuteMock: ReturnType<typeof vi.fn<G1CatalogExecutorService['execute']>>;
  let getDocumentMetadataMock: ReturnType<typeof vi.fn<DocumentsUseCase['getDocumentMetadata']>>;
  let createRunMock: ReturnType<typeof vi.fn<AgentRunsRepositoryPort['createRun']>>;
  let markRunningMock: ReturnType<typeof vi.fn<AgentRunsRepositoryPort['markRunning']>>;
  let markSucceededMock: ReturnType<typeof vi.fn<AgentRunsRepositoryPort['markSucceeded']>>;
  let markFailedMock: ReturnType<typeof vi.fn<AgentRunsRepositoryPort['markFailed']>>;
  let markCancelledMock: ReturnType<typeof vi.fn<AgentRunsRepositoryPort['markCancelled']>>;
  let listRunsMock: ReturnType<typeof vi.fn<AgentRunsRepositoryPort['listRunsByConversation']>>;
  let recordToolCallMock: ReturnType<typeof vi.fn<AgentRunsRepositoryPort['recordToolCall']>>;
  let service: AgentExecutionService;

  beforeEach(() => {
    generateResponseMock = vi.fn<LlmProviderPort['generateResponse']>();
    g1ExecuteMock = vi.fn<G1CatalogExecutorService['execute']>();
    getDocumentMetadataMock = vi.fn<DocumentsUseCase['getDocumentMetadata']>();
    createRunMock = vi.fn<AgentRunsRepositoryPort['createRun']>().mockResolvedValue(makeRun());
    markRunningMock = vi
      .fn<AgentRunsRepositoryPort['markRunning']>()
      .mockImplementation(async (runId, startedAt) =>
        makeRun({ id: runId, status: AgentRunStatus.RUNNING, startedAt }),
      );
    markSucceededMock = vi
      .fn<AgentRunsRepositoryPort['markSucceeded']>()
      .mockImplementation(async (runId, finishedAt) =>
        makeRun({
          id: runId,
          status: AgentRunStatus.SUCCEEDED,
          startedAt: new Date('2026-12-27T15:00:00.100Z'),
          finishedAt,
        }),
      );
    markFailedMock = vi
      .fn<AgentRunsRepositoryPort['markFailed']>()
      .mockImplementation(async (runId, finishedAt, errorCode) =>
        makeRun({
          id: runId,
          status: AgentRunStatus.FAILED,
          startedAt: new Date('2026-12-27T15:00:00.100Z'),
          finishedAt,
          errorCode,
        }),
      );
    markCancelledMock = vi
      .fn<AgentRunsRepositoryPort['markCancelled']>()
      .mockImplementation(async (runId, finishedAt) =>
        makeRun({ id: runId, status: AgentRunStatus.CANCELLED, finishedAt }),
      );
    listRunsMock = vi.fn<AgentRunsRepositoryPort['listRunsByConversation']>().mockResolvedValue([]);
    recordToolCallMock = vi
      .fn<AgentRunsRepositoryPort['recordToolCall']>()
      .mockResolvedValue(undefined);

    const llmProvider: LlmProviderPort = {
      providerName: LlmProviderName.GEMINI,
      isConfigured: () => true,
      generateResponse: generateResponseMock,
    };

    const runsRepository: AgentRunsRepositoryPort = {
      createRun: createRunMock,
      markRunning: markRunningMock,
      markSucceeded: markSucceededMock,
      markFailed: markFailedMock,
      markCancelled: markCancelledMock,
      listRunsByConversation: listRunsMock,
      recordToolCall: recordToolCallMock,
    };

    const configService = new ConfigService({
      [EnvKey.GEMINI_MAX_CONTEXT_MESSAGES]: 10,
      [EnvKey.GEMINI_MAX_CONTEXT_CHARS]: 4000,
      [EnvKey.GEMINI_TIMEOUT_MS]: 10_000,
      [EnvKey.GEMINI_MAX_STEPS]: 3,
      [EnvKey.GEMINI_MAX_OUTPUT_TOKENS]: 512,
    });

    const g1CatalogExecutor = {
      execute: g1ExecuteMock,
    } as unknown as G1CatalogExecutorService;
    const documentsUseCase = {
      getDocumentMetadata: getDocumentMetadataMock,
    } as unknown as DocumentsUseCase;

    service = new AgentExecutionService(
      llmProvider,
      runsRepository,
      configService,
      g1CatalogExecutor,
      documentsUseCase,
    );
  });

  it.each([
    { written: 'Serverless es', saved: 'Serverless es' },
    { written: '', saved: AGENT_STOPPED_MESSAGE },
  ])('should keep "$saved" as the reply when the student stops', async ({ written, saved }) => {
    const stop = new AbortController();
    generateResponseMock.mockImplementation(async ({ onTextDelta, signal }) => {
      if (written) {
        onTextDelta?.(written);
      }
      stop.abort();
      signal?.throwIfAborted();
      throw new Error('The request was not cancelled.');
    });
    const persistAssistantMessage = vi.fn().mockResolvedValue({ content: saved });

    const result = await service.executeTurn({
      signal: stop.signal,
      onProgress: vi.fn(),
      conversationId: CONVERSATION_ID,
      user: OWNER_USER,
      history: [],
      persistAssistantMessage,
    });

    expect(persistAssistantMessage).toHaveBeenCalledExactlyOnceWith(saved);
    expect(result.run.status).toBe(AgentRunStatus.CANCELLED);
    expect(markFailedMock).not.toHaveBeenCalled();
  });

  it('should persist QUEUED -> RUNNING -> SUCCEEDED transitions and assistant message on success', async () => {
    generateResponseMock.mockResolvedValue({
      text: 'Respuesta de prueba de Gemini',
      model: 'gemini-3.5-flash-lite',
    });

    const userMessage: ConversationMessage = {
      id: '00000000-0000-4000-8000-000000000010',
      conversationId: CONVERSATION_ID,
      role: ChatMessageRole.USER,
      content: 'Hola AURA',
      sequence: 1,
      createdAt: new Date('2026-12-27T15:00:00.000Z'),
    };
    const assistantMessage: ConversationMessage = {
      id: '00000000-0000-4000-8000-000000000011',
      conversationId: CONVERSATION_ID,
      role: ChatMessageRole.ASSISTANT,
      content: 'Respuesta de prueba de Gemini',
      sequence: 2,
      createdAt: new Date('2026-12-27T15:00:01.000Z'),
    };
    const persistAssistantMessage = vi.fn().mockResolvedValue(assistantMessage);

    const result = await service.executeTurn({
      conversationId: CONVERSATION_ID,
      user: OWNER_USER,
      history: [userMessage],
      persistAssistantMessage,
    });

    expect(createRunMock).toHaveBeenCalledWith(CONVERSATION_ID);
    expect(markRunningMock).toHaveBeenCalledWith(RUN_ID, expect.any(Date));
    expect(persistAssistantMessage).toHaveBeenCalledWith('Respuesta de prueba de Gemini');
    expect(markSucceededMock).toHaveBeenCalledWith(RUN_ID, expect.any(Date));
    expect(markFailedMock).not.toHaveBeenCalled();
    expect(result.run.status).toBe(AgentRunStatus.SUCCEEDED);
    expect(result.assistantMessage).toEqual(assistantMessage);
    expect(result.model).toBe('gemini-3.5-flash-lite');
  });

  it('should expose safe G1 tools and persist citations captured from consult notes tool results', async () => {
    const userMessage: ConversationMessage = {
      id: '00000000-0000-4000-8000-000000000010',
      conversationId: CONVERSATION_ID,
      role: ChatMessageRole.USER,
      content: '¿Qué es serverless?',
      sequence: 1,
      createdAt: new Date('2026-12-27T15:00:00.000Z'),
    };
    const assistantMessage: ConversationMessage = {
      id: '00000000-0000-4000-8000-000000000011',
      conversationId: CONVERSATION_ID,
      role: ChatMessageRole.ASSISTANT,
      content: 'Según tus apuntes, serverless delega la gestión de servidores.',
      sequence: 2,
      citations: [],
      limitations: [],
      answerStatus: NotesAnswerStatus.ANSWERED,
      createdAt: new Date('2026-12-27T15:00:01.000Z'),
    };
    generateResponseMock
      .mockResolvedValueOnce({
        text: '',
        model: 'gemini-3.5-flash-lite',
        toolCalls: [
          {
            name: G1OperationId.SYNCNOTES_CONSULTAR_APUNTES,
            arguments: { question: '¿Qué es serverless?' },
          },
        ],
      })
      .mockResolvedValueOnce({
        text: 'Según tus apuntes, serverless delega la gestión de servidores.',
        model: 'gemini-3.5-flash-lite',
      });
    g1ExecuteMock.mockResolvedValue({
      operationId: G1OperationId.SYNCNOTES_CONSULTAR_APUNTES,
      service: DelegatedAudience.SYNCNOTES,
      method: G1HttpMethod.POST,
      resolvedPath: '/api/v1/syncnotes/consultas',
      status: 200,
      durationMs: 12,
      data: {
        answerStatus: NotesAnswerStatus.ANSWERED,
        answer: 'Serverless delega la gestión de servidores.',
        citations: [
          {
            materialId: 'mat-1',
            title: 'Apuntes Nube',
            locator: 'página 3',
            excerpt: 'Serverless delega la gestión de servidores.',
            url: 'javascript:alert(1)',
            authorizationToken: 'must-not-leak',
          },
        ],
        limitations: ['Solo se evaluaron apuntes propios.'],
      },
    });
    const recentDocument: PublicStoredDocument = {
      documentId: 'doc-apuntes-01',
      fileName: 'Apuntes Nube.pdf',
      mediaType: 'application/pdf',
      extension: '.pdf',
      sizeBytes: 2048,
      checksumSha256: 'a'.repeat(64),
      purpose: 'academic_notes',
      createdAt: new Date('2026-12-27T14:00:00.000Z'),
      expiresAt: new Date('2027-01-26T14:00:00.000Z'),
    };
    const persistAssistantMessage = vi.fn().mockResolvedValue(assistantMessage);

    const result = await service.executeTurn({
      conversationId: CONVERSATION_ID,
      user: OWNER_USER,
      history: [userMessage],
      recentDocuments: [recentDocument],
      persistAssistantMessage,
    });

    expect(generateResponseMock).toHaveBeenCalledTimes(2);
    const firstInput = generateResponseMock.mock.calls[0][0];
    const toolNames = (firstInput.tools ?? []).map((tool) => tool.name);
    expect(toolNames).toEqual(
      expect.arrayContaining([
        G1OperationId.SYNCACADEMIA_CONSULTAR_RECURSOS,
        G1OperationId.SYNCNOTES_LISTAR_MATERIALES,
        G1OperationId.SYNCNOTES_CONSULTAR_MATERIAL,
        G1OperationId.SYNCNOTES_CONSULTAR_APUNTES,
      ]),
    );
    expect(toolNames).not.toContain(G1OperationId.SYNCNOTES_INCORPORAR_MATERIAL);
    expect(toolNames).not.toContain(G1OperationId.SYNCNOTES_RETIRAR_MATERIAL);
    const readTool = (firstInput.tools ?? []).find(
      (tool) => tool.name === G1OperationId.SYNCNOTES_CONSULTAR_MATERIAL,
    );
    const consultTool = (firstInput.tools ?? []).find(
      (tool) => tool.name === G1OperationId.SYNCNOTES_CONSULTAR_APUNTES,
    );
    expect(readTool?.parameters).not.toHaveProperty('properties.materialId');
    expect(consultTool?.parameters).not.toHaveProperty('properties.materialId');
    expect(firstInput.systemPrompt).toContain('doc-apuntes-01');
    expect(firstInput.systemPrompt).toContain('Apuntes Nube.pdf');
    expect(firstInput.systemPrompt).toContain('No pidas ni proporciones materialId');

    expect(g1ExecuteMock).toHaveBeenCalledWith({
      operationId: G1OperationId.SYNCNOTES_CONSULTAR_APUNTES,
      callerContext: G1CallerContext.AGENT,
      user: OWNER_USER,
      input: { body: { question: '¿Qué es serverless?' } },
    });
    expect(recordToolCallMock).toHaveBeenCalledWith({
      agentRunId: RUN_ID,
      toolName: G1OperationId.SYNCNOTES_CONSULTAR_APUNTES,
      documentId: null,
      materialId: null,
      resultStatus: AgentToolResultStatus.SUCCEEDED,
      errorCode: null,
      durationMs: expect.any(Number),
    });

    const secondInput = generateResponseMock.mock.calls[1][0];
    expect(secondInput.messages.at(-1)).toMatchObject({
      role: LlmRole.TOOL,
      toolResult: {
        name: G1OperationId.SYNCNOTES_CONSULTAR_APUNTES,
        result: {
          answerStatus: NotesAnswerStatus.ANSWERED,
          answer: 'Serverless delega la gestión de servidores.',
          citations: [
            expect.objectContaining({
              materialId: 'mat-1',
              title: 'Apuntes Nube',
              locator: 'página 3',
            }),
          ],
          limitations: ['Solo se evaluaron apuntes propios.'],
        },
      },
    });

    expect(persistAssistantMessage).toHaveBeenCalledWith(
      'Según tus apuntes, serverless delega la gestión de servidores.',
      {
        answerStatus: NotesAnswerStatus.ANSWERED,
        citations: [
          expect.objectContaining({
            materialId: 'mat-1',
            title: 'Apuntes Nube',
            locator: 'página 3',
            excerpt: 'Serverless delega la gestión de servidores.',
          }),
        ],
        limitations: ['Solo se evaluaron apuntes propios.'],
      },
    );
    const persistedMetadata = persistAssistantMessage.mock.calls[0]?.[1] as
      AssistantMessageMetadata | undefined;
    expect(persistedMetadata?.citations?.[0]).not.toHaveProperty('url');
    expect(persistedMetadata?.citations?.[0]).not.toHaveProperty('authorizationToken');
    expect(result.run.status).toBe(AgentRunStatus.SUCCEEDED);
  });

  it('should fail with AGENT_MAX_STEPS_EXCEEDED when tool calls exhaust maxSteps', async () => {
    generateResponseMock.mockResolvedValue({
      text: '',
      model: 'gemini-3.5-flash-lite',
      toolCalls: [
        {
          name: G1OperationId.SYNCACADEMIA_CONSULTAR_RECURSOS,
          arguments: {},
        },
      ],
    });
    g1ExecuteMock.mockResolvedValue({
      operationId: G1OperationId.SYNCACADEMIA_CONSULTAR_RECURSOS,
      service: DelegatedAudience.SYNCACADEMIA,
      method: G1HttpMethod.GET,
      resolvedPath: '/api/v1/syncacademia/recursos',
      status: 200,
      durationMs: 8,
      data: {
        data: { items: [], page: { nextCursor: null } },
        meta: {
          requestId: 'req-1',
          generatedAt: '2026-12-27T15:00:00.000Z',
          completeness: 'complete',
          warnings: [],
          missingFields: [],
        },
      },
    });
    const persistAssistantMessage = vi.fn();

    try {
      await service.executeTurn({
        conversationId: CONVERSATION_ID,
        user: OWNER_USER,
        history: [
          {
            id: '00000000-0000-4000-8000-000000000010',
            conversationId: CONVERSATION_ID,
            role: ChatMessageRole.USER,
            content: 'Busca laboratorios',
            sequence: 1,
            createdAt: new Date('2026-12-27T15:00:00.000Z'),
          },
        ],
        persistAssistantMessage,
      });
      expect.unreachable('Expected HttpException to be thrown');
    } catch (error) {
      expect(error).toBeInstanceOf(HttpException);
      const httpError = error as HttpException;
      expect(httpError.getStatus()).toBe(HttpStatus.UNPROCESSABLE_ENTITY);
      expect(httpError.getResponse()).toMatchObject({
        code: AgentErrorCode.AGENT_MAX_STEPS_EXCEEDED,
        details: { agentRunId: RUN_ID },
      });
    }

    expect(generateResponseMock).toHaveBeenCalledTimes(3);
    expect(persistAssistantMessage).not.toHaveBeenCalled();
    expect(markFailedMock).toHaveBeenCalledWith(
      RUN_ID,
      expect.any(Date),
      AgentErrorCode.AGENT_MAX_STEPS_EXCEEDED,
    );
    expect(markSucceededMock).not.toHaveBeenCalled();
  });

  it('should mark run FAILED with LLM_QUOTA_EXCEEDED and throw explicit 429 error on quota exhaustion', async () => {
    generateResponseMock.mockRejectedValue(new LlmProviderError(LlmErrorCode.LLM_QUOTA_EXCEEDED));
    const persistAssistantMessage = vi.fn();

    try {
      await service.executeTurn({
        conversationId: CONVERSATION_ID,
        user: OWNER_USER,
        history: [
          {
            id: '00000000-0000-4000-8000-000000000010',
            conversationId: CONVERSATION_ID,
            role: ChatMessageRole.USER,
            content: 'Hola AURA',
            sequence: 1,
            createdAt: new Date('2026-12-27T15:00:00.000Z'),
          },
        ],
        persistAssistantMessage,
      });
      expect.unreachable('Expected HttpException to be thrown');
    } catch (error) {
      expect(error).toBeInstanceOf(HttpException);
      const httpError = error as HttpException;
      expect(httpError.getStatus()).toBe(HttpStatus.TOO_MANY_REQUESTS);
      expect(httpError.getResponse()).toMatchObject({
        code: LlmErrorCode.LLM_QUOTA_EXCEEDED,
        details: { agentRunId: RUN_ID },
      });
    }

    expect(persistAssistantMessage).not.toHaveBeenCalled();
    expect(markFailedMock).toHaveBeenCalledWith(
      RUN_ID,
      expect.any(Date),
      LlmErrorCode.LLM_QUOTA_EXCEEDED,
    );
    expect(markSucceededMock).not.toHaveBeenCalled();
  });

  it('should override a history-based reply with an honest insufficient-evidence answer after MATERIAL_NOT_FOUND', async () => {
    const userMessage: ConversationMessage = {
      id: '00000000-0000-4000-8000-000000000010',
      conversationId: CONVERSATION_ID,
      role: ChatMessageRole.USER,
      content: 'quiero repasar lo que anoté en ese documento',
      sequence: 3,
      createdAt: new Date('2026-12-27T15:00:00.000Z'),
    };
    const assistantMessage: ConversationMessage = {
      id: '00000000-0000-4000-8000-000000000011',
      conversationId: CONVERSATION_ID,
      role: ChatMessageRole.ASSISTANT,
      content: 'Contenido honesto',
      sequence: 4,
      createdAt: new Date('2026-12-27T15:00:01.000Z'),
    };
    generateResponseMock
      .mockResolvedValueOnce({
        text: '',
        model: 'gemini-3.5-flash-lite',
        toolCalls: [
          {
            name: G1OperationId.SYNCNOTES_CONSULTAR_MATERIAL,
            arguments: {},
          },
        ],
      })
      .mockResolvedValueOnce({
        text: 'Basándome en el historial, el documento dice que es un apunte de prueba.',
        model: 'gemini-3.5-flash-lite',
      });
    g1ExecuteMock.mockRejectedValue(
      new G1CatalogError(G1CatalogErrorCode.G1_UPSTREAM_ERROR, {
        httpStatus: 404,
        details: { upstreamStatus: 404, upstreamCode: 'MATERIAL_NOT_FOUND' },
      }),
    );
    const resolveImportedDocument = vi.fn().mockResolvedValue({
      importId: 'import-1',
      documentId: 'doc-1',
      documentName: 'Juan_Perez_apuntes_calculo.pdf',
      materialId: 'mat-missing',
      status: 'succeeded',
    });
    const persistAssistantMessage = vi.fn().mockResolvedValue(assistantMessage);

    const result = await service.executeTurn({
      conversationId: CONVERSATION_ID,
      user: OWNER_USER,
      history: [userMessage],
      importedDocuments: [
        {
          documentId: 'doc-1',
          documentName: 'Juan_Perez_apuntes_calculo.pdf',
          status: 'succeeded',
        },
      ],
      resolveImportedDocument,
      persistAssistantMessage,
    });

    expect(resolveImportedDocument).toHaveBeenCalledTimes(2);
    expect(recordToolCallMock).toHaveBeenCalledWith({
      agentRunId: RUN_ID,
      toolName: G1OperationId.SYNCNOTES_CONSULTAR_MATERIAL,
      documentId: 'doc-1',
      materialId: 'mat-missing',
      resultStatus: AgentToolResultStatus.FAILED,
      errorCode: AgentDocumentReadFailureCode.MATERIAL_NOT_FOUND,
      durationMs: expect.any(Number),
    });
    expect(persistAssistantMessage).toHaveBeenCalledWith(
      AGENT_DOCUMENT_READ_FAILURE_MESSAGES[AgentDocumentReadFailureCode.MATERIAL_NOT_FOUND],
      {
        answerStatus: NotesAnswerStatus.INSUFFICIENT_EVIDENCE,
        citations: [],
        limitations: [
          'No se pudo recuperar el contenido del documento seleccionado desde SyncNotes.',
        ],
      },
    );
    expect(persistAssistantMessage).not.toHaveBeenCalledWith(
      expect.stringContaining('Basándome en el historial'),
    );
    expect(result.run.status).toBe(AgentRunStatus.SUCCEEDED);
  });

  it('should include academic resource source/validity rules in systemPrompt and pass source, requiresOnSiteConfirmation, and meta.warnings to the model', async () => {
    const userMessage: ConversationMessage = {
      id: '00000000-0000-4000-8000-000000000010',
      conversationId: CONVERSATION_ID,
      role: ChatMessageRole.USER,
      content: '¿Qué laboratorios hay disponibles y de dónde sale la información?',
      sequence: 1,
      createdAt: new Date('2026-12-29T18:00:00.000Z'),
    };
    const assistantMessage: ConversationMessage = {
      id: '00000000-0000-4000-8000-000000000011',
      conversationId: CONVERSATION_ID,
      role: ChatMessageRole.ASSISTANT,
      content:
        'Laboratorio de Computación 1. Fuente: Guía referencial de laboratorios (fixture), referencia del proyecto, vigencia 2026-01-01 a 2026-12-31. Confirma presencialmente.',
      sequence: 2,
      createdAt: new Date('2026-12-29T18:00:01.000Z'),
    };
    const resourcesEnvelope = {
      data: {
        items: [
          {
            resourceId: '00000000-0000-4000-8000-000000000108',
            kind: 'laboratory',
            name: 'Laboratorio de Computación 1',
            campus: 'Guayana',
            location: 'Módulo B, Piso 1',
            capabilities: ['pc_linux'],
            weeklyWindows: [
              {
                dayOfWeek: 2,
                startLocalTime: '14:00',
                endLocalTime: '16:00',
                timeZone: 'America/Caracas',
              },
            ],
            conditions: [],
            requiresOnSiteConfirmation: true,
            knownExceptions: [],
            source: {
              sourceId: '00000000-0000-4000-8000-000000000105',
              title: 'Guía referencial de laboratorios (fixture)',
              documentId: null,
              version: 1,
              reviewedAt: '2026-01-10T14:00:00.000Z',
              validFrom: '2026-01-01',
              validUntil: '2026-12-31',
              validationScope: 'project_review',
            },
          },
        ],
        page: { nextCursor: null },
      },
      meta: {
        requestId: 'req-res-agent-1',
        generatedAt: '2026-12-29T18:00:00.000Z',
        completeness: 'partial',
        warnings: ['UNVERIFIED_SOURCE'],
        missingFields: ['source'],
      },
    };
    generateResponseMock
      .mockResolvedValueOnce({
        text: '',
        model: 'gemini-3.5-flash-lite',
        toolCalls: [
          {
            name: G1OperationId.SYNCACADEMIA_CONSULTAR_RECURSOS,
            arguments: { kind: 'laboratory' },
          },
        ],
      })
      .mockResolvedValueOnce({
        text: assistantMessage.content,
        model: 'gemini-3.5-flash-lite',
      });
    g1ExecuteMock.mockResolvedValue({
      operationId: G1OperationId.SYNCACADEMIA_CONSULTAR_RECURSOS,
      service: DelegatedAudience.SYNCACADEMIA,
      method: G1HttpMethod.GET,
      resolvedPath: '/api/v1/syncacademia/recursos?kind=laboratory',
      status: 200,
      durationMs: 9,
      data: resourcesEnvelope,
    });
    const persistAssistantMessage = vi.fn().mockResolvedValue(assistantMessage);

    const result = await service.executeTurn({
      conversationId: CONVERSATION_ID,
      user: OWNER_USER,
      history: [userMessage],
      persistAssistantMessage,
    });

    const firstInput = generateResponseMock.mock.calls[0][0];
    expect(firstInput.systemPrompt).toContain(
      'You are AURA, the academic assistant for UCAB students.',
    );
    expect(firstInput.systemPrompt).toContain('source.title');
    expect(firstInput.systemPrompt).toContain('project_review');
    expect(firstInput.systemPrompt).toContain('referencia del proyecto');
    expect(firstInput.systemPrompt).toContain('confirmar presencialmente');
    expect(firstInput.systemPrompt).toContain('source.validUntil');
    expect(firstInput.systemPrompt).toContain('syncacademia_consultar_recursos');
    expect(firstInput.systemPrompt).toContain('weeklyWindows');
    expect(firstInput.systemPrompt).toContain('dayOfWeek');
    expect(firstInput.systemPrompt).toContain('horarios semanales orientativos');
    expect(firstInput.systemPrompt).toContain('horarios de clases personales');

    const resourcesTool = (firstInput.tools ?? []).find(
      (tool) => tool.name === G1OperationId.SYNCACADEMIA_CONSULTAR_RECURSOS,
    );
    expect(resourcesTool?.description).toContain('weeklyWindows');
    expect(resourcesTool?.description).toContain('horarios de clases personales');
    expect(resourcesTool?.description).toContain('project_review');
    expect(resourcesTool?.description).toContain('referencia del proyecto');

    const secondInput = generateResponseMock.mock.calls[1][0];
    expect(secondInput.messages.at(-1)).toMatchObject({
      role: LlmRole.TOOL,
      toolResult: {
        name: G1OperationId.SYNCACADEMIA_CONSULTAR_RECURSOS,
        result: {
          data: {
            items: [
              {
                weeklyWindows: [
                  {
                    dayOfWeek: 2,
                    startLocalTime: '14:00',
                    endLocalTime: '16:00',
                    timeZone: 'America/Caracas',
                  },
                ],
                requiresOnSiteConfirmation: true,
                source: {
                  title: 'Guía referencial de laboratorios (fixture)',
                  validFrom: '2026-01-01',
                  validUntil: '2026-12-31',
                  validationScope: 'project_review',
                },
              },
            ],
          },
          meta: {
            warnings: ['UNVERIFIED_SOURCE'],
          },
        },
      },
    });
    expect(recordToolCallMock).toHaveBeenCalledWith({
      agentRunId: RUN_ID,
      toolName: G1OperationId.SYNCACADEMIA_CONSULTAR_RECURSOS,
      documentId: null,
      materialId: null,
      resultStatus: AgentToolResultStatus.SUCCEEDED,
      errorCode: null,
      durationMs: expect.any(Number),
    });
    expect(result.run.status).toBe(AgentRunStatus.SUCCEEDED);
  });

  it('Criterio 4 (PDF): should persist only citations from the chosen PDF document with page locator when summarizing via syncnotes_consultar_material', async () => {
    const userMessage: ConversationMessage = {
      id: '00000000-0000-4000-8000-000000000020',
      conversationId: CONVERSATION_ID,
      role: ChatMessageRole.USER,
      content: 'Resume mis apuntes de cálculo del PDF',
      sequence: 1,
      createdAt: new Date('2026-12-30T04:00:00.000Z'),
    };
    const summaryText =
      'Resumen de tus apuntes de cálculo (PDF): la derivada mide la razón de cambio instantánea y se calcula con reglas básicas.';
    const assistantMessage: ConversationMessage = {
      id: '00000000-0000-4000-8000-000000000021',
      conversationId: CONVERSATION_ID,
      role: ChatMessageRole.ASSISTANT,
      content: summaryText,
      sequence: 2,
      answerStatus: NotesAnswerStatus.ANSWERED,
      citations: [],
      limitations: [],
      createdAt: new Date('2026-12-30T04:00:01.000Z'),
    };
    generateResponseMock
      .mockResolvedValueOnce({
        text: '',
        model: 'gemini-3.5-flash-lite',
        toolCalls: [
          {
            name: G1OperationId.SYNCNOTES_CONSULTAR_MATERIAL,
            arguments: { documentId: 'doc-pdf-calculo' },
          },
        ],
      })
      .mockResolvedValueOnce({
        text: summaryText,
        model: 'gemini-3.5-flash-lite',
      });
    const resolveImportedDocument = vi.fn().mockImplementation(async (documentId?: string) => {
      if (documentId === 'doc-pdf-calculo') {
        return {
          importId: 'import-pdf-1',
          documentId: 'doc-pdf-calculo',
          documentName: 'Juan_Perez_apuntes_calculo.pdf',
          materialId: 'mat-pdf-calculo',
          status: 'succeeded',
        };
      }
      return {
        importId: 'import-xlsx-1',
        documentId: 'doc-xlsx-calculo',
        documentName: 'Juan_Perez_apuntes_calculo.xlsx',
        materialId: 'mat-xlsx-calculo',
        status: 'succeeded',
      };
    });
    g1ExecuteMock.mockResolvedValue({
      operationId: G1OperationId.SYNCNOTES_CONSULTAR_CONTENIDO,
      service: DelegatedAudience.SYNCNOTES,
      method: G1HttpMethod.GET,
      resolvedPath: '/api/v1/syncnotes/materials/mat-pdf-calculo/content',
      status: 200,
      durationMs: 14,
      data: {
        materialId: 'mat-pdf-calculo',
        title: 'Juan_Perez_apuntes_calculo.pdf',
        subjectId: 'MAT-101',
        periodId: '2026-1',
        blockCount: 2,
        blocks: [
          {
            blockId: 'pdf-block-2',
            ordinal: 1,
            text: 'Reglas básicas de derivación: potencia, producto y cociente.',
            locator: 'página 2',
            versionId: 'ver-pdf-1',
            versionNumber: 1,
          },
          {
            blockId: 'pdf-block-1',
            ordinal: 0,
            text: 'La derivada mide la razón de cambio instantánea de una función.',
            locator: 'página 1',
            versionId: 'ver-pdf-1',
            versionNumber: 1,
          },
        ],
      },
    });
    const persistAssistantMessage = vi.fn().mockResolvedValue(assistantMessage);

    const result = await service.executeTurn({
      conversationId: CONVERSATION_ID,
      user: OWNER_USER,
      history: [userMessage],
      importedDocuments: [
        {
          documentId: 'doc-xlsx-calculo',
          documentName: 'Juan_Perez_apuntes_calculo.xlsx',
          status: 'succeeded',
        },
        {
          documentId: 'doc-pdf-calculo',
          documentName: 'Juan_Perez_apuntes_calculo.pdf',
          status: 'succeeded',
        },
      ],
      resolveImportedDocument,
      persistAssistantMessage,
    });

    expect(resolveImportedDocument).toHaveBeenCalledTimes(1);
    expect(resolveImportedDocument).toHaveBeenCalledWith('doc-pdf-calculo');
    expect(g1ExecuteMock).toHaveBeenCalledTimes(1);
    expect(g1ExecuteMock).toHaveBeenCalledWith({
      operationId: G1OperationId.SYNCNOTES_CONSULTAR_CONTENIDO,
      callerContext: G1CallerContext.PLATFORM_INTERNAL,
      user: OWNER_USER,
      input: { pathParams: { materialId: 'mat-pdf-calculo' } },
    });
    expect(recordToolCallMock).toHaveBeenCalledWith({
      agentRunId: RUN_ID,
      toolName: G1OperationId.SYNCNOTES_CONSULTAR_MATERIAL,
      documentId: 'doc-pdf-calculo',
      materialId: 'mat-pdf-calculo',
      resultStatus: AgentToolResultStatus.SUCCEEDED,
      errorCode: null,
      durationMs: expect.any(Number),
    });
    expect(persistAssistantMessage).toHaveBeenCalledWith(summaryText, {
      answerStatus: NotesAnswerStatus.ANSWERED,
      citations: [
        expect.objectContaining({
          materialId: 'mat-pdf-calculo',
          documentId: 'doc-pdf-calculo',
          blockId: 'pdf-block-1',
          title: 'Juan_Perez_apuntes_calculo.pdf',
          locator: 'página 1',
          excerpt: 'La derivada mide la razón de cambio instantánea de una función.',
        }),
        expect.objectContaining({
          materialId: 'mat-pdf-calculo',
          documentId: 'doc-pdf-calculo',
          blockId: 'pdf-block-2',
          title: 'Juan_Perez_apuntes_calculo.pdf',
          locator: 'página 2',
          excerpt: 'Reglas básicas de derivación: potencia, producto y cociente.',
        }),
      ],
      limitations: [],
    });

    const persistedMetadata = persistAssistantMessage.mock.calls[0]?.[1] as
      AssistantMessageMetadata | undefined;
    expect(persistedMetadata?.citations).toHaveLength(2);
    expect(
      persistedMetadata?.citations?.every(
        (citation) =>
          citation.documentId === 'doc-pdf-calculo' &&
          citation.materialId === 'mat-pdf-calculo' &&
          citation.title === 'Juan_Perez_apuntes_calculo.pdf',
      ),
    ).toBe(true);
    expect(result.run.status).toBe(AgentRunStatus.SUCCEEDED);
  });

  it('Criterio 4 (Excel): should persist only citations from the chosen Excel document with sheet and cells locator when summarizing via syncnotes_consultar_material', async () => {
    const userMessage: ConversationMessage = {
      id: '00000000-0000-4000-8000-000000000030',
      conversationId: CONVERSATION_ID,
      role: ChatMessageRole.USER,
      content: 'Resume mis apuntes de cálculo del Excel',
      sequence: 1,
      createdAt: new Date('2026-12-30T04:05:00.000Z'),
    };
    const summaryText =
      'Resumen de tus apuntes de cálculo (Excel): contiene tabla de derivadas elementales y ejercicios resueltos.';
    const assistantMessage: ConversationMessage = {
      id: '00000000-0000-4000-8000-000000000031',
      conversationId: CONVERSATION_ID,
      role: ChatMessageRole.ASSISTANT,
      content: summaryText,
      sequence: 2,
      answerStatus: NotesAnswerStatus.ANSWERED,
      citations: [],
      limitations: [],
      createdAt: new Date('2026-12-30T04:05:01.000Z'),
    };
    generateResponseMock
      .mockResolvedValueOnce({
        text: '',
        model: 'gemini-3.5-flash-lite',
        toolCalls: [
          {
            name: G1OperationId.SYNCNOTES_CONSULTAR_MATERIAL,
            arguments: { documentId: 'doc-xlsx-calculo' },
          },
        ],
      })
      .mockResolvedValueOnce({
        text: summaryText,
        model: 'gemini-3.5-flash-lite',
      });
    const resolveImportedDocument = vi.fn().mockImplementation(async (documentId?: string) => {
      if (documentId === 'doc-xlsx-calculo') {
        return {
          importId: 'import-xlsx-1',
          documentId: 'doc-xlsx-calculo',
          documentName: 'Juan_Perez_apuntes_calculo.xlsx',
          materialId: 'mat-xlsx-calculo',
          status: 'succeeded',
        };
      }
      return {
        importId: 'import-pdf-1',
        documentId: 'doc-pdf-calculo',
        documentName: 'Juan_Perez_apuntes_calculo.pdf',
        materialId: 'mat-pdf-calculo',
        status: 'succeeded',
      };
    });
    g1ExecuteMock.mockResolvedValue({
      operationId: G1OperationId.SYNCNOTES_CONSULTAR_CONTENIDO,
      service: DelegatedAudience.SYNCNOTES,
      method: G1HttpMethod.GET,
      resolvedPath: '/api/v1/syncnotes/materials/mat-xlsx-calculo/content',
      status: 200,
      durationMs: 15,
      data: {
        materialId: 'mat-xlsx-calculo',
        title: 'Juan_Perez_apuntes_calculo.xlsx',
        subjectId: 'MAT-101',
        periodId: '2026-1',
        blockCount: 2,
        blocks: [
          {
            blockId: 'xlsx-block-1',
            ordinal: 0,
            text: 'Tabla de derivadas elementales y fórmulas aplicadas.',
            locator: 'hoja Derivadas, celdas A1:C6',
            versionId: 'ver-xlsx-1',
            versionNumber: 1,
          },
          {
            blockId: 'xlsx-block-2',
            ordinal: 1,
            text: 'Ejercicios resueltos de regla de la cadena.',
            sourceLocator: { locator: 'hoja Ejercicios, celdas A1:D8' },
            versionId: 'ver-xlsx-1',
            versionNumber: 1,
          },
        ],
      },
    });
    const persistAssistantMessage = vi.fn().mockResolvedValue(assistantMessage);

    const result = await service.executeTurn({
      conversationId: CONVERSATION_ID,
      user: OWNER_USER,
      history: [userMessage],
      importedDocuments: [
        {
          documentId: 'doc-pdf-calculo',
          documentName: 'Juan_Perez_apuntes_calculo.pdf',
          status: 'succeeded',
        },
        {
          documentId: 'doc-xlsx-calculo',
          documentName: 'Juan_Perez_apuntes_calculo.xlsx',
          status: 'succeeded',
        },
      ],
      resolveImportedDocument,
      persistAssistantMessage,
    });

    expect(resolveImportedDocument).toHaveBeenCalledTimes(1);
    expect(resolveImportedDocument).toHaveBeenCalledWith('doc-xlsx-calculo');
    expect(g1ExecuteMock).toHaveBeenCalledTimes(1);
    expect(g1ExecuteMock).toHaveBeenCalledWith({
      operationId: G1OperationId.SYNCNOTES_CONSULTAR_CONTENIDO,
      callerContext: G1CallerContext.PLATFORM_INTERNAL,
      user: OWNER_USER,
      input: { pathParams: { materialId: 'mat-xlsx-calculo' } },
    });
    expect(recordToolCallMock).toHaveBeenCalledWith({
      agentRunId: RUN_ID,
      toolName: G1OperationId.SYNCNOTES_CONSULTAR_MATERIAL,
      documentId: 'doc-xlsx-calculo',
      materialId: 'mat-xlsx-calculo',
      resultStatus: AgentToolResultStatus.SUCCEEDED,
      errorCode: null,
      durationMs: expect.any(Number),
    });
    expect(persistAssistantMessage).toHaveBeenCalledWith(summaryText, {
      answerStatus: NotesAnswerStatus.ANSWERED,
      citations: [
        expect.objectContaining({
          materialId: 'mat-xlsx-calculo',
          documentId: 'doc-xlsx-calculo',
          blockId: 'xlsx-block-1',
          title: 'Juan_Perez_apuntes_calculo.xlsx',
          locator: 'hoja Derivadas, celdas A1:C6',
          excerpt: 'Tabla de derivadas elementales y fórmulas aplicadas.',
        }),
        expect.objectContaining({
          materialId: 'mat-xlsx-calculo',
          documentId: 'doc-xlsx-calculo',
          blockId: 'xlsx-block-2',
          title: 'Juan_Perez_apuntes_calculo.xlsx',
          locator: 'hoja Ejercicios, celdas A1:D8',
          excerpt: 'Ejercicios resueltos de regla de la cadena.',
        }),
      ],
      limitations: [],
    });

    const persistedMetadata = persistAssistantMessage.mock.calls[0]?.[1] as
      AssistantMessageMetadata | undefined;
    expect(persistedMetadata?.citations).toHaveLength(2);
    expect(
      persistedMetadata?.citations?.every(
        (citation) =>
          citation.documentId === 'doc-xlsx-calculo' &&
          citation.materialId === 'mat-xlsx-calculo' &&
          citation.title === 'Juan_Perez_apuntes_calculo.xlsx',
      ),
    ).toBe(true);
    expect(result.run.status).toBe(AgentRunStatus.SUCCEEDED);
  });

  it('should disable tools on the last allowed step and preserve gathered citations', async () => {
    const userMessage: ConversationMessage = {
      id: '00000000-0000-4000-8000-000000000030',
      conversationId: CONVERSATION_ID,
      role: ChatMessageRole.USER,
      content: 'Resume mis apuntes de cálculo y cita de dónde sale cada idea',
      sequence: 1,
      createdAt: new Date('2026-12-30T05:00:00.000Z'),
    };
    const finalSummary = 'Resumen basado en las citas recopiladas.';
    const assistantMessage: ConversationMessage = {
      id: '00000000-0000-4000-8000-000000000031',
      conversationId: CONVERSATION_ID,
      role: ChatMessageRole.ASSISTANT,
      content: finalSummary,
      sequence: 2,
      answerStatus: NotesAnswerStatus.ANSWERED,
      citations: [],
      limitations: [],
      createdAt: new Date('2026-12-30T05:00:01.000Z'),
    };
    generateResponseMock
      .mockResolvedValueOnce({
        text: '',
        model: 'gemini-3.5-flash-lite',
        toolCalls: [
          {
            name: G1OperationId.SYNCNOTES_CONSULTAR_MATERIAL,
            arguments: { documentId: 'invalid-ref' },
          },
        ],
      })
      .mockResolvedValueOnce({
        text: '',
        model: 'gemini-3.5-flash-lite',
        toolCalls: [
          {
            name: G1OperationId.SYNCNOTES_CONSULTAR_APUNTES,
            arguments: { question: 'Resume mis apuntes de cálculo' },
          },
        ],
      })
      .mockResolvedValueOnce({
        text: finalSummary,
        model: 'gemini-3.5-flash-lite',
      });
    g1ExecuteMock.mockResolvedValue({
      operationId: G1OperationId.SYNCNOTES_CONSULTAR_APUNTES,
      service: DelegatedAudience.SYNCNOTES,
      method: G1HttpMethod.POST,
      resolvedPath: '/api/v1/syncnotes/consultas',
      status: 200,
      durationMs: 10,
      data: {
        answerStatus: NotesAnswerStatus.ANSWERED,
        answer: 'La derivada mide la razón de cambio instantánea.',
        citations: [
          {
            materialId: 'mat-calculo-1',
            title: 'Apuntes Cálculo',
            locator: 'página 1',
            excerpt: 'La derivada mide la razón de cambio instantánea.',
          },
        ],
        limitations: [],
      },
    });
    const resolveImportedDocument = vi.fn().mockResolvedValue(null);
    const persistAssistantMessage = vi.fn().mockResolvedValue(assistantMessage);

    const result = await service.executeTurn({
      conversationId: CONVERSATION_ID,
      user: OWNER_USER,
      history: [userMessage],
      resolveImportedDocument,
      persistAssistantMessage,
    });

    expect(generateResponseMock).toHaveBeenCalledTimes(3);
    expect(generateResponseMock.mock.calls[0][0].tools?.length).toBeGreaterThan(0);
    expect(generateResponseMock.mock.calls[1][0].tools?.length).toBeGreaterThan(0);
    expect(generateResponseMock.mock.calls[2][0].tools).toBeUndefined();
    expect(persistAssistantMessage).toHaveBeenCalledWith(finalSummary, {
      answerStatus: NotesAnswerStatus.ANSWERED,
      citations: [
        expect.objectContaining({
          materialId: 'mat-calculo-1',
          title: 'Apuntes Cálculo',
          locator: 'página 1',
        }),
      ],
      limitations: [],
    });
    expect(result.run.status).toBe(AgentRunStatus.SUCCEEDED);
  });

  it('should declare syncnotes_incorporar_material when the student explicitly asks to import a file', async () => {
    const userMessage: ConversationMessage = {
      id: '00000000-0000-4000-8000-000000000040',
      conversationId: CONVERSATION_ID,
      role: ChatMessageRole.USER,
      content: 'Importa este archivo a mis apuntes',
      sequence: 1,
      createdAt: new Date('2026-12-30T06:00:00.000Z'),
    };
    const assistantMessage: ConversationMessage = {
      id: '00000000-0000-4000-8000-000000000041',
      conversationId: CONVERSATION_ID,
      role: ChatMessageRole.ASSISTANT,
      content: 'Listo, dime la materia y el periodo.',
      sequence: 2,
      createdAt: new Date('2026-12-30T06:00:01.000Z'),
    };
    generateResponseMock.mockResolvedValueOnce({
      text: assistantMessage.content,
      model: 'gemini-3.5-flash-lite',
    });
    const persistAssistantMessage = vi.fn().mockResolvedValue(assistantMessage);

    await service.executeTurn({
      conversationId: CONVERSATION_ID,
      user: OWNER_USER,
      history: [userMessage],
      persistAssistantMessage,
    });

    const toolNames = (generateResponseMock.mock.calls[0][0].tools ?? []).map((tool) => tool.name);
    expect(toolNames).toContain(G1OperationId.SYNCNOTES_INCORPORAR_MATERIAL);
  });

  it('should omit and reject syncnotes_incorporar_material when the student asks to summarize notes without import intent', async () => {
    const userMessage: ConversationMessage = {
      id: '00000000-0000-4000-8000-000000000050',
      conversationId: CONVERSATION_ID,
      role: ChatMessageRole.USER,
      content: 'Resume mis apuntes',
      sequence: 1,
      createdAt: new Date('2026-12-30T06:05:00.000Z'),
    };
    const assistantMessage: ConversationMessage = {
      id: '00000000-0000-4000-8000-000000000051',
      conversationId: CONVERSATION_ID,
      role: ChatMessageRole.ASSISTANT,
      content: 'No importé el archivo porque no lo solicitaste.',
      sequence: 2,
      createdAt: new Date('2026-12-30T06:05:01.000Z'),
    };
    generateResponseMock
      .mockResolvedValueOnce({
        text: '',
        model: 'gemini-3.5-flash-lite',
        toolCalls: [
          {
            name: G1OperationId.SYNCNOTES_INCORPORAR_MATERIAL,
            arguments: { documentId: 'doc-1', subjectId: 'INF-101', periodId: '2026-1' },
          },
        ],
      })
      .mockResolvedValueOnce({
        text: assistantMessage.content,
        model: 'gemini-3.5-flash-lite',
      });
    const persistAssistantMessage = vi.fn().mockResolvedValue(assistantMessage);

    await service.executeTurn({
      conversationId: CONVERSATION_ID,
      user: OWNER_USER,
      history: [userMessage],
      persistAssistantMessage,
    });

    const firstToolNames = (generateResponseMock.mock.calls[0][0].tools ?? []).map(
      (tool) => tool.name,
    );
    expect(firstToolNames).not.toContain(G1OperationId.SYNCNOTES_INCORPORAR_MATERIAL);
    expect(getDocumentMetadataMock).not.toHaveBeenCalled();
    expect(g1ExecuteMock).not.toHaveBeenCalled();
    expect(recordToolCallMock).toHaveBeenCalledWith({
      agentRunId: RUN_ID,
      toolName: G1OperationId.SYNCNOTES_INCORPORAR_MATERIAL,
      documentId: null,
      materialId: null,
      resultStatus: AgentToolResultStatus.FAILED,
      errorCode: AgentImportGuardErrorCode.IMPORT_INTENT_REQUIRED,
      durationMs: expect.any(Number),
    });
    expect(generateResponseMock.mock.calls[1][0].messages.at(-1)).toMatchObject({
      role: LlmRole.TOOL,
      toolResult: {
        name: G1OperationId.SYNCNOTES_INCORPORAR_MATERIAL,
        result: {
          error: {
            code: AgentImportGuardErrorCode.IMPORT_INTENT_REQUIRED,
            message:
              AGENT_IMPORT_GUARD_ERROR_MESSAGES[AgentImportGuardErrorCode.IMPORT_INTENT_REQUIRED],
          },
        },
      },
    });
  });

  it('should disable tool calling on the last step and use returned text with citations when toolCalls are still returned', async () => {
    const userMessage: ConversationMessage = {
      id: '00000000-0000-4000-8000-000000000090',
      conversationId: CONVERSATION_ID,
      role: ChatMessageRole.USER,
      content: 'Resume mis apuntes de cálculo',
      sequence: 1,
      createdAt: new Date('2026-12-30T22:00:00.000Z'),
    };
    const finalText = 'Resumen de cálculo basado en la página 1.';
    const assistantMessage: ConversationMessage = {
      id: '00000000-0000-4000-8000-000000000091',
      conversationId: CONVERSATION_ID,
      role: ChatMessageRole.ASSISTANT,
      content: finalText,
      sequence: 2,
      createdAt: new Date('2026-12-30T22:00:01.000Z'),
    };
    generateResponseMock
      .mockResolvedValueOnce({
        text: '',
        model: 'gemini-3.5-flash-lite',
        toolCalls: [
          {
            name: G1OperationId.SYNCNOTES_CONSULTAR_APUNTES,
            arguments: { question: 'Resume cálculo' },
          },
        ],
      })
      .mockResolvedValueOnce({
        text: '',
        model: 'gemini-3.5-flash-lite',
        toolCalls: [
          {
            name: G1OperationId.SYNCNOTES_LISTAR_MATERIALES,
            arguments: {},
          },
        ],
      })
      .mockResolvedValueOnce({
        text: finalText,
        model: 'gemini-3.5-flash-lite',
        toolCalls: [
          {
            name: G1OperationId.SYNCNOTES_LISTAR_MATERIALES,
            arguments: {},
          },
        ],
      });
    g1ExecuteMock
      .mockResolvedValueOnce({
        operationId: G1OperationId.SYNCNOTES_CONSULTAR_APUNTES,
        service: DelegatedAudience.SYNCNOTES,
        method: G1HttpMethod.POST,
        resolvedPath: '/api/v1/syncnotes/consultas',
        status: 200,
        durationMs: 10,
        data: {
          answerStatus: NotesAnswerStatus.ANSWERED,
          answer: 'Derivadas e integrales.',
          citations: [
            {
              materialId: 'mat-calc',
              title: 'Cálculo.pdf',
              locator: 'página 1',
              excerpt: 'Límites',
            },
          ],
          limitations: [],
        },
      })
      .mockResolvedValueOnce({
        operationId: G1OperationId.SYNCNOTES_LISTAR_MATERIALES,
        service: DelegatedAudience.SYNCNOTES,
        method: G1HttpMethod.GET,
        resolvedPath: '/api/v1/syncnotes/materials',
        status: 200,
        durationMs: 8,
        data: { items: [] },
      });
    const persistAssistantMessage = vi.fn().mockResolvedValue(assistantMessage);

    const result = await service.executeTurn({
      conversationId: CONVERSATION_ID,
      user: OWNER_USER,
      history: [userMessage],
      persistAssistantMessage,
    });

    expect(generateResponseMock).toHaveBeenCalledTimes(3);
    expect(generateResponseMock.mock.calls[2]?.[0].disableToolCalling).toBe(true);
    expect(generateResponseMock.mock.calls[2]?.[0].tools).toBeUndefined();
    expect(persistAssistantMessage).toHaveBeenCalledWith(finalText, {
      answerStatus: NotesAnswerStatus.ANSWERED,
      citations: [
        expect.objectContaining({
          materialId: 'mat-calc',
          title: 'Cálculo.pdf',
          locator: 'página 1',
          excerpt: 'Límites',
        }),
      ],
      limitations: [],
    });
    expect(result.run.status).toBe(AgentRunStatus.SUCCEEDED);
  });

  it('should call syncacademia_consultar_agenda with active period and record the call when asked about Monday classes', async () => {
    const userMessage: ConversationMessage = {
      id: '00000000-0000-4000-8000-000000000060',
      conversationId: CONVERSATION_ID,
      role: ChatMessageRole.USER,
      content: 'Que clases tengo el lunes?',
      sequence: 1,
      createdAt: new Date('2026-12-30T15:00:00.000Z'),
    };
    const finalReply = 'El lunes tienes Computacion en la Nube de 08:00 a 10:00 en A-204.';
    const assistantMessage: ConversationMessage = {
      id: '00000000-0000-4000-8000-000000000061',
      conversationId: CONVERSATION_ID,
      role: ChatMessageRole.ASSISTANT,
      content: finalReply,
      sequence: 2,
      createdAt: new Date('2026-12-30T15:00:01.000Z'),
    };
    generateResponseMock
      .mockResolvedValueOnce({
        text: '',
        model: 'gemini-3.5-flash-lite',
        toolCalls: [
          {
            name: G1OperationId.SYNCACADEMIA_CONSULTAR_AGENDA,
            arguments: { from: '2027-01-04', to: '2027-01-04' },
          },
        ],
      })
      .mockResolvedValueOnce({
        text: finalReply,
        model: 'gemini-3.5-flash-lite',
      });
    g1ExecuteMock
      .mockResolvedValueOnce({
        operationId: G1OperationId.SYNCACADEMIA_CONSULTAR_CATALOGO,
        service: DelegatedAudience.SYNCACADEMIA,
        method: G1HttpMethod.GET,
        resolvedPath: '/api/v1/syncacademia/catalogo',
        status: 200,
        durationMs: 5,
        data: {
          data: {
            periods: [{ periodId: 'period-2026-1', name: '2026-1', status: 'ACTIVE' }],
            subjects: [],
          },
        },
      })
      .mockResolvedValueOnce({
        operationId: G1OperationId.SYNCACADEMIA_CONSULTAR_AGENDA,
        service: DelegatedAudience.SYNCACADEMIA,
        method: G1HttpMethod.GET,
        resolvedPath: '/api/v1/syncacademia/agenda',
        status: 200,
        durationMs: 8,
        data: {
          data: {
            periodId: 'period-2026-1',
            classes: [
              {
                classId: 'cls-1',
                subjectId: 'INF-101',
                title: 'Computacion en la Nube',
                startAt: '2027-01-04T08:00:00-04:00',
                endAt: '2027-01-04T10:00:00-04:00',
                room: 'A-204',
              },
            ],
            evaluations: [],
            academicDates: [],
          },
        },
      });
    const persistAssistantMessage = vi.fn().mockResolvedValue(assistantMessage);

    const result = await service.executeTurn({
      conversationId: CONVERSATION_ID,
      user: OWNER_USER,
      history: [userMessage],
      persistAssistantMessage,
    });

    const firstInput = generateResponseMock.mock.calls[0][0];
    expect(firstInput.systemPrompt).toContain('America/Caracas');
    expect((firstInput.tools ?? []).map((tool) => tool.name)).toContain(
      G1OperationId.SYNCACADEMIA_CONSULTAR_AGENDA,
    );
    expect(g1ExecuteMock).toHaveBeenNthCalledWith(2, {
      operationId: G1OperationId.SYNCACADEMIA_CONSULTAR_AGENDA,
      callerContext: G1CallerContext.AGENT,
      user: OWNER_USER,
      input: {
        query: {
          periodId: 'period-2026-1',
          from: '2027-01-04T00:00:00-04:00',
          to: '2027-01-04T23:59:59.999-04:00',
        },
      },
    });
    expect(recordToolCallMock).toHaveBeenCalledWith({
      agentRunId: RUN_ID,
      toolName: G1OperationId.SYNCACADEMIA_CONSULTAR_AGENDA,
      documentId: null,
      materialId: null,
      resultStatus: AgentToolResultStatus.SUCCEEDED,
      errorCode: null,
      durationMs: expect.any(Number),
    });
    expect(result.run.status).toBe(AgentRunStatus.SUCCEEDED);
  });

  it('should return no classes for another account when that account has no confirmed schedule', async () => {
    const otherUser: AuthenticatedUser = {
      userId: '00000000-0000-4000-8000-000000000099',
      email: 'other@est.ucab.edu.ve',
      displayName: 'Other Student',
      role: ChatUserRole.USER,
    };
    const userMessage: ConversationMessage = {
      id: '00000000-0000-4000-8000-000000000070',
      conversationId: CONVERSATION_ID,
      role: ChatMessageRole.USER,
      content: 'Que clases tengo el lunes?',
      sequence: 1,
      createdAt: new Date('2026-12-30T15:00:00.000Z'),
    };
    const finalReply = 'No tienes un horario confirmado registrado para el lunes.';
    const assistantMessage: ConversationMessage = {
      id: '00000000-0000-4000-8000-000000000071',
      conversationId: CONVERSATION_ID,
      role: ChatMessageRole.ASSISTANT,
      content: finalReply,
      sequence: 2,
      createdAt: new Date('2026-12-30T15:00:01.000Z'),
    };
    generateResponseMock
      .mockResolvedValueOnce({
        text: '',
        model: 'gemini-3.5-flash-lite',
        toolCalls: [
          {
            name: G1OperationId.SYNCACADEMIA_CONSULTAR_AGENDA,
            arguments: { from: '2027-01-04', to: '2027-01-04' },
          },
        ],
      })
      .mockResolvedValueOnce({
        text: finalReply,
        model: 'gemini-3.5-flash-lite',
      });
    g1ExecuteMock
      .mockResolvedValueOnce({
        operationId: G1OperationId.SYNCACADEMIA_CONSULTAR_CATALOGO,
        service: DelegatedAudience.SYNCACADEMIA,
        method: G1HttpMethod.GET,
        resolvedPath: '/api/v1/syncacademia/catalogo',
        status: 200,
        durationMs: 5,
        data: {
          data: {
            periods: [{ periodId: 'period-2026-1', name: '2026-1', status: 'ACTIVE' }],
            subjects: [],
          },
        },
      })
      .mockResolvedValueOnce({
        operationId: G1OperationId.SYNCACADEMIA_CONSULTAR_AGENDA,
        service: DelegatedAudience.SYNCACADEMIA,
        method: G1HttpMethod.GET,
        resolvedPath: '/api/v1/syncacademia/agenda',
        status: 200,
        durationMs: 6,
        data: {
          data: {
            periodId: 'period-2026-1',
            classes: [],
            evaluations: [],
            academicDates: [],
          },
          meta: { completeness: 'partial', missingFields: ['classes'] },
        },
      });
    const persistAssistantMessage = vi.fn().mockResolvedValue(assistantMessage);

    await service.executeTurn({
      conversationId: CONVERSATION_ID,
      user: otherUser,
      history: [userMessage],
      persistAssistantMessage,
    });

    expect(g1ExecuteMock).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        operationId: G1OperationId.SYNCACADEMIA_CONSULTAR_AGENDA,
        user: otherUser,
      }),
    );
    const secondInput = generateResponseMock.mock.calls[1][0];
    expect(secondInput.messages.at(-1)).toMatchObject({
      role: LlmRole.TOOL,
      toolResult: {
        name: G1OperationId.SYNCACADEMIA_CONSULTAR_AGENDA,
        result: {
          hasConfirmedSchedule: false,
          classes: [],
        },
      },
    });
  });

  it('should report each step in order when the caller follows the progress', async () => {
    const message: ConversationMessage = {
      id: '00000000-0000-4000-8000-000000000010',
      conversationId: CONVERSATION_ID,
      role: ChatMessageRole.USER,
      content: '¿Qué es serverless?',
      sequence: 1,
      createdAt: new Date('2026-12-27T15:00:00.000Z'),
    };
    generateResponseMock
      .mockResolvedValueOnce({
        text: '',
        model: 'gemini',
        toolCalls: [
          {
            name: G1OperationId.SYNCNOTES_CONSULTAR_APUNTES,
            arguments: { question: '¿Qué es serverless?' },
          },
        ],
      })
      .mockImplementationOnce(async ({ onTextDelta }) => {
        onTextDelta?.('Es un ');
        onTextDelta?.('modelo.');
        return { text: 'Es un modelo.', model: 'gemini' };
      });
    g1ExecuteMock.mockResolvedValue({
      operationId: G1OperationId.SYNCNOTES_CONSULTAR_APUNTES,
      service: DelegatedAudience.SYNCNOTES,
      method: G1HttpMethod.POST,
      resolvedPath: '/api/v1/syncnotes/consultas',
      status: 200,
      durationMs: 1,
      data: {
        answerStatus: NotesAnswerStatus.ANSWERED,
        answer: 'Es un modelo.',
        citations: [],
        limitations: [],
      },
    });
    const onProgress = vi.fn();

    await service.executeTurn({
      conversationId: CONVERSATION_ID,
      user: OWNER_USER,
      history: [message],
      persistAssistantMessage: vi.fn().mockResolvedValue(message),
      onProgress,
    });

    const name = G1OperationId.SYNCNOTES_CONSULTAR_APUNTES;
    expect(onProgress.mock.calls.flat()).toEqual([
      { type: 'thinking' },
      { type: 'tool', name, status: 'running' },
      { type: 'tool', name, status: 'succeeded' },
      { type: 'thinking' },
      { type: 'delta', text: 'Es un ' },
      { type: 'delta', text: 'modelo.' },
    ]);
  });
});
