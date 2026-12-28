import { randomUUID } from 'node:crypto';
import { HttpStatus, INestApplication } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ErrorCode as AuthErrorCode,
  GOOGLE_IDENTITY_PROVIDER,
  SESSION_COOKIE_NAME,
  SESSION_REPOSITORY,
} from '../src/auth/auth.constants.js';
import { AuthModule } from '../src/auth/auth.module.js';
import type { GoogleIdentityProviderPort } from '../src/auth/application/google-identity-provider.port.js';
import type { SessionRepositoryPort } from '../src/auth/application/session.repository.port.js';
import type { CreateSessionInput, StoredSessionWithUser } from '../src/auth/domain/session.types.js';
import { hashSessionToken } from '../src/auth/domain/session.validator.js';
import {
  createSwaggerDocument,
  SESSION_COOKIE_AUTH_NAME,
  setupSwagger,
  SWAGGER_DOCS_ROUTE,
} from '../src/common/swagger/swagger.setup.js';
import type { ConversationsRepositoryPort } from '../src/conversations/application/conversations.repository.port.js';
import {
  ChatMessageRole,
  ChatUserRole,
  CONVERSATIONS_REPOSITORY,
  ConversationErrorCode,
  INITIAL_MESSAGE_SEQUENCE,
} from '../src/conversations/conversations.constants.js';
import { ConversationsModule } from '../src/conversations/conversations.module.js';
import type {
  AddMessageInput,
  ChatUser,
  ConversationMessage,
  ConversationSummary,
  ConversationWithMessages,
  CreateConversationInput,
  GetOrCreateUserInput,
} from '../src/conversations/domain/conversations.types.js';
import { PrismaModule } from '../src/prisma/prisma.module.js';
import { PrismaService } from '../src/prisma/prisma.service.js';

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

  beforeEach(async () => {
    sessions = new Map<string, StoredSessionWithUser>();
    conversations = new Map<string, ConversationSummary>();
    messagesByConversation = new Map<string, ConversationMessage[]>();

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

    for (const response of [createResponse, listResponse, detailResponse, messageResponse]) {
      expect(response.status).toBe(HttpStatus.UNAUTHORIZED);
      expect(response.body.code).toBe(AuthErrorCode.SESSION_REQUIRED);
    }
  });

  it('should allow owner to create, list, send ordered messages, and retrieve conversation detail', async () => {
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

    const firstMessage = await request(app.getHttpServer())
      .post(`${CONVERSATIONS_URL}/${conversationId}/messages`)
      .set('Cookie', `${SESSION_COOKIE_NAME}=${OWNER_SESSION_TOKEN}`)
      .send({ content: '  Primer mensaje  ' });

    expect(firstMessage.status).toBe(HttpStatus.CREATED);
    expect(firstMessage.body).toMatchObject({
      conversationId,
      role: ChatMessageRole.USER,
      content: 'Primer mensaje',
      sequence: 1,
    });

    const secondMessage = await request(app.getHttpServer())
      .post(`${CONVERSATIONS_URL}/${conversationId}/messages`)
      .set('Cookie', `${SESSION_COOKIE_NAME}=${OWNER_SESSION_TOKEN}`)
      .send({ content: 'Segundo mensaje' });

    expect(secondMessage.status).toBe(HttpStatus.CREATED);
    expect(secondMessage.body).toMatchObject({
      conversationId,
      role: ChatMessageRole.USER,
      content: 'Segundo mensaje',
      sequence: 2,
    });

    const listResponse = await request(app.getHttpServer())
      .get(CONVERSATIONS_URL)
      .set('Cookie', `${SESSION_COOKIE_NAME}=${OWNER_SESSION_TOKEN}`);

    expect(listResponse.status).toBe(HttpStatus.OK);
    expect(listResponse.body).toHaveLength(1);
    expect(listResponse.body[0].id).toBe(conversationId);

    const detailResponse = await request(app.getHttpServer())
      .get(`${CONVERSATIONS_URL}/${conversationId}`)
      .set('Cookie', `${SESSION_COOKIE_NAME}=${OWNER_SESSION_TOKEN}`);

    expect(detailResponse.status).toBe(HttpStatus.OK);
    expect(detailResponse.body.id).toBe(conversationId);
    expect(detailResponse.body.ownerId).toBe(OWNER_ID);
    expect(detailResponse.body.messages.map((m: { sequence: number }) => m.sequence)).toEqual([
      1, 2,
    ]);
    expect(detailResponse.body.messages.map((m: { content: string }) => m.content)).toEqual([
      'Primer mensaje',
      'Segundo mensaje',
    ]);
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
    expect(
      document.paths['/conversations/{conversationId}/messages']?.post?.responses,
    ).toMatchObject({
      '201': expect.any(Object),
      '400': expect.any(Object),
      '401': expect.any(Object),
      '404': expect.any(Object),
    });

    const schemas = document.components?.schemas ?? {};
    expect(schemas).toHaveProperty('CreateConversationDto');
    expect(schemas).toHaveProperty('SendMessageDto');
    expect(schemas).toHaveProperty('ConversationSummaryDto');
    expect(schemas).toHaveProperty('ConversationMessageDto');
    expect(schemas).toHaveProperty('ConversationDetailDto');
    expect(schemas).toHaveProperty('ApiErrorResponseDto');
  });
});
