import { randomUUID } from 'node:crypto';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { HttpStatus, type INestApplication } from '@nestjs/common';
import { Test, type TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AppModule } from '../app.module.js';
import { SESSION_COOKIE_NAME } from '../auth/auth.constants.js';
import { SessionUseCase } from '../auth/application/session.use-case.js';
import { EnvKey } from '../common/constants/app.constants.js';
import { PrismaService } from '../prisma/prisma.service.js';
import {
  AllowedDocumentMediaType,
  DocumentErrorCode,
  DocumentPurpose,
} from './documents.constants.js';

const hasDatabaseUrl = Boolean(process.env[EnvKey.CHAT_DATABASE_URL]);
const DOCUMENTS_URL = '/documents';
const PDF_CONTENT = Buffer.concat([
  Buffer.from('%PDF-1.7\n'),
  Buffer.from('Persisted private PDF content across restart.\n%%EOF\n'),
]);

async function bootChatApi(): Promise<INestApplication> {
  const moduleFixture: TestingModule = await Test.createTestingModule({
    imports: [AppModule],
  }).compile();

  const app = moduleFixture.createNestApplication();
  await app.init();
  return app;
}

describe.skipIf(!hasDatabaseUrl)('Private documents DB + filesystem persistence (db)', () => {
  let tempStorageDir: string;
  let previousStorageDirEnv: string | undefined;
  let ownerUserId: string;
  let otherUserId: string;
  let ownerSessionToken: string;
  let otherSessionToken: string;

  beforeAll(async () => {
    tempStorageDir = mkdtempSync(path.join(os.tmpdir(), 'aura-chat-docs-db-'));
    previousStorageDirEnv = process.env[EnvKey.CHAT_DOCUMENT_STORAGE_DIR];
    process.env[EnvKey.CHAT_DOCUMENT_STORAGE_DIR] = tempStorageDir;

    const setupApp = await bootChatApi();
    try {
      const prisma = setupApp.get(PrismaService);
      const sessionUseCase = setupApp.get(SessionUseCase);

      const owner = await prisma.user.create({
        data: {
          googleSub: `docs-db-owner-${randomUUID()}`,
          email: 'owner-docs-db@est.ucab.edu.ve',
          displayName: 'Docs Owner DB',
        },
      });
      const other = await prisma.user.create({
        data: {
          googleSub: `docs-db-other-${randomUUID()}`,
          email: 'other-docs-db@est.ucab.edu.ve',
          displayName: 'Docs Other DB',
        },
      });

      ownerUserId = owner.id;
      otherUserId = other.id;

      ownerSessionToken = (await sessionUseCase.createSession(ownerUserId)).token;
      otherSessionToken = (await sessionUseCase.createSession(otherUserId)).token;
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
      if (previousStorageDirEnv === undefined) {
        delete process.env[EnvKey.CHAT_DOCUMENT_STORAGE_DIR];
      } else {
        process.env[EnvKey.CHAT_DOCUMENT_STORAGE_DIR] = previousStorageDirEnv;
      }
      rmSync(tempStorageDir, { recursive: true, force: true });
    }
  });

  it('should persist DB row and bytes across module restart and remove both on delete', async () => {
    let documentId: string;

    // 1. Upload document on first chat-api instance.
    const firstInstance = await bootChatApi();
    try {
      const upload = await request(firstInstance.getHttpServer())
        .post(DOCUMENTS_URL)
        .set('Cookie', `${SESSION_COOKIE_NAME}=${ownerSessionToken}`)
        .field('purpose', DocumentPurpose.ACADEMIC_SCHEDULE_IMPORT)
        .attach('file', PDF_CONTENT, {
          filename: 'horario-persistido.pdf',
          contentType: AllowedDocumentMediaType.PDF,
        });

      expect(upload.status).toBe(HttpStatus.CREATED);
      documentId = upload.body.documentId as string;
      expect(upload.body).not.toHaveProperty('storageKey');
      expect(JSON.stringify(upload.body)).not.toContain(tempStorageDir);

      expect(existsSync(path.join(tempStorageDir, `${documentId}.pdf`))).toBe(true);
      expect(existsSync(path.join(tempStorageDir, `${documentId}.meta.json`))).toBe(true);

      const prisma = firstInstance.get(PrismaService);
      const row = await prisma.storedDocument.findUnique({ where: { id: documentId } });
      expect(row).not.toBeNull();
      expect(row?.ownerId).toBe(ownerUserId);
      expect(row?.storageKey).toBe(`${documentId}.pdf`);
    } finally {
      await firstInstance.close();
    }

    // 2. Restart module and verify metadata, bytes, isolation, and deletion.
    const restartedInstance = await bootChatApi();
    try {
      const meta = await request(restartedInstance.getHttpServer())
        .get(`${DOCUMENTS_URL}/${documentId}`)
        .set('Cookie', `${SESSION_COOKIE_NAME}=${ownerSessionToken}`);

      expect(meta.status).toBe(HttpStatus.OK);
      expect(meta.body).toMatchObject({
        documentId,
        fileName: 'horario-persistido.pdf',
        purpose: DocumentPurpose.ACADEMIC_SCHEDULE_IMPORT,
        sizeBytes: PDF_CONTENT.length,
      });

      const download = await request(restartedInstance.getHttpServer())
        .get(`${DOCUMENTS_URL}/${documentId}/content`)
        .set('Cookie', `${SESSION_COOKIE_NAME}=${ownerSessionToken}`)
        .buffer(true)
        .parse((res, callback) => {
          const chunks: Buffer[] = [];
          res.on('data', (chunk: Buffer) => chunks.push(chunk));
          res.on('end', () => callback(null, Buffer.concat(chunks)));
        });

      expect(download.status).toBe(HttpStatus.OK);
      expect(Buffer.compare(download.body as Buffer, PDF_CONTENT)).toBe(0);

      const otherUserRead = await request(restartedInstance.getHttpServer())
        .get(`${DOCUMENTS_URL}/${documentId}`)
        .set('Cookie', `${SESSION_COOKIE_NAME}=${otherSessionToken}`);
      expect(otherUserRead.status).toBe(HttpStatus.NOT_FOUND);
      expect(otherUserRead.body.code).toBe(DocumentErrorCode.DOCUMENT_NOT_FOUND);

      const otherUserContent = await request(restartedInstance.getHttpServer())
        .get(`${DOCUMENTS_URL}/${documentId}/content`)
        .set('Cookie', `${SESSION_COOKIE_NAME}=${otherSessionToken}`);
      expect(otherUserContent.status).toBe(HttpStatus.NOT_FOUND);
      expect(otherUserContent.body.code).toBe(DocumentErrorCode.DOCUMENT_NOT_FOUND);

      const otherUserDelete = await request(restartedInstance.getHttpServer())
        .delete(`${DOCUMENTS_URL}/${documentId}`)
        .set('Cookie', `${SESSION_COOKIE_NAME}=${otherSessionToken}`);
      expect(otherUserDelete.status).toBe(HttpStatus.NOT_FOUND);
      expect(otherUserDelete.body.code).toBe(DocumentErrorCode.DOCUMENT_NOT_FOUND);

      const prisma = restartedInstance.get(PrismaService);
      const rowAfterOtherDelete = await prisma.storedDocument.findUnique({
        where: { id: documentId },
      });
      expect(rowAfterOtherDelete).not.toBeNull();
      expect(existsSync(path.join(tempStorageDir, `${documentId}.pdf`))).toBe(true);
      expect(existsSync(path.join(tempStorageDir, `${documentId}.meta.json`))).toBe(true);

      const deleted = await request(restartedInstance.getHttpServer())
        .delete(`${DOCUMENTS_URL}/${documentId}`)
        .set('Cookie', `${SESSION_COOKIE_NAME}=${ownerSessionToken}`);
      expect(deleted.status).toBe(HttpStatus.NO_CONTENT);

      expect(existsSync(path.join(tempStorageDir, `${documentId}.pdf`))).toBe(false);
      expect(existsSync(path.join(tempStorageDir, `${documentId}.meta.json`))).toBe(false);

      const deletedRow = await prisma.storedDocument.findUnique({ where: { id: documentId } });
      expect(deletedRow).toBeNull();

      const afterDelete = await request(restartedInstance.getHttpServer())
        .get(`${DOCUMENTS_URL}/${documentId}`)
        .set('Cookie', `${SESSION_COOKIE_NAME}=${ownerSessionToken}`);
      expect(afterDelete.status).toBe(HttpStatus.NOT_FOUND);

      const afterDeleteContent = await request(restartedInstance.getHttpServer())
        .get(`${DOCUMENTS_URL}/${documentId}/content`)
        .set('Cookie', `${SESSION_COOKIE_NAME}=${ownerSessionToken}`);
      expect(afterDeleteContent.status).toBe(HttpStatus.NOT_FOUND);
    } finally {
      await restartedInstance.close();
    }
  });
});
