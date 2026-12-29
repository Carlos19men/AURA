import { randomUUID } from 'node:crypto';
import { HttpStatus, INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { AgentRunStatus } from '../src/agent/agent.constants.js';
import { AppModule } from '../src/app.module.js';
import { SESSION_COOKIE_NAME } from '../src/auth/auth.constants.js';
import { SessionUseCase } from '../src/auth/application/session.use-case.js';
import { DelegatedAudience } from '../src/auth/domain/delegated-token.types.js';
import { EnvKey } from '../src/common/constants/app.constants.js';
import {
  ChatMessageRole,
  ConversationErrorCode,
  NotesAnswerStatus,
  NotesImportStatus,
} from '../src/conversations/conversations.constants.js';
import { DocumentsUseCase } from '../src/documents/application/documents.use-case.js';
import { G1CatalogExecutorService } from '../src/g1-catalog/application/g1-catalog-executor.service.js';
import { G1HttpMethod, G1OperationId } from '../src/g1-catalog/g1-catalog.constants.js';
import { PrismaService } from '../src/prisma/prisma.service.js';
import type { LlmProviderPort } from '../src/providers/application/llm-provider.port.js';
import { LLM_PROVIDER, LlmProviderName } from '../src/providers/providers.constants.js';

const hasDatabaseUrl = Boolean(process.env[EnvKey.CHAT_DATABASE_URL]);
const CONVERSATIONS_URL = '/conversations';

async function bootChatApi(
  llmProvider?: LlmProviderPort,
  g1CatalogExecutor?: Pick<G1CatalogExecutorService, 'execute'>,
  documentsUseCase?: Pick<DocumentsUseCase, 'getDocumentMetadata'>,
): Promise<INestApplication> {
  const builder = Test.createTestingModule({
    imports: [AppModule],
  });

  if (llmProvider) {
    builder.overrideProvider(LLM_PROVIDER).useValue(llmProvider);
  }

  if (g1CatalogExecutor) {
    builder.overrideProvider(G1CatalogExecutorService).useValue(g1CatalogExecutor);
  }

  if (documentsUseCase) {
    builder.overrideProvider(DocumentsUseCase).useValue(documentsUseCase);
  }

  const moduleFixture: TestingModule = await builder.compile();

  const app = moduleFixture.createNestApplication();
  await app.init();
  return app;
}

describe.skipIf(!hasDatabaseUrl)('Private conversations HTTP persistence across restart (db)', () => {
  let prisma: PrismaService;
  let ownerUserId: string;
  let otherUserId: string;
  let ownerSessionToken: string;
  let otherSessionToken: string;

  beforeAll(async () => {
    const setupApp = await bootChatApi();

    try {
      prisma = setupApp.get(PrismaService);
      const sessionUseCase = setupApp.get(SessionUseCase);

      const owner = await prisma.user.create({
        data: {
          googleSub: `conv-db-owner-${randomUUID()}`,
          email: 'owner-conv-db@est.ucab.edu.ve',
          displayName: 'Owner DB Spec',
        },
      });
      const other = await prisma.user.create({
        data: {
          googleSub: `conv-db-other-${randomUUID()}`,
          email: 'other-conv-db@est.ucab.edu.ve',
          displayName: 'Other DB Spec',
        },
      });

      ownerUserId = owner.id;
      otherUserId = other.id;

      const ownerSession = await sessionUseCase.createSession(ownerUserId);
      const otherSession = await sessionUseCase.createSession(otherUserId);
      ownerSessionToken = ownerSession.token;
      otherSessionToken = otherSession.token;
    } finally {
      await setupApp.close();
    }
  });

  afterAll(async () => {
    const cleanupPrisma = new PrismaService();
    await cleanupPrisma.onModuleInit();

    try {
      const ids = [ownerUserId, otherUserId].filter(Boolean);
      if (ids.length > 0) {
        await cleanupPrisma.user.deleteMany({ where: { id: { in: ids } } });
      }
    } finally {
      await cleanupPrisma.onModuleDestroy();
    }
  });

  it('should persist conversation, ordered messages, and agent runs across a chat-api restart without re-executing LLM', async () => {
    let conversationId: string;
    const generateResponseMock = vi
      .fn<LlmProviderPort['generateResponse']>()
      .mockImplementation(async (input) => {
        const lastMessage = input.messages[input.messages.length - 1]?.content ?? '';
        return {
          text: `Respuesta persistida: ${lastMessage}`,
          model: 'gemini-3.5-flash-lite',
        };
      });
    const fakeLlmProvider: LlmProviderPort = {
      providerName: LlmProviderName.GEMINI,
      isConfigured: () => true,
      generateResponse: generateResponseMock,
    };

    // 1. First chat-api instance: owner creates conversation and sends two messages.
    const firstInstance = await bootChatApi(fakeLlmProvider);
    try {
      const createResponse = await request(firstInstance.getHttpServer())
        .post(CONVERSATIONS_URL)
        .set('Cookie', `${SESSION_COOKIE_NAME}=${ownerSessionToken}`)
        .send({ title: 'Persistencia tras reinicio' });

      expect(createResponse.status).toBe(HttpStatus.CREATED);
      expect(createResponse.body.ownerId).toBe(ownerUserId);
      conversationId = createResponse.body.id as string;

      const firstMsg = await request(firstInstance.getHttpServer())
        .post(`${CONVERSATIONS_URL}/${conversationId}/messages`)
        .set('Cookie', `${SESSION_COOKIE_NAME}=${ownerSessionToken}`)
        .send({ content: 'Mensaje uno antes del reinicio' });

      expect(firstMsg.status).toBe(HttpStatus.CREATED);
      expect(firstMsg.body.userMessage).toMatchObject({
        role: ChatMessageRole.USER,
        sequence: 1,
        content: 'Mensaje uno antes del reinicio',
      });
      expect(firstMsg.body.assistantMessage).toMatchObject({
        role: ChatMessageRole.ASSISTANT,
        sequence: 2,
        content: 'Respuesta persistida: Mensaje uno antes del reinicio',
      });
      expect(firstMsg.body.agentRun).toMatchObject({
        conversationId,
        status: AgentRunStatus.SUCCEEDED,
      });

      const secondMsg = await request(firstInstance.getHttpServer())
        .post(`${CONVERSATIONS_URL}/${conversationId}/messages`)
        .set('Cookie', `${SESSION_COOKIE_NAME}=${ownerSessionToken}`)
        .send({ content: 'Mensaje dos antes del reinicio' });

      expect(secondMsg.status).toBe(HttpStatus.CREATED);
      expect(secondMsg.body.userMessage).toMatchObject({
        role: ChatMessageRole.USER,
        sequence: 3,
        content: 'Mensaje dos antes del reinicio',
      });
      expect(secondMsg.body.assistantMessage).toMatchObject({
        role: ChatMessageRole.ASSISTANT,
        sequence: 4,
        content: 'Respuesta persistida: Mensaje dos antes del reinicio',
      });
      expect(secondMsg.body.agentRun.status).toBe(AgentRunStatus.SUCCEEDED);
    } finally {
      await firstInstance.close();
    }

    expect(generateResponseMock).toHaveBeenCalledTimes(2);

    // 2. Second chat-api instance (simulated full service restart): owner recovers data, LLM is not re-executed, other user is isolated.
    const restartedInstance = await bootChatApi(fakeLlmProvider);
    try {
      const ownerList = await request(restartedInstance.getHttpServer())
        .get(CONVERSATIONS_URL)
        .set('Cookie', `${SESSION_COOKIE_NAME}=${ownerSessionToken}`);

      expect(ownerList.status).toBe(HttpStatus.OK);
      expect(ownerList.body).toHaveLength(1);
      expect(ownerList.body[0].id).toBe(conversationId);

      const ownerDetail = await request(restartedInstance.getHttpServer())
        .get(`${CONVERSATIONS_URL}/${conversationId}`)
        .set('Cookie', `${SESSION_COOKIE_NAME}=${ownerSessionToken}`);

      expect(ownerDetail.status).toBe(HttpStatus.OK);
      expect(ownerDetail.body.title).toBe('Persistencia tras reinicio');
      expect(ownerDetail.body.messages.map((m: { sequence: number }) => m.sequence)).toEqual([
        1, 2, 3, 4,
      ]);
      expect(ownerDetail.body.messages.map((m: { content: string }) => m.content)).toEqual([
        'Mensaje uno antes del reinicio',
        'Respuesta persistida: Mensaje uno antes del reinicio',
        'Mensaje dos antes del reinicio',
        'Respuesta persistida: Mensaje dos antes del reinicio',
      ]);

      const ownerRuns = await request(restartedInstance.getHttpServer())
        .get(`${CONVERSATIONS_URL}/${conversationId}/runs`)
        .set('Cookie', `${SESSION_COOKIE_NAME}=${ownerSessionToken}`);

      expect(ownerRuns.status).toBe(HttpStatus.OK);
      expect(ownerRuns.body).toHaveLength(2);
      expect(
        ownerRuns.body.every((r: { status: string }) => r.status === AgentRunStatus.SUCCEEDED),
      ).toBe(true);
      expect(generateResponseMock).toHaveBeenCalledTimes(2);

      const otherList = await request(restartedInstance.getHttpServer())
        .get(CONVERSATIONS_URL)
        .set('Cookie', `${SESSION_COOKIE_NAME}=${otherSessionToken}`);

      expect(otherList.status).toBe(HttpStatus.OK);
      expect(otherList.body).toEqual([]);

      const otherDetail = await request(restartedInstance.getHttpServer())
        .get(`${CONVERSATIONS_URL}/${conversationId}`)
        .set('Cookie', `${SESSION_COOKIE_NAME}=${otherSessionToken}`);

      expect(otherDetail.status).toBe(HttpStatus.NOT_FOUND);
      expect(otherDetail.body.code).toBe(ConversationErrorCode.CONVERSATION_NOT_FOUND);
    } finally {
      await restartedInstance.close();
    }
  });

  it('should persist SyncNotes citations and insufficient_evidence across restart without re-invoking G1', async () => {
    const g1ExecuteMock = vi
      .fn<G1CatalogExecutorService['execute']>()
      .mockResolvedValueOnce({
        operationId: G1OperationId.SYNCNOTES_CONSULTAR_APUNTES,
        service: DelegatedAudience.SYNCNOTES,
        method: G1HttpMethod.POST,
        resolvedPath: '/api/v1/syncnotes/consultas',
        status: 200,
        durationMs: 20,
        data: {
          answerStatus: NotesAnswerStatus.ANSWERED,
          answer: 'Serverless escala automáticamente según demanda.',
          citations: [
            {
              materialId: '33333333-3333-4333-8333-333333333331',
              fragmentId: '44444444-4444-4444-8444-444444444441',
              versionNumber: 1,
              title: 'Apuntes Nube',
              subjectId: 'INF-101',
              periodId: '2026-1',
              locator: 'página 5',
              excerpt: 'Serverless escala automáticamente según demanda.',
              documentId: 'doc-nube-01',
            },
          ],
          limitations: [],
        },
      })
      .mockResolvedValueOnce({
        operationId: G1OperationId.SYNCNOTES_CONSULTAR_APUNTES,
        service: DelegatedAudience.SYNCNOTES,
        method: G1HttpMethod.POST,
        resolvedPath: '/api/v1/syncnotes/consultas',
        status: 200,
        durationMs: 12,
        data: {
          answerStatus: NotesAnswerStatus.INSUFFICIENT_EVIDENCE,
          answer: 'No hay evidencia suficiente en tus apuntes.',
          citations: [],
          limitations: ['Sin coincidencias para el tema solicitado.'],
        },
      });

    let conversationId: string;
    const firstInstance = await bootChatApi(undefined, { execute: g1ExecuteMock });
    try {
      const created = await request(firstInstance.getHttpServer())
        .post(CONVERSATIONS_URL)
        .set('Cookie', `${SESSION_COOKIE_NAME}=${ownerSessionToken}`)
        .send({ title: 'Persistencia de citas' });
      expect(created.status).toBe(HttpStatus.CREATED);
      conversationId = created.body.id as string;

      const answeredResponse = await request(firstInstance.getHttpServer())
        .post(`${CONVERSATIONS_URL}/${conversationId}/g1/syncnotes/consultations`)
        .set('Cookie', `${SESSION_COOKIE_NAME}=${ownerSessionToken}`)
        .send({ question: '¿Cómo escala serverless?' });
      expect(answeredResponse.status).toBe(HttpStatus.CREATED);
      expect(answeredResponse.body.assistantMessage.citations).toHaveLength(1);

      const insufficientResponse = await request(firstInstance.getHttpServer())
        .post(`${CONVERSATIONS_URL}/${conversationId}/g1/syncnotes/consultations`)
        .set('Cookie', `${SESSION_COOKIE_NAME}=${ownerSessionToken}`)
        .send({ question: '¿Qué dice sobre física nuclear?' });
      expect(insufficientResponse.status).toBe(HttpStatus.CREATED);
      expect(insufficientResponse.body.assistantMessage.answerStatus).toBe(
        NotesAnswerStatus.INSUFFICIENT_EVIDENCE,
      );
    } finally {
      await firstInstance.close();
    }

    expect(g1ExecuteMock).toHaveBeenCalledTimes(2);

    const restartedInstance = await bootChatApi(undefined, { execute: g1ExecuteMock });
    try {
      const detail = await request(restartedInstance.getHttpServer())
        .get(`${CONVERSATIONS_URL}/${conversationId}`)
        .set('Cookie', `${SESSION_COOKIE_NAME}=${ownerSessionToken}`);

      expect(detail.status).toBe(HttpStatus.OK);
      expect(detail.body.messages).toHaveLength(4);
      expect(detail.body.messages[1]).toMatchObject({
        role: ChatMessageRole.ASSISTANT,
        answerStatus: NotesAnswerStatus.ANSWERED,
        citations: [
          expect.objectContaining({
            materialId: '33333333-3333-4333-8333-333333333331',
            title: 'Apuntes Nube',
            locator: 'página 5',
          }),
        ],
        limitations: [],
      });
      expect(detail.body.messages[3]).toMatchObject({
        role: ChatMessageRole.ASSISTANT,
        answerStatus: NotesAnswerStatus.INSUFFICIENT_EVIDENCE,
        citations: [],
        limitations: ['Sin coincidencias para el tema solicitado.'],
      });
      expect(g1ExecuteMock).toHaveBeenCalledTimes(2);
    } finally {
      await restartedInstance.close();
    }
  });

  it('should persist ImportReference across chat-api restart and refresh status without re-importing', async () => {
    const documentId = randomUUID();
    const operationId = `op-db-restart-${randomUUID()}`;
    const fakeDocumentsUseCase: Pick<DocumentsUseCase, 'getDocumentMetadata'> = {
      getDocumentMetadata: vi.fn().mockResolvedValue({
        documentId,
        fileName: 'apuntes-restart.pdf',
        mediaType: 'application/pdf',
        extension: '.pdf',
        sizeBytes: 4_096,
        checksumSha256: 'a'.repeat(64),
        purpose: 'study',
        createdAt: new Date(),
        expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
      }),
    };

    const g1ExecuteMock = vi
      .fn<G1CatalogExecutorService['execute']>()
      .mockResolvedValueOnce({
        operationId: G1OperationId.SYNCNOTES_INCORPORAR_MATERIAL,
        service: DelegatedAudience.SYNCNOTES,
        method: G1HttpMethod.POST,
        resolvedPath: '/api/v1/syncnotes/materials/import',
        status: 202,
        durationMs: 18,
        data: {
          operationId,
          status: 'queued',
          statusUrl: `/api/v1/syncnotes/operations/${operationId}`,
          materialId: 'mat-db-1',
          expiresAt: '2027-01-10T16:00:00.000Z',
        },
      })
      .mockResolvedValueOnce({
        operationId: G1OperationId.SYNCNOTES_CONSULTAR_OPERACION,
        service: DelegatedAudience.SYNCNOTES,
        method: G1HttpMethod.GET,
        resolvedPath: `/api/v1/syncnotes/operations/${operationId}`,
        status: 200,
        durationMs: 11,
        data: {
          operationId,
          status: 'succeeded',
          statusUrl: `/api/v1/syncnotes/operations/${operationId}`,
          materialId: 'mat-db-final-1',
        },
      });

    let conversationId: string;
    let importId: string;

    const firstInstance = await bootChatApi(
      undefined,
      { execute: g1ExecuteMock },
      fakeDocumentsUseCase,
    );
    try {
      const created = await request(firstInstance.getHttpServer())
        .post(CONVERSATIONS_URL)
        .set('Cookie', `${SESSION_COOKIE_NAME}=${ownerSessionToken}`)
        .send({ title: 'Persistencia de importaciones' });
      expect(created.status).toBe(HttpStatus.CREATED);
      conversationId = created.body.id as string;

      const createdImport = await request(firstInstance.getHttpServer())
        .post(`${CONVERSATIONS_URL}/${conversationId}/g1/syncnotes/imports`)
        .set('Cookie', `${SESSION_COOKIE_NAME}=${ownerSessionToken}`)
        .send({
          documentId,
          subjectId: 'INF-101',
          periodId: '2026-1',
        });
      expect(createdImport.status).toBe(HttpStatus.CREATED);
      expect(createdImport.body).toMatchObject({
        documentId,
        documentName: 'apuntes-restart.pdf',
        operationId,
        status: NotesImportStatus.QUEUED,
      });
      importId = createdImport.body.importId as string;
    } finally {
      await firstInstance.close();
    }

    expect(g1ExecuteMock).toHaveBeenCalledTimes(1);

    // Restart chat-api instance and verify GET list recovers without calling G1, then refresh updates PostgreSQL.
    const restartedInstance = await bootChatApi(
      undefined,
      { execute: g1ExecuteMock },
      fakeDocumentsUseCase,
    );
    try {
      const listed = await request(restartedInstance.getHttpServer())
        .get(`${CONVERSATIONS_URL}/${conversationId}/g1/syncnotes/imports`)
        .set('Cookie', `${SESSION_COOKIE_NAME}=${ownerSessionToken}`);

      expect(listed.status).toBe(HttpStatus.OK);
      expect(listed.body).toHaveLength(1);
      expect(listed.body[0]).toMatchObject({
        importId,
        documentId,
        documentName: 'apuntes-restart.pdf',
        operationId,
        status: NotesImportStatus.QUEUED,
      });
      expect(g1ExecuteMock).toHaveBeenCalledTimes(1);

      const otherListed = await request(restartedInstance.getHttpServer())
        .get(`${CONVERSATIONS_URL}/${conversationId}/g1/syncnotes/imports`)
        .set('Cookie', `${SESSION_COOKIE_NAME}=${otherSessionToken}`);
      expect(otherListed.status).toBe(HttpStatus.NOT_FOUND);

      const refreshed = await request(restartedInstance.getHttpServer())
        .get(`${CONVERSATIONS_URL}/${conversationId}/g1/syncnotes/imports/${importId}/status`)
        .set('Cookie', `${SESSION_COOKIE_NAME}=${ownerSessionToken}`);
      expect(refreshed.status).toBe(HttpStatus.OK);
      expect(refreshed.body).toMatchObject({
        importId,
        operationId,
        status: NotesImportStatus.SUCCEEDED,
        materialId: 'mat-db-final-1',
      });
      expect(g1ExecuteMock).toHaveBeenCalledTimes(2);
    } finally {
      await restartedInstance.close();
    }

    // Third restart verifies the updated succeeded status persisted in PostgreSQL.
    const thirdInstance = await bootChatApi(
      undefined,
      { execute: g1ExecuteMock },
      fakeDocumentsUseCase,
    );
    try {
      const listedAfterRefresh = await request(thirdInstance.getHttpServer())
        .get(`${CONVERSATIONS_URL}/${conversationId}/g1/syncnotes/imports`)
        .set('Cookie', `${SESSION_COOKIE_NAME}=${ownerSessionToken}`);
      expect(listedAfterRefresh.status).toBe(HttpStatus.OK);
      expect(listedAfterRefresh.body).toHaveLength(1);
      expect(listedAfterRefresh.body[0]).toMatchObject({
        importId,
        status: NotesImportStatus.SUCCEEDED,
        materialId: 'mat-db-final-1',
      });
      expect(g1ExecuteMock).toHaveBeenCalledTimes(2);
    } finally {
      await thirdInstance.close();
    }
  });
});
