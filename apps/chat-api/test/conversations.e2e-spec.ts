import { randomUUID } from 'node:crypto';
import { HttpStatus, INestApplication, NotFoundException } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AGENT_RUNS_REPOSITORY, AgentRunStatus } from '../src/agent/agent.constants.js';
import type { AgentRunsRepositoryPort } from '../src/agent/application/agent-runs.repository.port.js';
import type { AgentRunRecord } from '../src/agent/domain/agent.types.js';
import {
  ErrorCode as AuthErrorCode,
  GOOGLE_IDENTITY_PROVIDER,
  SESSION_COOKIE_NAME,
  SESSION_REPOSITORY,
} from '../src/auth/auth.constants.js';
import { AuthModule } from '../src/auth/auth.module.js';
import type { GoogleIdentityProviderPort } from '../src/auth/application/google-identity-provider.port.js';
import type { SessionRepositoryPort } from '../src/auth/application/session.repository.port.js';
import { DelegatedAudience } from '../src/auth/domain/delegated-token.types.js';
import type {
  CreateSessionInput,
  StoredSessionWithUser,
} from '../src/auth/domain/session.types.js';
import { hashSessionToken } from '../src/auth/domain/session.validator.js';
import {
  createSwaggerDocument,
  SESSION_COOKIE_AUTH_NAME,
  setupSwagger,
  SWAGGER_DOCS_ROUTE,
} from '../src/common/swagger/swagger.setup.js';
import type { ConversationsRepositoryPort } from '../src/conversations/application/conversations.repository.port.js';
import type {
  AddMessageInput,
  ChatUser,
  ConversationMessage,
  ConversationSummary,
  ConversationWithMessages,
  CreateConversationInput,
  CreateImportReferenceInput,
  GetOrCreateUserInput,
  ImportReferenceRecord,
  UpdateImportReferenceStatusInput,
} from '../src/conversations/domain/conversations.types.js';
import {
  ChatMessageRole,
  ChatUserRole,
  CONVERSATIONS_REPOSITORY,
  ConversationErrorCode,
  INITIAL_MESSAGE_SEQUENCE,
  NotesAnswerStatus,
  NotesImportStatus,
} from '../src/conversations/conversations.constants.js';
import { DocumentsUseCase } from '../src/documents/application/documents.use-case.js';
import {
  DOCUMENT_ERROR_MESSAGES,
  DocumentErrorCode,
} from '../src/documents/documents.constants.js';
import type { PublicStoredDocument } from '../src/documents/domain/documents.types.js';
import { G1CatalogExecutorService } from '../src/g1-catalog/application/g1-catalog-executor.service.js';
import { G1CatalogError } from '../src/g1-catalog/domain/g1-operation.types.js';
import {
  G1CallerContext,
  G1CatalogErrorCode,
  G1HttpMethod,
  G1OperationId,
} from '../src/g1-catalog/g1-catalog.constants.js';
import { ConversationsModule } from '../src/conversations/conversations.module.js';
import { PrismaModule } from '../src/prisma/prisma.module.js';
import { PrismaService } from '../src/prisma/prisma.service.js';
import type { LlmProviderPort } from '../src/providers/application/llm-provider.port.js';
import { LlmProviderError } from '../src/providers/domain/llm-provider.types.js';
import {
  LLM_PROVIDER,
  LlmErrorCode,
  LlmProviderName,
} from '../src/providers/providers.constants.js';

const CONVERSATIONS_URL = '/conversations';
const OWNER_ID = '00000000-0000-4000-8000-000000000001';
const OTHER_USER_ID = '00000000-0000-4000-8000-000000000002';
const OWNER_SESSION_TOKEN = 'owner-session-token';
const OTHER_SESSION_TOKEN = 'other-session-token';
const MISSING_CONVERSATION_ID = '00000000-0000-4000-8000-000000000999';

function createStoredSession(
  rawToken: string,
  user: { id: string; email: string; displayName: string },
): StoredSessionWithUser {
  return {
    id: randomUUID(),
    userId: user.id,
    tokenHash: hashSessionToken(rawToken),
    expiresAt: new Date(Date.now() + 60 * 60 * 1000),
    revokedAt: null,
    createdAt: new Date(),
    user: {
      id: user.id,
      email: user.email,
      displayName: user.displayName,
      role: ChatUserRole.USER,
    },
  };
}

describe('Private conversations endpoints (e2e)', () => {
  let app: INestApplication;
  let sessions: Map<string, StoredSessionWithUser>;
  let conversations: Map<string, ConversationSummary>;
  let messagesByConversation: Map<string, ConversationMessage[]>;
  let importsById: Map<string, ImportReferenceRecord>;
  let documentsByKey: Map<string, PublicStoredDocument>;
  let runsById: Map<string, AgentRunRecord>;
  let generateResponseMock: ReturnType<typeof vi.fn<LlmProviderPort['generateResponse']>>;
  let g1ExecuteMock: ReturnType<typeof vi.fn<G1CatalogExecutorService['execute']>>;
  let getDocumentMetadataMock: ReturnType<typeof vi.fn<DocumentsUseCase['getDocumentMetadata']>>;
  let listRecentDocumentsMock: ReturnType<typeof vi.fn<DocumentsUseCase['listRecentDocuments']>>;

  beforeEach(async () => {
    sessions = new Map<string, StoredSessionWithUser>();
    conversations = new Map<string, ConversationSummary>();
    messagesByConversation = new Map<string, ConversationMessage[]>();
    importsById = new Map<string, ImportReferenceRecord>();
    documentsByKey = new Map<string, PublicStoredDocument>();
    runsById = new Map<string, AgentRunRecord>();
    generateResponseMock = vi
      .fn<LlmProviderPort['generateResponse']>()
      .mockImplementation(async (input) => {
        const lastMessage = input.messages[input.messages.length - 1]?.content ?? '';
        return {
          text: `Eco AURA: ${lastMessage}`,
          model: 'gemini-3.5-flash-lite',
        };
      });
    g1ExecuteMock = vi.fn<G1CatalogExecutorService['execute']>().mockResolvedValue({
      operationId: G1OperationId.SYNCNOTES_CONSULTAR_APUNTES,
      service: DelegatedAudience.SYNCNOTES,
      method: G1HttpMethod.POST,
      resolvedPath: '/api/v1/syncnotes/consultas',
      status: 200,
      durationMs: 25,
      data: {
        answerStatus: NotesAnswerStatus.ANSWERED,
        answer: 'Según tus apuntes, serverless delega la gestión de servidores.',
        citations: [
          {
            materialId: '33333333-3333-4333-8333-333333333331',
            fragmentId: '44444444-4444-4444-8444-444444444441',
            blockId: '44444444-4444-4444-8444-444444444441',
            versionId: '55555555-5555-4555-8555-555555555551',
            versionNumber: 1,
            title: 'Apuntes Nube',
            subjectId: 'INF-101',
            periodId: '2026-1',
            locator: 'página 3',
            excerpt: 'Serverless delega la gestión de servidores al proveedor.',
            documentId: 'doc-nube-01',
            url: '/api/v1/syncnotes/materials/33333333-3333-4333-8333-333333333331/content?version=1',
          },
        ],
        limitations: [],
      },
    });

    getDocumentMetadataMock = vi
      .fn<DocumentsUseCase['getDocumentMetadata']>()
      .mockImplementation(async (documentId: string, ownerId: string) => {
        const stored = documentsByKey.get(`${ownerId}:${documentId}`);
        if (!stored || stored.expiresAt.getTime() <= Date.now()) {
          throw new NotFoundException({
            code: DocumentErrorCode.DOCUMENT_NOT_FOUND,
            message: DOCUMENT_ERROR_MESSAGES[DocumentErrorCode.DOCUMENT_NOT_FOUND],
          });
        }
        return stored;
      });
    listRecentDocumentsMock = vi
      .fn<DocumentsUseCase['listRecentDocuments']>()
      .mockResolvedValue([]);

    const ownerSession = createStoredSession(OWNER_SESSION_TOKEN, {
      id: OWNER_ID,
      email: 'owner@est.ucab.edu.ve',
      displayName: 'Owner Student',
    });
    const otherSession = createStoredSession(OTHER_SESSION_TOKEN, {
      id: OTHER_USER_ID,
      email: 'other@est.ucab.edu.ve',
      displayName: 'Other Student',
    });
    sessions.set(ownerSession.tokenHash, ownerSession);
    sessions.set(otherSession.tokenHash, otherSession);

    const fakeProvider: GoogleIdentityProviderPort = {
      isConfigured: () => false,
      buildAuthorizationUrl: vi.fn(),
      exchangeCodeAndVerifyIdToken: vi.fn(),
    };

    const fakeSessionRepository: SessionRepositoryPort = {
      async createSession(input: CreateSessionInput): Promise<StoredSessionWithUser> {
        throw new Error(`Unexpected createSession call for ${input.userId}`);
      },
      async findByTokenHash(tokenHash: string): Promise<StoredSessionWithUser | null> {
        return sessions.get(tokenHash) ?? null;
      },
      async revokeByTokenHash(): Promise<void> {
        return;
      },
    };

    let tick = 0;
    const nextTimestamp = (): Date => {
      tick += 1000;
      return new Date(Date.parse('2026-12-26T22:00:00.000Z') + tick);
    };

    const fakeConversationsRepository: ConversationsRepositoryPort = {
      async getOrCreateUserByGoogleSub(input: GetOrCreateUserInput): Promise<ChatUser> {
        throw new Error(`Unexpected getOrCreateUserByGoogleSub call for ${input.googleSub}`);
      },
      async createConversation(input: CreateConversationInput): Promise<ConversationSummary> {
        const now = nextTimestamp();
        const created: ConversationSummary = {
          id: randomUUID(),
          ownerId: input.ownerId,
          title: input.title ?? null,
          createdAt: now,
          updatedAt: now,
        };
        conversations.set(created.id, created);
        messagesByConversation.set(created.id, []);
        return created;
      },
      async listConversationsByOwner(ownerId: string): Promise<ConversationSummary[]> {
        return Array.from(conversations.values())
          .filter((conversation) => conversation.ownerId === ownerId)
          .sort((left, right) => right.updatedAt.getTime() - left.updatedAt.getTime());
      },
      async renameConversation(conversationId, ownerId, title) {
        const conversation = conversations.get(conversationId);
        if (!conversation || conversation.ownerId !== ownerId) {
          return null;
        }
        const renamed = { ...conversation, title };
        conversations.set(conversationId, renamed);
        return renamed;
      },
      async deleteConversation(conversationId, ownerId) {
        const isOwned = conversations.get(conversationId)?.ownerId === ownerId;
        return isOwned && conversations.delete(conversationId);
      },
      async listImportReferencesByOwner() {
        return [];
      },
      async addMessage(input: AddMessageInput): Promise<ConversationMessage | null> {
        const conversation = conversations.get(input.conversationId);
        if (!conversation || conversation.ownerId !== input.ownerId) {
          return null;
        }

        const existingMessages = messagesByConversation.get(input.conversationId) ?? [];
        const nextSequence =
          existingMessages.length === 0
            ? INITIAL_MESSAGE_SEQUENCE
            : existingMessages[existingMessages.length - 1].sequence + 1;
        const now = nextTimestamp();
        const message: ConversationMessage = {
          id: randomUUID(),
          conversationId: input.conversationId,
          role: input.role,
          content: input.content,
          sequence: nextSequence,
          answerStatus: input.answerStatus ?? null,
          citations: input.citations ?? null,
          limitations: input.limitations ?? null,
          createdAt: now,
        };

        existingMessages.push(message);
        messagesByConversation.set(input.conversationId, existingMessages);
        conversations.set(input.conversationId, { ...conversation, updatedAt: now });
        return message;
      },
      async getConversationWithMessages(
        conversationId: string,
        ownerId: string,
      ): Promise<ConversationWithMessages | null> {
        const conversation = conversations.get(conversationId);
        if (!conversation || conversation.ownerId !== ownerId) {
          return null;
        }

        const orderedMessages = [...(messagesByConversation.get(conversationId) ?? [])].sort(
          (left, right) => left.sequence - right.sequence,
        );

        return {
          ...conversation,
          messages: orderedMessages,
        };
      },
      async createImportReference(
        input: CreateImportReferenceInput,
      ): Promise<ImportReferenceRecord> {
        const now = nextTimestamp();
        const created: ImportReferenceRecord = {
          id: randomUUID(),
          ownerId: input.ownerId,
          conversationId: input.conversationId,
          documentId: input.documentId,
          documentName: input.documentName,
          service: input.service,
          operationId: input.operationId,
          statusUrl: input.statusUrl,
          materialId: input.materialId,
          status: input.status,
          errorCode: input.errorCode,
          errorMessage: input.errorMessage,
          expiresAt: input.expiresAt,
          createdAt: now,
          updatedAt: now,
        };
        importsById.set(created.id, created);
        return created;
      },
      async listImportReferencesByConversation(
        conversationId: string,
        ownerId: string,
      ): Promise<ImportReferenceRecord[]> {
        return Array.from(importsById.values())
          .filter((item) => item.conversationId === conversationId && item.ownerId === ownerId)
          .sort((left, right) => right.createdAt.getTime() - left.createdAt.getTime());
      },
      async findImportReferenceById(
        importId: string,
        conversationId: string,
        ownerId: string,
      ): Promise<ImportReferenceRecord | null> {
        const found = importsById.get(importId);
        if (!found || found.conversationId !== conversationId || found.ownerId !== ownerId) {
          return null;
        }
        return found;
      },
      async findImportReferenceByOperationId(
        operationId: string,
        ownerId: string,
      ): Promise<ImportReferenceRecord | null> {
        return (
          Array.from(importsById.values()).find(
            (item) => item.operationId === operationId && item.ownerId === ownerId,
          ) ?? null
        );
      },
      async updateImportReferenceStatus(
        input: UpdateImportReferenceStatusInput,
      ): Promise<ImportReferenceRecord | null> {
        const existing = importsById.get(input.id);
        if (
          !existing ||
          existing.conversationId !== input.conversationId ||
          existing.ownerId !== input.ownerId
        ) {
          return null;
        }
        const updated: ImportReferenceRecord = {
          ...existing,
          status: input.status,
          statusUrl: input.statusUrl,
          materialId: input.materialId,
          errorCode: input.errorCode,
          errorMessage: input.errorMessage,
          expiresAt: input.expiresAt,
          updatedAt: nextTimestamp(),
        };
        importsById.set(updated.id, updated);
        return updated;
      },
    };

    const fakeLlmProvider: LlmProviderPort = {
      providerName: LlmProviderName.GEMINI,
      isConfigured: () => true,
      generateResponse: generateResponseMock,
    };

    const fakeAgentRunsRepository: AgentRunsRepositoryPort = {
      async createRun(conversationId: string): Promise<AgentRunRecord> {
        const run: AgentRunRecord = {
          id: randomUUID(),
          conversationId,
          status: AgentRunStatus.QUEUED,
          startedAt: null,
          finishedAt: null,
          errorCode: null,
          createdAt: nextTimestamp(),
        };
        runsById.set(run.id, run);
        return run;
      },
      async markRunning(runId: string, startedAt: Date): Promise<AgentRunRecord> {
        const existing = runsById.get(runId);
        if (!existing) {
          throw new Error(`Missing run ${runId}`);
        }
        const updated: AgentRunRecord = {
          ...existing,
          status: AgentRunStatus.RUNNING,
          startedAt,
        };
        runsById.set(runId, updated);
        return updated;
      },
      async markSucceeded(runId: string, finishedAt: Date): Promise<AgentRunRecord> {
        const existing = runsById.get(runId);
        if (!existing) {
          throw new Error(`Missing run ${runId}`);
        }
        const updated: AgentRunRecord = {
          ...existing,
          status: AgentRunStatus.SUCCEEDED,
          finishedAt,
          errorCode: null,
        };
        runsById.set(runId, updated);
        return updated;
      },
      async markCancelled(runId, finishedAt) {
        const updated = { ...runsById.get(runId)!, status: AgentRunStatus.CANCELLED, finishedAt };
        runsById.set(runId, updated);
        return updated;
      },
      async markFailed(
        runId: string,
        finishedAt: Date,
        errorCode: string,
      ): Promise<AgentRunRecord> {
        const existing = runsById.get(runId);
        if (!existing) {
          throw new Error(`Missing run ${runId}`);
        }
        const updated: AgentRunRecord = {
          ...existing,
          status: AgentRunStatus.FAILED,
          finishedAt,
          errorCode,
        };
        runsById.set(runId, updated);
        return updated;
      },
      async listRunsByConversation(
        conversationId: string,
        ownerId: string,
      ): Promise<AgentRunRecord[]> {
        const conversation = conversations.get(conversationId);
        if (!conversation || conversation.ownerId !== ownerId) {
          return [];
        }
        return Array.from(runsById.values())
          .filter((run) => run.conversationId === conversationId)
          .sort((left, right) => left.createdAt.getTime() - right.createdAt.getTime());
      },
      async recordToolCall(): Promise<void> {
        return Promise.resolve();
      },
    };

    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({ isGlobal: true, ignoreEnvFile: true }),
        PrismaModule,
        AuthModule,
        ConversationsModule,
      ],
    })
      .overrideProvider(GOOGLE_IDENTITY_PROVIDER)
      .useValue(fakeProvider)
      .overrideProvider(SESSION_REPOSITORY)
      .useValue(fakeSessionRepository)
      .overrideProvider(CONVERSATIONS_REPOSITORY)
      .useValue(fakeConversationsRepository)
      .overrideProvider(LLM_PROVIDER)
      .useValue(fakeLlmProvider)
      .overrideProvider(AGENT_RUNS_REPOSITORY)
      .useValue(fakeAgentRunsRepository)
      .overrideProvider(G1CatalogExecutorService)
      .useValue({ execute: g1ExecuteMock })
      .overrideProvider(DocumentsUseCase)
      .useValue({
        getDocumentMetadata: getDocumentMetadataMock,
        listRecentDocuments: listRecentDocumentsMock,
      })
      .overrideProvider(PrismaService)
      .useValue({})
      .overrideProvider(ConfigService)
      .useValue({ get: () => undefined })
      .compile();

    app = moduleFixture.createNestApplication();
    setupSwagger(app);
    await app.init();
  });

  afterEach(async () => {
    await app.close();
  });

  it('should reject unauthenticated requests to all conversation endpoints with 401', async () => {
    const createResponse = await request(app.getHttpServer())
      .post(CONVERSATIONS_URL)
      .send({ title: 'Sin sesion' });
    const listResponse = await request(app.getHttpServer()).get(CONVERSATIONS_URL);
    const detailResponse = await request(app.getHttpServer()).get(
      `${CONVERSATIONS_URL}/${MISSING_CONVERSATION_ID}`,
    );
    const messageResponse = await request(app.getHttpServer())
      .post(`${CONVERSATIONS_URL}/${MISSING_CONVERSATION_ID}/messages`)
      .send({ content: 'Hola' });
    const runsResponse = await request(app.getHttpServer()).get(
      `${CONVERSATIONS_URL}/${MISSING_CONVERSATION_ID}/runs`,
    );
    const consultResponse = await request(app.getHttpServer())
      .post(`${CONVERSATIONS_URL}/${MISSING_CONVERSATION_ID}/g1/syncnotes/consultations`)
      .send({ question: '¿Qué dice mi apunte?' });
    const createImportResponse = await request(app.getHttpServer())
      .post(`${CONVERSATIONS_URL}/${MISSING_CONVERSATION_ID}/g1/syncnotes/imports`)
      .send({
        documentId: '550e8400-e29b-41d4-a716-446655440001',
        subjectId: 'INF-101',
        periodId: '2026-1',
      });
    const listImportsResponse = await request(app.getHttpServer()).get(
      `${CONVERSATIONS_URL}/${MISSING_CONVERSATION_ID}/g1/syncnotes/imports`,
    );
    const statusImportResponse = await request(app.getHttpServer()).get(
      `${CONVERSATIONS_URL}/${MISSING_CONVERSATION_ID}/g1/syncnotes/imports/8a1c3f40-51a4-4f6a-8c3e-6b4e93db1a22/status`,
    );

    for (const response of [
      createResponse,
      listResponse,
      detailResponse,
      messageResponse,
      runsResponse,
      consultResponse,
      createImportResponse,
      listImportsResponse,
      statusImportResponse,
    ]) {
      expect(response.status).toBe(HttpStatus.UNAUTHORIZED);
      expect(response.body.code).toBe(AuthErrorCode.SESSION_REQUIRED);
    }
    expect(g1ExecuteMock).not.toHaveBeenCalled();
  });

  it('should allow owner to create, list, send ordered messages with Gemini replies, and reload without re-executing', async () => {
    const createdResponse = await request(app.getHttpServer())
      .post(CONVERSATIONS_URL)
      .set('Cookie', `${SESSION_COOKIE_NAME}=${OWNER_SESSION_TOKEN}`)
      .send({ title: '  Planificacion del semestre  ' });

    expect(createdResponse.status).toBe(HttpStatus.CREATED);
    expect(createdResponse.body).toMatchObject({
      ownerId: OWNER_ID,
      title: 'Planificacion del semestre',
    });

    const conversationId = createdResponse.body.id as string;

    const firstTurn = await request(app.getHttpServer())
      .post(`${CONVERSATIONS_URL}/${conversationId}/messages`)
      .set('Cookie', `${SESSION_COOKIE_NAME}=${OWNER_SESSION_TOKEN}`)
      .send({ content: '  Primer mensaje  ' });

    expect(firstTurn.status).toBe(HttpStatus.CREATED);
    expect(firstTurn.body.userMessage).toMatchObject({
      conversationId,
      role: ChatMessageRole.USER,
      content: 'Primer mensaje',
      sequence: 1,
    });
    expect(firstTurn.body.assistantMessage).toMatchObject({
      conversationId,
      role: ChatMessageRole.ASSISTANT,
      content: 'Eco AURA: Primer mensaje',
      sequence: 2,
    });
    expect(firstTurn.body.agentRun).toMatchObject({
      conversationId,
      status: AgentRunStatus.SUCCEEDED,
      errorCode: null,
    });

    const secondTurn = await request(app.getHttpServer())
      .post(`${CONVERSATIONS_URL}/${conversationId}/messages`)
      .set('Cookie', `${SESSION_COOKIE_NAME}=${OWNER_SESSION_TOKEN}`)
      .send({ content: 'Segundo mensaje' });

    expect(secondTurn.status).toBe(HttpStatus.CREATED);
    expect(secondTurn.body.userMessage).toMatchObject({
      conversationId,
      role: ChatMessageRole.USER,
      content: 'Segundo mensaje',
      sequence: 3,
    });
    expect(secondTurn.body.assistantMessage).toMatchObject({
      conversationId,
      role: ChatMessageRole.ASSISTANT,
      content: 'Eco AURA: Segundo mensaje',
      sequence: 4,
    });
    expect(secondTurn.body.agentRun.status).toBe(AgentRunStatus.SUCCEEDED);

    expect(generateResponseMock).toHaveBeenCalledTimes(2);

    const listResponse = await request(app.getHttpServer())
      .get(CONVERSATIONS_URL)
      .set('Cookie', `${SESSION_COOKIE_NAME}=${OWNER_SESSION_TOKEN}`);

    expect(listResponse.status).toBe(HttpStatus.OK);
    expect(listResponse.body).toHaveLength(1);
    expect(listResponse.body[0].id).toBe(conversationId);

    // Simulate multiple reloads: must read persisted state and never re-execute the LLM provider.
    const detailResponse = await request(app.getHttpServer())
      .get(`${CONVERSATIONS_URL}/${conversationId}`)
      .set('Cookie', `${SESSION_COOKIE_NAME}=${OWNER_SESSION_TOKEN}`);
    const reloadedDetail = await request(app.getHttpServer())
      .get(`${CONVERSATIONS_URL}/${conversationId}`)
      .set('Cookie', `${SESSION_COOKIE_NAME}=${OWNER_SESSION_TOKEN}`);
    const runsResponse = await request(app.getHttpServer())
      .get(`${CONVERSATIONS_URL}/${conversationId}/runs`)
      .set('Cookie', `${SESSION_COOKIE_NAME}=${OWNER_SESSION_TOKEN}`);

    expect(detailResponse.status).toBe(HttpStatus.OK);
    expect(reloadedDetail.status).toBe(HttpStatus.OK);
    expect(detailResponse.body.id).toBe(conversationId);
    expect(detailResponse.body.ownerId).toBe(OWNER_ID);
    expect(detailResponse.body.messages.map((m: { sequence: number }) => m.sequence)).toEqual([
      1, 2, 3, 4,
    ]);
    expect(detailResponse.body.messages.map((m: { content: string }) => m.content)).toEqual([
      'Primer mensaje',
      'Eco AURA: Primer mensaje',
      'Segundo mensaje',
      'Eco AURA: Segundo mensaje',
    ]);
    expect(runsResponse.status).toBe(HttpStatus.OK);
    expect(runsResponse.body).toHaveLength(2);
    expect(
      runsResponse.body.every((r: { status: string }) => r.status === AgentRunStatus.SUCCEEDED),
    ).toBe(true);
    expect(generateResponseMock).toHaveBeenCalledTimes(2);
  });

  it('should execute G1 consult notes from a chat turn and persist citations and recent document context', async () => {
    const created = await request(app.getHttpServer())
      .post(CONVERSATIONS_URL)
      .set('Cookie', `${SESSION_COOKIE_NAME}=${OWNER_SESSION_TOKEN}`)
      .send({ title: 'Consulta con herramientas' });
    const conversationId = created.body.id as string;

    const documentId = '550e8400-e29b-41d4-a716-446655440099';
    const recentDocument: PublicStoredDocument = {
      documentId,
      fileName: 'Apuntes Nube.pdf',
      mediaType: 'application/pdf',
      extension: '.pdf',
      sizeBytes: 8_192,
      checksumSha256: 'a'.repeat(64),
      purpose: 'academic_notes',
      createdAt: new Date('2026-12-28T10:00:00.000Z'),
      expiresAt: new Date(Date.now() + 60_000),
    };
    listRecentDocumentsMock.mockResolvedValueOnce([recentDocument]);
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

    const turn = await request(app.getHttpServer())
      .post(`${CONVERSATIONS_URL}/${conversationId}/messages`)
      .set('Cookie', `${SESSION_COOKIE_NAME}=${OWNER_SESSION_TOKEN}`)
      .send({ content: '¿Qué dicen mis apuntes sobre serverless?' });

    expect(turn.status).toBe(HttpStatus.CREATED);
    expect(turn.body.assistantMessage).toMatchObject({
      role: ChatMessageRole.ASSISTANT,
      content: 'Según tus apuntes, serverless delega la gestión de servidores.',
      answerStatus: NotesAnswerStatus.ANSWERED,
      citations: [
        expect.objectContaining({
          materialId: '33333333-3333-4333-8333-333333333331',
          title: 'Apuntes Nube',
          locator: 'página 3',
        }),
      ],
      limitations: [],
    });

    expect(generateResponseMock).toHaveBeenCalledTimes(2);
    const firstGenerationInput = generateResponseMock.mock.calls[0][0];
    expect(firstGenerationInput.tools?.map((tool) => tool.name)).toContain(
      G1OperationId.SYNCNOTES_CONSULTAR_APUNTES,
    );
    expect(firstGenerationInput.systemPrompt).toContain(documentId);
    expect(firstGenerationInput.systemPrompt).toContain('Apuntes Nube.pdf');
    expect(listRecentDocumentsMock).toHaveBeenCalledWith(OWNER_ID);
    expect(g1ExecuteMock).toHaveBeenCalledWith({
      operationId: G1OperationId.SYNCNOTES_CONSULTAR_APUNTES,
      callerContext: G1CallerContext.AGENT,
      user: expect.objectContaining({ userId: OWNER_ID, role: ChatUserRole.USER }),
      input: { body: { question: '¿Qué es serverless?' } },
    });

    const reloaded = await request(app.getHttpServer())
      .get(`${CONVERSATIONS_URL}/${conversationId}`)
      .set('Cookie', `${SESSION_COOKIE_NAME}=${OWNER_SESSION_TOKEN}`);

    expect(reloaded.status).toBe(HttpStatus.OK);
    expect(reloaded.body.messages).toHaveLength(2);
    expect(reloaded.body.messages[1].citations).toHaveLength(1);
    expect(generateResponseMock).toHaveBeenCalledTimes(2);
  });

  it('should return an explicit 429 error and persist FAILED run when Gemini quota is exhausted', async () => {
    const createdResponse = await request(app.getHttpServer())
      .post(CONVERSATIONS_URL)
      .set('Cookie', `${SESSION_COOKIE_NAME}=${OWNER_SESSION_TOKEN}`)
      .send({ title: 'Cuota agotada' });
    const conversationId = createdResponse.body.id as string;

    generateResponseMock.mockRejectedValueOnce(
      new LlmProviderError(LlmErrorCode.LLM_QUOTA_EXCEEDED),
    );

    const failedTurn = await request(app.getHttpServer())
      .post(`${CONVERSATIONS_URL}/${conversationId}/messages`)
      .set('Cookie', `${SESSION_COOKIE_NAME}=${OWNER_SESSION_TOKEN}`)
      .send({ content: 'Consulta con cuota agotada' });

    expect(failedTurn.status).toBe(HttpStatus.TOO_MANY_REQUESTS);
    expect(failedTurn.body).toMatchObject({
      code: LlmErrorCode.LLM_QUOTA_EXCEEDED,
      details: { agentRunId: expect.any(String) },
    });

    const runsResponse = await request(app.getHttpServer())
      .get(`${CONVERSATIONS_URL}/${conversationId}/runs`)
      .set('Cookie', `${SESSION_COOKIE_NAME}=${OWNER_SESSION_TOKEN}`);

    expect(runsResponse.status).toBe(HttpStatus.OK);
    expect(runsResponse.body).toHaveLength(1);
    expect(runsResponse.body[0]).toMatchObject({
      conversationId,
      status: AgentRunStatus.FAILED,
      errorCode: LlmErrorCode.LLM_QUOTA_EXCEEDED,
    });
  });

  it('should stream the answer and end with the saved turn or its error when events are accepted', async () => {
    const sendLive = async (conversationId: string) => {
      const response = await request(app.getHttpServer())
        .post(`${CONVERSATIONS_URL}/${conversationId}/messages`)
        .set('Cookie', `${SESSION_COOKIE_NAME}=${OWNER_SESSION_TOKEN}`)
        .set('Accept', 'text/event-stream, application/json')
        .buffer(true)
        .send({ content: 'Hola en vivo' });
      const events = (response.text ?? '')
        .split('\n\n')
        .filter((block) => block.startsWith('data: '))
        .map((block) => JSON.parse(block.slice('data: '.length)) as Record<string, unknown>);
      return { response, events };
    };
    const created = await request(app.getHttpServer())
      .post(CONVERSATIONS_URL)
      .set('Cookie', `${SESSION_COOKIE_NAME}=${OWNER_SESSION_TOKEN}`)
      .send({});
    const conversationId = created.body.id as string;

    generateResponseMock.mockImplementationOnce(async ({ onTextDelta }) => {
      onTextDelta?.('Hola');
      return { text: 'Hola', model: 'gemini' };
    });
    const live = await sendLive(conversationId);
    expect(live.response.headers['content-type']).toContain('text/event-stream');
    expect(live.events).toMatchObject([
      { type: 'thinking' },
      { type: 'delta', text: 'Hola' },
      {
        type: 'done',
        result: {
          userMessage: { content: 'Hola en vivo' },
          assistantMessage: { content: 'Hola' },
          agentRun: { status: AgentRunStatus.SUCCEEDED },
        },
      },
    ]);

    generateResponseMock.mockRejectedValueOnce(
      new LlmProviderError(LlmErrorCode.LLM_QUOTA_EXCEEDED),
    );
    const failed = await sendLive(conversationId);
    expect(failed.events.at(-1)).toMatchObject({
      type: 'error',
      status: HttpStatus.TOO_MANY_REQUESTS,
      code: LlmErrorCode.LLM_QUOTA_EXCEEDED,
    });

    // Nothing was sent yet, so a conversation that does not exist is still a plain HTTP error.
    const missing = await sendLive(randomUUID());
    expect(missing.response.status).toBe(HttpStatus.NOT_FOUND);
  });

  it('should title, rename, stop and delete a conversation only for its owner', async () => {
    const as = (token: string) => `${SESSION_COOKIE_NAME}=${token}`;
    const server = app.getHttpServer();
    const created = await request(server)
      .post(CONVERSATIONS_URL)
      .set('Cookie', as(OWNER_SESSION_TOKEN))
      .send({});
    const url = `${CONVERSATIONS_URL}/${created.body.id as string}`;

    generateResponseMock.mockImplementationOnce(async ({ onTextDelta, signal }) => {
      onTextDelta?.('Serverless es');
      await request(server).post(`${url}/messages/stop`).set('Cookie', as(OTHER_SESSION_TOKEN));
      expect(signal?.aborted).toBe(false);
      await request(server)
        .post(`${url}/messages/stop`)
        .set('Cookie', as(OWNER_SESSION_TOKEN))
        .expect(HttpStatus.NO_CONTENT);
      signal?.throwIfAborted();
      return { text: 'Respuesta completa', model: 'gemini' };
    });
    const live = await request(server)
      .post(`${url}/messages`)
      .set('Cookie', as(OWNER_SESSION_TOKEN))
      .set('Accept', 'text/event-stream')
      .buffer(true)
      .send({ content: '  ¿Qué es\n serverless? ' });
    expect(live.text).toContain('"status":"CANCELLED"');

    const detail = await request(server).get(url).set('Cookie', as(OWNER_SESSION_TOKEN));
    expect(detail.body).toMatchObject({
      title: '¿Qué es serverless?',
      messages: [{}, { role: ChatMessageRole.ASSISTANT, content: 'Serverless es' }],
    });

    const rename = (token: string, title: unknown) =>
      request(server).patch(url).set('Cookie', as(token)).send({ title });
    await rename(OTHER_SESSION_TOKEN, 'Ajeno').expect(HttpStatus.NOT_FOUND);
    await rename(OWNER_SESSION_TOKEN, '   ').expect(HttpStatus.BAD_REQUEST);
    await rename(OWNER_SESSION_TOKEN, ' Repaso ').expect(HttpStatus.OK);

    const remove = (token: string) => request(server).delete(url).set('Cookie', as(token));
    await remove(OTHER_SESSION_TOKEN).expect(HttpStatus.NOT_FOUND);
    await remove(OWNER_SESSION_TOKEN).expect(HttpStatus.NO_CONTENT);
    await remove(OWNER_SESSION_TOKEN).expect(HttpStatus.NOT_FOUND);
  });

  it('should prevent another authenticated user from listing, reading, or posting to the owner conversation', async () => {
    const createdResponse = await request(app.getHttpServer())
      .post(CONVERSATIONS_URL)
      .set('Cookie', `${SESSION_COOKIE_NAME}=${OWNER_SESSION_TOKEN}`)
      .send({ title: 'Conversacion privada' });

    const conversationId = createdResponse.body.id as string;

    const otherList = await request(app.getHttpServer())
      .get(CONVERSATIONS_URL)
      .set('Cookie', `${SESSION_COOKIE_NAME}=${OTHER_SESSION_TOKEN}`);

    expect(otherList.status).toBe(HttpStatus.OK);
    expect(otherList.body).toEqual([]);

    const otherDetail = await request(app.getHttpServer())
      .get(`${CONVERSATIONS_URL}/${conversationId}`)
      .set('Cookie', `${SESSION_COOKIE_NAME}=${OTHER_SESSION_TOKEN}`);

    expect(otherDetail.status).toBe(HttpStatus.NOT_FOUND);
    expect(otherDetail.body.code).toBe(ConversationErrorCode.CONVERSATION_NOT_FOUND);

    const otherSend = await request(app.getHttpServer())
      .post(`${CONVERSATIONS_URL}/${conversationId}/messages`)
      .set('Cookie', `${SESSION_COOKIE_NAME}=${OTHER_SESSION_TOKEN}`)
      .send({ content: 'Intento de inyeccion' });

    expect(otherSend.status).toBe(HttpStatus.NOT_FOUND);
    expect(otherSend.body.code).toBe(ConversationErrorCode.CONVERSATION_NOT_FOUND);

    const otherRuns = await request(app.getHttpServer())
      .get(`${CONVERSATIONS_URL}/${conversationId}/runs`)
      .set('Cookie', `${SESSION_COOKIE_NAME}=${OTHER_SESSION_TOKEN}`);

    expect(otherRuns.status).toBe(HttpStatus.NOT_FOUND);
    expect(otherRuns.body.code).toBe(ConversationErrorCode.CONVERSATION_NOT_FOUND);

    const ownerDetailAfter = await request(app.getHttpServer())
      .get(`${CONVERSATIONS_URL}/${conversationId}`)
      .set('Cookie', `${SESSION_COOKIE_NAME}=${OWNER_SESSION_TOKEN}`);

    expect(ownerDetailAfter.status).toBe(HttpStatus.OK);
    expect(ownerDetailAfter.body.messages).toEqual([]);
  });

  it('should reject client-supplied ownerId or message role and invalid payloads with 400', async () => {
    const spoofedCreate = await request(app.getHttpServer())
      .post(CONVERSATIONS_URL)
      .set('Cookie', `${SESSION_COOKIE_NAME}=${OWNER_SESSION_TOKEN}`)
      .send({ ownerId: OTHER_USER_ID, title: 'Spoof attempt' });

    expect(spoofedCreate.status).toBe(HttpStatus.BAD_REQUEST);
    expect(spoofedCreate.body.code).toBe(ConversationErrorCode.CONVERSATION_VALIDATION_ERROR);

    const created = await request(app.getHttpServer())
      .post(CONVERSATIONS_URL)
      .set('Cookie', `${SESSION_COOKIE_NAME}=${OWNER_SESSION_TOKEN}`);

    expect(created.status).toBe(HttpStatus.CREATED);
    expect(created.body.title).toBeNull();
    const conversationId = created.body.id as string;

    const spoofedMessage = await request(app.getHttpServer())
      .post(`${CONVERSATIONS_URL}/${conversationId}/messages`)
      .set('Cookie', `${SESSION_COOKIE_NAME}=${OWNER_SESSION_TOKEN}`)
      .send({ content: 'Hola', role: ChatMessageRole.SYSTEM });

    expect(spoofedMessage.status).toBe(HttpStatus.BAD_REQUEST);
    expect(spoofedMessage.body.code).toBe(ConversationErrorCode.CONVERSATION_VALIDATION_ERROR);

    const spoofedSequence = await request(app.getHttpServer())
      .post(`${CONVERSATIONS_URL}/${conversationId}/messages`)
      .set('Cookie', `${SESSION_COOKIE_NAME}=${OWNER_SESSION_TOKEN}`)
      .send({ content: 'Hola', sequence: 1, ownerId: OTHER_USER_ID });

    expect(spoofedSequence.status).toBe(HttpStatus.BAD_REQUEST);
    expect(spoofedSequence.body.code).toBe(ConversationErrorCode.CONVERSATION_VALIDATION_ERROR);

    const blankMessage = await request(app.getHttpServer())
      .post(`${CONVERSATIONS_URL}/${conversationId}/messages`)
      .set('Cookie', `${SESSION_COOKIE_NAME}=${OWNER_SESSION_TOKEN}`)
      .send({ content: '    ' });

    expect(blankMessage.status).toBe(HttpStatus.BAD_REQUEST);
    expect(blankMessage.body.code).toBe(ConversationErrorCode.CONVERSATION_VALIDATION_ERROR);

    const invalidUuidDetail = await request(app.getHttpServer())
      .get(`${CONVERSATIONS_URL}/not-a-uuid`)
      .set('Cookie', `${SESSION_COOKIE_NAME}=${OWNER_SESSION_TOKEN}`);

    expect(invalidUuidDetail.status).toBe(HttpStatus.BAD_REQUEST);
    expect(invalidUuidDetail.body.code).toBe(ConversationErrorCode.CONVERSATION_INVALID_ID);

    const invalidUuidMessage = await request(app.getHttpServer())
      .post(`${CONVERSATIONS_URL}/not-a-uuid/messages`)
      .set('Cookie', `${SESSION_COOKIE_NAME}=${OWNER_SESSION_TOKEN}`)
      .send({ content: 'Hola' });

    expect(invalidUuidMessage.status).toBe(HttpStatus.BAD_REQUEST);
    expect(invalidUuidMessage.body.code).toBe(ConversationErrorCode.CONVERSATION_INVALID_ID);
  });

  it('should document conversation routes, DTOs, HTTP statuses, and errors in Swagger', async () => {
    const document = createSwaggerDocument(app);

    const docsJsonResponse = await request(app.getHttpServer()).get(`/${SWAGGER_DOCS_ROUTE}-json`);
    expect(docsJsonResponse.status).toBe(HttpStatus.OK);
    expect(docsJsonResponse.body.paths).toHaveProperty('/conversations');

    expect(document.components?.securitySchemes).toHaveProperty(SESSION_COOKIE_AUTH_NAME);
    expect(document.paths).toHaveProperty('/conversations');
    expect(document.paths).toHaveProperty('/conversations/{conversationId}');
    expect(document.paths).toHaveProperty('/conversations/{conversationId}/messages');
    expect(document.paths).toHaveProperty('/conversations/{conversationId}/runs');
    expect(document.paths).toHaveProperty(
      '/conversations/{conversationId}/g1/syncnotes/consultations',
    );
    expect(document.paths).toHaveProperty('/conversations/{conversationId}/g1/syncnotes/imports');
    expect(document.paths).toHaveProperty(
      '/conversations/{conversationId}/g1/syncnotes/imports/{importId}/status',
    );

    expect(document.paths['/conversations']?.post?.responses).toMatchObject({
      '201': expect.any(Object),
      '400': expect.any(Object),
      '401': expect.any(Object),
    });
    expect(document.paths['/conversations']?.get?.responses).toMatchObject({
      '200': expect.any(Object),
      '401': expect.any(Object),
    });
    expect(document.paths['/conversations/{conversationId}']?.get?.responses).toMatchObject({
      '200': expect.any(Object),
      '400': expect.any(Object),
      '401': expect.any(Object),
      '404': expect.any(Object),
    });
    expect(document.paths['/conversations/{conversationId}/runs']?.get?.responses).toMatchObject({
      '200': expect.any(Object),
      '400': expect.any(Object),
      '401': expect.any(Object),
      '404': expect.any(Object),
    });
    expect(
      document.paths['/conversations/{conversationId}/messages']?.post?.responses,
    ).toMatchObject({
      '201': expect.any(Object),
      '400': expect.any(Object),
      '401': expect.any(Object),
      '404': expect.any(Object),
      '429': expect.any(Object),
      '502': expect.any(Object),
      '503': expect.any(Object),
      '504': expect.any(Object),
    });
    expect(
      document.paths['/conversations/{conversationId}/g1/syncnotes/consultations']?.post?.responses,
    ).toMatchObject({
      '201': expect.any(Object),
      '400': expect.any(Object),
      '401': expect.any(Object),
      '403': expect.any(Object),
      '404': expect.any(Object),
      '502': expect.any(Object),
      '503': expect.any(Object),
      '504': expect.any(Object),
    });
    expect(
      document.paths['/conversations/{conversationId}/g1/syncnotes/imports']?.post?.responses,
    ).toMatchObject({
      '201': expect.any(Object),
      '400': expect.any(Object),
      '401': expect.any(Object),
      '403': expect.any(Object),
      '404': expect.any(Object),
      '502': expect.any(Object),
      '503': expect.any(Object),
      '504': expect.any(Object),
    });
    expect(
      document.paths['/conversations/{conversationId}/g1/syncnotes/imports']?.get?.responses,
    ).toMatchObject({
      '200': expect.any(Object),
      '400': expect.any(Object),
      '401': expect.any(Object),
      '404': expect.any(Object),
    });
    expect(
      document.paths['/conversations/{conversationId}/g1/syncnotes/imports/{importId}/status']?.get
        ?.responses,
    ).toMatchObject({
      '200': expect.any(Object),
      '400': expect.any(Object),
      '401': expect.any(Object),
      '403': expect.any(Object),
      '404': expect.any(Object),
      '502': expect.any(Object),
      '503': expect.any(Object),
      '504': expect.any(Object),
    });

    const schemas = document.components?.schemas ?? {};
    expect(schemas).toHaveProperty('CreateConversationDto');
    expect(schemas).toHaveProperty('SendMessageDto');
    expect(schemas).toHaveProperty('SendMessageResponseDto');
    expect(schemas).toHaveProperty('ConsultNotesDto');
    expect(schemas).toHaveProperty('ConsultNotesResponseDto');
    expect(schemas).toHaveProperty('CreateNotesImportDto');
    expect(schemas).toHaveProperty('ImportReferenceDto');
    expect(schemas).toHaveProperty('MessageCitationDto');
    expect(schemas).toHaveProperty('AgentRunDto');
    expect(schemas).toHaveProperty('ConversationSummaryDto');
    expect(schemas).toHaveProperty('ConversationMessageDto');
    expect(schemas).toHaveProperty('ConversationDetailDto');
    expect(schemas).toHaveProperty('ApiErrorResponseDto');
  });

  it('should consult SyncNotes with citations via G1 catalog without calling Gemini and return persisted citations on GET', async () => {
    const created = await request(app.getHttpServer())
      .post(CONVERSATIONS_URL)
      .set('Cookie', `${SESSION_COOKIE_NAME}=${OWNER_SESSION_TOKEN}`)
      .send({ title: 'Apuntes Nube' });
    const conversationId = created.body.id as string;

    const consultResponse = await request(app.getHttpServer())
      .post(`${CONVERSATIONS_URL}/${conversationId}/g1/syncnotes/consultations`)
      .set('Cookie', `${SESSION_COOKIE_NAME}=${OWNER_SESSION_TOKEN}`)
      .send({
        question: '  ¿Qué es serverless?  ',
        subjectId: 'INF-101',
        periodId: '2026-1',
        maxCitations: 3,
      });

    expect(consultResponse.status).toBe(HttpStatus.CREATED);
    expect(consultResponse.body.userMessage).toMatchObject({
      conversationId,
      role: ChatMessageRole.USER,
      content: '¿Qué es serverless?',
      sequence: 1,
      answerStatus: null,
      citations: null,
      limitations: null,
    });
    expect(consultResponse.body.assistantMessage).toMatchObject({
      conversationId,
      role: ChatMessageRole.ASSISTANT,
      content: 'Según tus apuntes, serverless delega la gestión de servidores.',
      sequence: 2,
      answerStatus: NotesAnswerStatus.ANSWERED,
      citations: [
        {
          materialId: '33333333-3333-4333-8333-333333333331',
          fragmentId: '44444444-4444-4444-8444-444444444441',
          versionNumber: 1,
          title: 'Apuntes Nube',
          subjectId: 'INF-101',
          periodId: '2026-1',
          locator: 'página 3',
          excerpt: 'Serverless delega la gestión de servidores al proveedor.',
          documentId: 'doc-nube-01',
        },
      ],
      limitations: [],
    });

    expect(g1ExecuteMock).toHaveBeenCalledTimes(1);
    expect(g1ExecuteMock).toHaveBeenCalledWith({
      operationId: G1OperationId.SYNCNOTES_CONSULTAR_APUNTES,
      callerContext: G1CallerContext.AGENT,
      user: expect.objectContaining({
        userId: OWNER_ID,
        role: ChatUserRole.USER,
      }),
      input: {
        body: {
          question: '¿Qué es serverless?',
          subjectId: 'INF-101',
          periodId: '2026-1',
          maxCitations: 3,
        },
      },
    });
    expect(generateResponseMock).not.toHaveBeenCalled();

    const detailResponse = await request(app.getHttpServer())
      .get(`${CONVERSATIONS_URL}/${conversationId}`)
      .set('Cookie', `${SESSION_COOKIE_NAME}=${OWNER_SESSION_TOKEN}`);

    expect(detailResponse.status).toBe(HttpStatus.OK);
    expect(detailResponse.body.messages).toHaveLength(2);
    expect(detailResponse.body.messages[1].answerStatus).toBe(NotesAnswerStatus.ANSWERED);
    expect(detailResponse.body.messages[1].citations).toHaveLength(1);
    expect(detailResponse.body.messages[1].citations[0].title).toBe('Apuntes Nube');
  });

  it('should persist insufficient_evidence as a normal 201 consultation response distinct from technical errors', async () => {
    const created = await request(app.getHttpServer())
      .post(CONVERSATIONS_URL)
      .set('Cookie', `${SESSION_COOKIE_NAME}=${OWNER_SESSION_TOKEN}`)
      .send({ title: 'Sin evidencia' });
    const conversationId = created.body.id as string;

    g1ExecuteMock.mockResolvedValueOnce({
      operationId: G1OperationId.SYNCNOTES_CONSULTAR_APUNTES,
      service: DelegatedAudience.SYNCNOTES,
      method: G1HttpMethod.POST,
      resolvedPath: '/api/v1/syncnotes/consultas',
      status: 200,
      durationMs: 15,
      data: {
        answerStatus: NotesAnswerStatus.INSUFFICIENT_EVIDENCE,
        answer: 'No se encontró evidencia suficiente en tus apuntes.',
        citations: [],
        limitations: ['Ningún apunte coincide con los términos buscados.'],
      },
    });

    const consultResponse = await request(app.getHttpServer())
      .post(`${CONVERSATIONS_URL}/${conversationId}/g1/syncnotes/consultations`)
      .set('Cookie', `${SESSION_COOKIE_NAME}=${OWNER_SESSION_TOKEN}`)
      .send({ question: '¿Qué dice sobre termodinámica?' });

    expect(consultResponse.status).toBe(HttpStatus.CREATED);
    expect(consultResponse.body.assistantMessage).toMatchObject({
      role: ChatMessageRole.ASSISTANT,
      content: 'No se encontró evidencia suficiente en tus apuntes.',
      answerStatus: NotesAnswerStatus.INSUFFICIENT_EVIDENCE,
      citations: [],
      limitations: ['Ningún apunte coincide con los términos buscados.'],
    });
  });

  it('should return 404 without invoking G1 when consulting notes on a foreign conversation', async () => {
    const created = await request(app.getHttpServer())
      .post(CONVERSATIONS_URL)
      .set('Cookie', `${SESSION_COOKIE_NAME}=${OWNER_SESSION_TOKEN}`)
      .send({ title: 'Conversacion privada' });
    const conversationId = created.body.id as string;

    const foreignConsult = await request(app.getHttpServer())
      .post(`${CONVERSATIONS_URL}/${conversationId}/g1/syncnotes/consultations`)
      .set('Cookie', `${SESSION_COOKIE_NAME}=${OTHER_SESSION_TOKEN}`)
      .send({ question: 'Pregunta ajena' });

    expect(foreignConsult.status).toBe(HttpStatus.NOT_FOUND);
    expect(foreignConsult.body.code).toBe(ConversationErrorCode.CONVERSATION_NOT_FOUND);
    expect(g1ExecuteMock).not.toHaveBeenCalled();
  });

  it('should reject invalid consultation payloads and non-whitelisted fields with 400 without calling G1', async () => {
    const created = await request(app.getHttpServer())
      .post(CONVERSATIONS_URL)
      .set('Cookie', `${SESSION_COOKIE_NAME}=${OWNER_SESSION_TOKEN}`);
    const conversationId = created.body.id as string;

    const invalidPayloads = [
      { question: '   ' },
      { question: 'a'.repeat(2001) },
      { question: 'Válida', subjectId: 'https://evil.example/subj' },
      { question: 'Válida', periodId: '../etc/passwd' },
      { question: 'Válida', materialId: '' },
      { question: 'Válida', maxCitations: 0 },
      { question: 'Válida', maxCitations: 11 },
      { question: 'Válida', maxCitations: 2.5 },
      { question: 'Válida', ownerId: OTHER_USER_ID },
      { question: 'Válida', url: 'https://evil.example' },
    ];

    for (const payload of invalidPayloads) {
      const response = await request(app.getHttpServer())
        .post(`${CONVERSATIONS_URL}/${conversationId}/g1/syncnotes/consultations`)
        .set('Cookie', `${SESSION_COOKIE_NAME}=${OWNER_SESSION_TOKEN}`)
        .send(payload);

      expect(response.status).toBe(HttpStatus.BAD_REQUEST);
      expect(response.body.code).toBe(ConversationErrorCode.CONVERSATION_VALIDATION_ERROR);
    }

    const invalidUuid = await request(app.getHttpServer())
      .post(`${CONVERSATIONS_URL}/not-a-uuid/g1/syncnotes/consultations`)
      .set('Cookie', `${SESSION_COOKIE_NAME}=${OWNER_SESSION_TOKEN}`)
      .send({ question: 'Válida' });

    expect(invalidUuid.status).toBe(HttpStatus.BAD_REQUEST);
    expect(invalidUuid.body.code).toBe(ConversationErrorCode.CONVERSATION_INVALID_ID);
    expect(g1ExecuteMock).not.toHaveBeenCalled();
  });

  it('should map G1CatalogError failures (403, 503, 504, 502) and persist no messages on error', async () => {
    const created = await request(app.getHttpServer())
      .post(CONVERSATIONS_URL)
      .set('Cookie', `${SESSION_COOKIE_NAME}=${OWNER_SESSION_TOKEN}`);
    const conversationId = created.body.id as string;

    const errorCases = [
      {
        error: new G1CatalogError(G1CatalogErrorCode.G1_UPSTREAM_ERROR, {
          httpStatus: HttpStatus.FORBIDDEN,
          details: { upstreamCode: 'ACCESS_DENIED' },
        }),
        expectedStatus: HttpStatus.FORBIDDEN,
        expectedCode: G1CatalogErrorCode.G1_UPSTREAM_ERROR,
      },
      {
        error: new G1CatalogError(G1CatalogErrorCode.G1_UPSTREAM_UNAVAILABLE, {
          httpStatus: HttpStatus.SERVICE_UNAVAILABLE,
          details: { service: DelegatedAudience.SYNCNOTES },
        }),
        expectedStatus: HttpStatus.SERVICE_UNAVAILABLE,
        expectedCode: G1CatalogErrorCode.G1_UPSTREAM_UNAVAILABLE,
      },
      {
        error: new G1CatalogError(G1CatalogErrorCode.G1_UPSTREAM_TIMEOUT, {
          httpStatus: HttpStatus.GATEWAY_TIMEOUT,
          details: { service: DelegatedAudience.SYNCNOTES },
        }),
        expectedStatus: HttpStatus.GATEWAY_TIMEOUT,
        expectedCode: G1CatalogErrorCode.G1_UPSTREAM_TIMEOUT,
      },
      {
        error: new G1CatalogError(G1CatalogErrorCode.G1_INVALID_OUTPUT, {
          httpStatus: HttpStatus.BAD_GATEWAY,
          details: { errors: ['output.citations must be an array.'] },
        }),
        expectedStatus: HttpStatus.BAD_GATEWAY,
        expectedCode: G1CatalogErrorCode.G1_INVALID_OUTPUT,
      },
    ];

    for (const testCase of errorCases) {
      g1ExecuteMock.mockRejectedValueOnce(testCase.error);

      const response = await request(app.getHttpServer())
        .post(`${CONVERSATIONS_URL}/${conversationId}/g1/syncnotes/consultations`)
        .set('Cookie', `${SESSION_COOKIE_NAME}=${OWNER_SESSION_TOKEN}`)
        .send({ question: 'Pregunta que falla en G1' });

      expect(response.status).toBe(testCase.expectedStatus);
      expect(response.body.code).toBe(testCase.expectedCode);
      expect(response.body.details).toBeDefined();
    }

    const detailAfterErrors = await request(app.getHttpServer())
      .get(`${CONVERSATIONS_URL}/${conversationId}`)
      .set('Cookie', `${SESSION_COOKIE_NAME}=${OWNER_SESSION_TOKEN}`);

    expect(detailAfterErrors.status).toBe(HttpStatus.OK);
    expect(detailAfterErrors.body.messages).toEqual([]);
  });

  it('should create SyncNotes import once, list persisted imports without calling G1, and refresh status N times without re-importing', async () => {
    const created = await request(app.getHttpServer())
      .post(CONVERSATIONS_URL)
      .set('Cookie', `${SESSION_COOKIE_NAME}=${OWNER_SESSION_TOKEN}`)
      .send({ title: 'Importación SyncNotes' });
    const conversationId = created.body.id as string;

    const documentId = '550e8400-e29b-41d4-a716-446655440001';
    const docNow = new Date();
    const docExpires = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
    documentsByKey.set(`${OWNER_ID}:${documentId}`, {
      documentId,
      fileName: 'apuntes-nube.pdf',
      mediaType: 'application/pdf',
      extension: '.pdf',
      sizeBytes: 8_192,
      checksumSha256: 'b'.repeat(64),
      purpose: 'academic_notes',
      createdAt: docNow,
      expiresAt: docExpires,
    });

    let incorporarCalls = 0;
    let consultarCalls = 0;
    const operationStates: Array<Record<string, unknown>> = [
      {
        operationId: 'op-syncnotes-01',
        status: 'processing',
        statusUrl: '/api/v1/syncnotes/operations/op-syncnotes-01',
        materialId: 'mat-syncnotes-01',
      },
      {
        operationId: 'op-syncnotes-01',
        status: 'succeeded',
        statusUrl: '/api/v1/syncnotes/operations/op-syncnotes-01',
        materialId: 'mat-syncnotes-final-01',
        resultRefs: [
          {
            kind: 'material',
            resourceId: 'mat-syncnotes-final-01',
            url: '/api/v1/syncnotes/materials/mat-syncnotes-final-01',
          },
        ],
      },
      {
        operationId: 'op-syncnotes-01',
        status: 'succeeded',
        statusUrl: '/api/v1/syncnotes/operations/op-syncnotes-01',
        materialId: 'mat-syncnotes-final-01',
      },
    ];

    g1ExecuteMock.mockImplementation(async (req) => {
      if (req.operationId === G1OperationId.SYNCNOTES_INCORPORAR_MATERIAL) {
        incorporarCalls += 1;
        return {
          operationId: G1OperationId.SYNCNOTES_INCORPORAR_MATERIAL,
          service: DelegatedAudience.SYNCNOTES,
          method: G1HttpMethod.POST,
          resolvedPath: '/api/v1/syncnotes/materials/import',
          status: 202,
          durationMs: 22,
          data: {
            operationId: 'op-syncnotes-01',
            status: 'queued',
            statusUrl: '/api/v1/syncnotes/operations/op-syncnotes-01',
            materialId: 'mat-syncnotes-01',
            expiresAt: '2027-01-05T16:00:00.000Z',
          },
        };
      }
      if (req.operationId === G1OperationId.SYNCNOTES_CONSULTAR_OPERACION) {
        const nextState = operationStates[Math.min(consultarCalls, operationStates.length - 1)];
        consultarCalls += 1;
        return {
          operationId: G1OperationId.SYNCNOTES_CONSULTAR_OPERACION,
          service: DelegatedAudience.SYNCNOTES,
          method: G1HttpMethod.GET,
          resolvedPath: '/api/v1/syncnotes/operations/op-syncnotes-01',
          status: 200,
          durationMs: 12,
          data: nextState,
        };
      }
      throw new Error(`Unexpected G1 operation: ${req.operationId}`);
    });

    const createRes = await request(app.getHttpServer())
      .post(`${CONVERSATIONS_URL}/${conversationId}/g1/syncnotes/imports`)
      .set('Cookie', `${SESSION_COOKIE_NAME}=${OWNER_SESSION_TOKEN}`)
      .send({
        documentId,
        subjectId: 'INF-101',
        periodId: '2026-1',
      });

    expect(createRes.status).toBe(HttpStatus.CREATED);
    expect(createRes.body).toMatchObject({
      importId: expect.any(String),
      documentId,
      documentName: 'apuntes-nube.pdf',
      operationId: 'op-syncnotes-01',
      statusUrl: '/api/v1/syncnotes/operations/op-syncnotes-01',
      materialId: 'mat-syncnotes-01',
      status: NotesImportStatus.QUEUED,
      errorCode: null,
      errorMessage: null,
      expiresAt: '2027-01-05T16:00:00.000Z',
    });
    expect(incorporarCalls).toBe(1);
    expect(consultarCalls).toBe(0);
    expect(g1ExecuteMock).toHaveBeenCalledWith(
      expect.objectContaining({
        operationId: G1OperationId.SYNCNOTES_INCORPORAR_MATERIAL,
        callerContext: G1CallerContext.PLATFORM_INTERNAL,
        idempotencyKey: expect.stringMatching(/^[0-9a-f-]{36}$/i),
        input: {
          body: {
            documentId,
            subjectId: 'INF-101',
            periodId: '2026-1',
            purpose: 'academic_notes',
            fileName: 'apuntes-nube.pdf',
            fileSize: 8_192,
            mediaType: 'application/pdf',
            extension: '.pdf',
          },
        },
      }),
    );

    const importId = createRes.body.importId as string;

    // Reloading list must NEVER call G1.
    const listBeforeRefresh = await request(app.getHttpServer())
      .get(`${CONVERSATIONS_URL}/${conversationId}/g1/syncnotes/imports`)
      .set('Cookie', `${SESSION_COOKIE_NAME}=${OWNER_SESSION_TOKEN}`);

    expect(listBeforeRefresh.status).toBe(HttpStatus.OK);
    expect(listBeforeRefresh.body).toHaveLength(1);
    expect(listBeforeRefresh.body[0]).toMatchObject({
      importId,
      operationId: 'op-syncnotes-01',
      status: NotesImportStatus.QUEUED,
    });
    expect(incorporarCalls).toBe(1);
    expect(consultarCalls).toBe(0);

    // Refresh #1 -> processing
    const refresh1 = await request(app.getHttpServer())
      .get(`${CONVERSATIONS_URL}/${conversationId}/g1/syncnotes/imports/${importId}/status`)
      .set('Cookie', `${SESSION_COOKIE_NAME}=${OWNER_SESSION_TOKEN}`);
    expect(refresh1.status).toBe(HttpStatus.OK);
    expect(refresh1.body.status).toBe(NotesImportStatus.PROCESSING);

    // Refresh #2 -> succeeded + updated materialId
    const refresh2 = await request(app.getHttpServer())
      .get(`${CONVERSATIONS_URL}/${conversationId}/g1/syncnotes/imports/${importId}/status`)
      .set('Cookie', `${SESSION_COOKIE_NAME}=${OWNER_SESSION_TOKEN}`);
    expect(refresh2.status).toBe(HttpStatus.OK);
    expect(refresh2.body.status).toBe(NotesImportStatus.SUCCEEDED);
    expect(refresh2.body.materialId).toBe('mat-syncnotes-final-01');

    // Refresh #3 -> stays succeeded, still never re-invokes incorporar
    const refresh3 = await request(app.getHttpServer())
      .get(`${CONVERSATIONS_URL}/${conversationId}/g1/syncnotes/imports/${importId}/status`)
      .set('Cookie', `${SESSION_COOKIE_NAME}=${OWNER_SESSION_TOKEN}`);
    expect(refresh3.status).toBe(HttpStatus.OK);
    expect(refresh3.body.status).toBe(NotesImportStatus.SUCCEEDED);

    expect(incorporarCalls).toBe(1);
    expect(consultarCalls).toBe(3);

    // List after reload reflects persisted succeeded state without calling G1 again.
    const listAfterRefresh = await request(app.getHttpServer())
      .get(`${CONVERSATIONS_URL}/${conversationId}/g1/syncnotes/imports`)
      .set('Cookie', `${SESSION_COOKIE_NAME}=${OWNER_SESSION_TOKEN}`);
    expect(listAfterRefresh.status).toBe(HttpStatus.OK);
    expect(listAfterRefresh.body).toHaveLength(1);
    expect(listAfterRefresh.body[0]).toMatchObject({
      importId,
      status: NotesImportStatus.SUCCEEDED,
      materialId: 'mat-syncnotes-final-01',
    });
    expect(consultarCalls).toBe(3);
  });

  it('should persist errorCode and errorMessage when operation refresh reports failed status', async () => {
    const created = await request(app.getHttpServer())
      .post(CONVERSATIONS_URL)
      .set('Cookie', `${SESSION_COOKIE_NAME}=${OWNER_SESSION_TOKEN}`);
    const conversationId = created.body.id as string;

    const documentId = '550e8400-e29b-41d4-a716-446655440002';
    documentsByKey.set(`${OWNER_ID}:${documentId}`, {
      documentId,
      fileName: 'corrupto.pdf',
      mediaType: 'application/pdf',
      extension: '.pdf',
      sizeBytes: 2_048,
      checksumSha256: 'c'.repeat(64),
      purpose: 'study',
      createdAt: new Date(),
      expiresAt: new Date(Date.now() + 60_000),
    });

    g1ExecuteMock
      .mockResolvedValueOnce({
        operationId: G1OperationId.SYNCNOTES_INCORPORAR_MATERIAL,
        service: DelegatedAudience.SYNCNOTES,
        method: G1HttpMethod.POST,
        resolvedPath: '/api/v1/syncnotes/materials/import',
        status: 202,
        durationMs: 15,
        data: {
          operationId: 'op-fail-01',
          status: 'queued',
          statusUrl: '/api/v1/syncnotes/operations/op-fail-01',
          materialId: 'mat-fail-01',
        },
      })
      .mockResolvedValueOnce({
        operationId: G1OperationId.SYNCNOTES_CONSULTAR_OPERACION,
        service: DelegatedAudience.SYNCNOTES,
        method: G1HttpMethod.GET,
        resolvedPath: '/api/v1/syncnotes/operations/op-fail-01',
        status: 200,
        durationMs: 11,
        data: {
          operationId: 'op-fail-01',
          status: 'failed',
          statusUrl: '/api/v1/syncnotes/operations/op-fail-01',
          materialId: 'mat-fail-01',
          error: {
            code: 'UNREADABLE_PDF',
            message: 'El documento no contiene texto legible.',
          },
        },
      });

    const createRes = await request(app.getHttpServer())
      .post(`${CONVERSATIONS_URL}/${conversationId}/g1/syncnotes/imports`)
      .set('Cookie', `${SESSION_COOKIE_NAME}=${OWNER_SESSION_TOKEN}`)
      .send({
        documentId,
        subjectId: 'INF-101',
        periodId: '2026-1',
      });
    const importId = createRes.body.importId as string;

    const refreshRes = await request(app.getHttpServer())
      .get(`${CONVERSATIONS_URL}/${conversationId}/g1/syncnotes/imports/${importId}/status`)
      .set('Cookie', `${SESSION_COOKIE_NAME}=${OWNER_SESSION_TOKEN}`);

    expect(refreshRes.status).toBe(HttpStatus.OK);
    expect(refreshRes.body).toMatchObject({
      importId,
      status: NotesImportStatus.FAILED,
      errorCode: 'UNREADABLE_PDF',
      errorMessage: 'El documento no contiene texto legible.',
    });
  });

  it('should return 404 without calling G1 for foreign conversation, foreign/expired document, or foreign import', async () => {
    const created = await request(app.getHttpServer())
      .post(CONVERSATIONS_URL)
      .set('Cookie', `${SESSION_COOKIE_NAME}=${OWNER_SESSION_TOKEN}`);
    const conversationId = created.body.id as string;

    const ownerDocId = '550e8400-e29b-41d4-a716-446655440010';
    const otherDocId = '550e8400-e29b-41d4-a716-446655440011';
    const expiredDocId = '550e8400-e29b-41d4-a716-446655440012';
    documentsByKey.set(`${OWNER_ID}:${ownerDocId}`, {
      documentId: ownerDocId,
      fileName: 'propio.pdf',
      mediaType: 'application/pdf',
      extension: '.pdf',
      sizeBytes: 4_096,
      checksumSha256: 'd'.repeat(64),
      purpose: 'study',
      createdAt: new Date(),
      expiresAt: new Date(Date.now() + 60_000),
    });
    documentsByKey.set(`${OTHER_USER_ID}:${otherDocId}`, {
      documentId: otherDocId,
      fileName: 'ajeno.pdf',
      mediaType: 'application/pdf',
      extension: '.pdf',
      sizeBytes: 4_096,
      checksumSha256: 'e'.repeat(64),
      purpose: 'study',
      createdAt: new Date(),
      expiresAt: new Date(Date.now() + 60_000),
    });
    documentsByKey.set(`${OWNER_ID}:${expiredDocId}`, {
      documentId: expiredDocId,
      fileName: 'vencido.pdf',
      mediaType: 'application/pdf',
      extension: '.pdf',
      sizeBytes: 4_096,
      checksumSha256: 'f'.repeat(64),
      purpose: 'study',
      createdAt: new Date(Date.now() - 120_000),
      expiresAt: new Date(Date.now() - 60_000),
    });

    // Foreign conversation on create & list
    const foreignCreate = await request(app.getHttpServer())
      .post(`${CONVERSATIONS_URL}/${conversationId}/g1/syncnotes/imports`)
      .set('Cookie', `${SESSION_COOKIE_NAME}=${OTHER_SESSION_TOKEN}`)
      .send({ documentId: otherDocId, subjectId: 'INF-101', periodId: '2026-1' });
    expect(foreignCreate.status).toBe(HttpStatus.NOT_FOUND);

    const foreignList = await request(app.getHttpServer())
      .get(`${CONVERSATIONS_URL}/${conversationId}/g1/syncnotes/imports`)
      .set('Cookie', `${SESSION_COOKIE_NAME}=${OTHER_SESSION_TOKEN}`);
    expect(foreignList.status).toBe(HttpStatus.NOT_FOUND);

    // Foreign document & expired document on own conversation
    const foreignDocCreate = await request(app.getHttpServer())
      .post(`${CONVERSATIONS_URL}/${conversationId}/g1/syncnotes/imports`)
      .set('Cookie', `${SESSION_COOKIE_NAME}=${OWNER_SESSION_TOKEN}`)
      .send({ documentId: otherDocId, subjectId: 'INF-101', periodId: '2026-1' });
    expect(foreignDocCreate.status).toBe(HttpStatus.NOT_FOUND);
    expect(foreignDocCreate.body.code).toBe(DocumentErrorCode.DOCUMENT_NOT_FOUND);

    const expiredDocCreate = await request(app.getHttpServer())
      .post(`${CONVERSATIONS_URL}/${conversationId}/g1/syncnotes/imports`)
      .set('Cookie', `${SESSION_COOKIE_NAME}=${OWNER_SESSION_TOKEN}`)
      .send({ documentId: expiredDocId, subjectId: 'INF-101', periodId: '2026-1' });
    expect(expiredDocCreate.status).toBe(HttpStatus.NOT_FOUND);
    expect(expiredDocCreate.body.code).toBe(DocumentErrorCode.DOCUMENT_NOT_FOUND);

    expect(g1ExecuteMock).not.toHaveBeenCalled();

    // Create one valid import, then verify other user cannot refresh it
    g1ExecuteMock.mockResolvedValueOnce({
      operationId: G1OperationId.SYNCNOTES_INCORPORAR_MATERIAL,
      service: DelegatedAudience.SYNCNOTES,
      method: G1HttpMethod.POST,
      resolvedPath: '/api/v1/syncnotes/materials/import',
      status: 202,
      durationMs: 10,
      data: {
        operationId: 'op-owner-only',
        status: 'queued',
        statusUrl: '/api/v1/syncnotes/operations/op-owner-only',
        materialId: 'mat-owner-only',
      },
    });

    const ownerImport = await request(app.getHttpServer())
      .post(`${CONVERSATIONS_URL}/${conversationId}/g1/syncnotes/imports`)
      .set('Cookie', `${SESSION_COOKIE_NAME}=${OWNER_SESSION_TOKEN}`)
      .send({ documentId: ownerDocId, subjectId: 'INF-101', periodId: '2026-1' });
    const importId = ownerImport.body.importId as string;

    const otherConv = await request(app.getHttpServer())
      .post(CONVERSATIONS_URL)
      .set('Cookie', `${SESSION_COOKIE_NAME}=${OTHER_SESSION_TOKEN}`);
    const otherConvId = otherConv.body.id as string;

    const foreignRefreshOwnConv = await request(app.getHttpServer())
      .get(`${CONVERSATIONS_URL}/${otherConvId}/g1/syncnotes/imports/${importId}/status`)
      .set('Cookie', `${SESSION_COOKIE_NAME}=${OTHER_SESSION_TOKEN}`);
    expect(foreignRefreshOwnConv.status).toBe(HttpStatus.NOT_FOUND);
    expect(foreignRefreshOwnConv.body.code).toBe(ConversationErrorCode.IMPORT_NOT_FOUND);

    const foreignRefreshOwnerConv = await request(app.getHttpServer())
      .get(`${CONVERSATIONS_URL}/${conversationId}/g1/syncnotes/imports/${importId}/status`)
      .set('Cookie', `${SESSION_COOKIE_NAME}=${OTHER_SESSION_TOKEN}`);
    expect(foreignRefreshOwnerConv.status).toBe(HttpStatus.NOT_FOUND);
    expect(foreignRefreshOwnerConv.body.code).toBe(ConversationErrorCode.CONVERSATION_NOT_FOUND);

    expect(g1ExecuteMock).toHaveBeenCalledTimes(1);
  });

  it('should reject invalid import payloads with 400 and not persist ImportReference when G1 fails', async () => {
    const created = await request(app.getHttpServer())
      .post(CONVERSATIONS_URL)
      .set('Cookie', `${SESSION_COOKIE_NAME}=${OWNER_SESSION_TOKEN}`);
    const conversationId = created.body.id as string;

    const validDocId = '550e8400-e29b-41d4-a716-446655440020';
    documentsByKey.set(`${OWNER_ID}:${validDocId}`, {
      documentId: validDocId,
      fileName: 'apunte.pdf',
      mediaType: 'application/pdf',
      extension: '.pdf',
      sizeBytes: 4_096,
      checksumSha256: 'a'.repeat(64),
      purpose: 'study',
      createdAt: new Date(),
      expiresAt: new Date(Date.now() + 60_000),
    });

    const invalidPayloads = [
      { documentId: 'not-a-uuid', subjectId: 'INF-101', periodId: '2026-1' },
      { documentId: validDocId, subjectId: 'https://evil.example/sub', periodId: '2026-1' },
      { documentId: validDocId, subjectId: 'INF-101', periodId: '../2026-1' },
      { documentId: validDocId, subjectId: 'INF-101', periodId: '2026-1', purpose: 'hack' },
      { documentId: validDocId, subjectId: 'INF-101', periodId: '2026-1', ownerId: OTHER_USER_ID },
      {
        documentId: validDocId,
        subjectId: 'INF-101',
        periodId: '2026-1',
        url: 'https://evil.example',
      },
    ];

    for (const payload of invalidPayloads) {
      const res = await request(app.getHttpServer())
        .post(`${CONVERSATIONS_URL}/${conversationId}/g1/syncnotes/imports`)
        .set('Cookie', `${SESSION_COOKIE_NAME}=${OWNER_SESSION_TOKEN}`)
        .send(payload);

      expect(res.status).toBe(HttpStatus.BAD_REQUEST);
      expect(res.body.code).toBe(ConversationErrorCode.CONVERSATION_VALIDATION_ERROR);
    }

    const invalidImportUuid = await request(app.getHttpServer())
      .get(`${CONVERSATIONS_URL}/${conversationId}/g1/syncnotes/imports/not-a-uuid/status`)
      .set('Cookie', `${SESSION_COOKIE_NAME}=${OWNER_SESSION_TOKEN}`);
    expect(invalidImportUuid.status).toBe(HttpStatus.BAD_REQUEST);
    expect(invalidImportUuid.body.code).toBe(ConversationErrorCode.IMPORT_INVALID_ID);
    expect(g1ExecuteMock).not.toHaveBeenCalled();

    // G1 failure on create must NOT persist ImportReference
    g1ExecuteMock.mockRejectedValueOnce(
      new G1CatalogError(G1CatalogErrorCode.G1_UPSTREAM_UNAVAILABLE, {
        httpStatus: HttpStatus.SERVICE_UNAVAILABLE,
        details: { service: DelegatedAudience.SYNCNOTES },
      }),
    );

    const g1FailCreate = await request(app.getHttpServer())
      .post(`${CONVERSATIONS_URL}/${conversationId}/g1/syncnotes/imports`)
      .set('Cookie', `${SESSION_COOKIE_NAME}=${OWNER_SESSION_TOKEN}`)
      .send({ documentId: validDocId, subjectId: 'INF-101', periodId: '2026-1' });

    expect(g1FailCreate.status).toBe(HttpStatus.SERVICE_UNAVAILABLE);
    expect(g1FailCreate.body.code).toBe(G1CatalogErrorCode.G1_UPSTREAM_UNAVAILABLE);

    const listAfterFail = await request(app.getHttpServer())
      .get(`${CONVERSATIONS_URL}/${conversationId}/g1/syncnotes/imports`)
      .set('Cookie', `${SESSION_COOKIE_NAME}=${OWNER_SESSION_TOKEN}`);
    expect(listAfterFail.status).toBe(HttpStatus.OK);
    expect(listAfterFail.body).toEqual([]);

    // G1 failure on refresh must map the error without losing the persisted ImportReference
    g1ExecuteMock.mockResolvedValueOnce({
      operationId: G1OperationId.SYNCNOTES_INCORPORAR_MATERIAL,
      service: DelegatedAudience.SYNCNOTES,
      method: G1HttpMethod.POST,
      resolvedPath: '/api/v1/syncnotes/materials/import',
      status: 202,
      durationMs: 12,
      data: {
        operationId: 'op-keep-local-1',
        status: 'queued',
        statusUrl: '/api/v1/syncnotes/operations/op-keep-local-1',
        materialId: 'mat-keep-local-1',
      },
    });
    const createdValid = await request(app.getHttpServer())
      .post(`${CONVERSATIONS_URL}/${conversationId}/g1/syncnotes/imports`)
      .set('Cookie', `${SESSION_COOKIE_NAME}=${OWNER_SESSION_TOKEN}`)
      .send({ documentId: validDocId, subjectId: 'INF-101', periodId: '2026-1' });
    const keptImportId = createdValid.body.importId as string;

    g1ExecuteMock.mockRejectedValueOnce(
      new G1CatalogError(G1CatalogErrorCode.G1_UPSTREAM_TIMEOUT, {
        httpStatus: HttpStatus.GATEWAY_TIMEOUT,
        details: { service: DelegatedAudience.SYNCNOTES },
      }),
    );
    const failedRefresh = await request(app.getHttpServer())
      .get(`${CONVERSATIONS_URL}/${conversationId}/g1/syncnotes/imports/${keptImportId}/status`)
      .set('Cookie', `${SESSION_COOKIE_NAME}=${OWNER_SESSION_TOKEN}`);
    expect(failedRefresh.status).toBe(HttpStatus.GATEWAY_TIMEOUT);
    expect(failedRefresh.body.code).toBe(G1CatalogErrorCode.G1_UPSTREAM_TIMEOUT);

    const listAfterFailedRefresh = await request(app.getHttpServer())
      .get(`${CONVERSATIONS_URL}/${conversationId}/g1/syncnotes/imports`)
      .set('Cookie', `${SESSION_COOKIE_NAME}=${OWNER_SESSION_TOKEN}`);
    expect(listAfterFailedRefresh.status).toBe(HttpStatus.OK);
    expect(listAfterFailedRefresh.body).toHaveLength(1);
    expect(listAfterFailedRefresh.body[0]).toMatchObject({
      importId: keptImportId,
      operationId: 'op-keep-local-1',
      status: NotesImportStatus.QUEUED,
    });
  });
});
