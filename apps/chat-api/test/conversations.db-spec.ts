import { randomUUID } from 'node:crypto';
import { HttpStatus, INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AppModule } from '../src/app.module.js';
import { SESSION_COOKIE_NAME } from '../src/auth/auth.constants.js';
import { SessionUseCase } from '../src/auth/application/session.use-case.js';
import { EnvKey } from '../src/common/constants/app.constants.js';
import {
  ChatMessageRole,
  ConversationErrorCode,
} from '../src/conversations/conversations.constants.js';
import { PrismaService } from '../src/prisma/prisma.service.js';

const hasDatabaseUrl = Boolean(process.env[EnvKey.CHAT_DATABASE_URL]);
const CONVERSATIONS_URL = '/conversations';

async function bootChatApi(): Promise<INestApplication> {
  const moduleFixture: TestingModule = await Test.createTestingModule({
    imports: [AppModule],
  }).compile();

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

  it('should persist conversation and ordered messages across a chat-api restart and isolate other users', async () => {
    let conversationId: string;

    // 1. First chat-api instance: owner creates conversation and sends two messages.
    const firstInstance = await bootChatApi();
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
      expect(firstMsg.body).toMatchObject({
        role: ChatMessageRole.USER,
        sequence: 1,
        content: 'Mensaje uno antes del reinicio',
      });

      const secondMsg = await request(firstInstance.getHttpServer())
        .post(`${CONVERSATIONS_URL}/${conversationId}/messages`)
        .set('Cookie', `${SESSION_COOKIE_NAME}=${ownerSessionToken}`)
        .send({ content: 'Mensaje dos antes del reinicio' });

      expect(secondMsg.status).toBe(HttpStatus.CREATED);
      expect(secondMsg.body).toMatchObject({
        role: ChatMessageRole.USER,
        sequence: 2,
        content: 'Mensaje dos antes del reinicio',
      });
    } finally {
      await firstInstance.close();
    }

    // 2. Second chat-api instance (simulated full service restart): owner recovers data, other user is isolated.
    const restartedInstance = await bootChatApi();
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
        1, 2,
      ]);
      expect(ownerDetail.body.messages.map((m: { content: string }) => m.content)).toEqual([
        'Mensaje uno antes del reinicio',
        'Mensaje dos antes del reinicio',
      ]);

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
});
