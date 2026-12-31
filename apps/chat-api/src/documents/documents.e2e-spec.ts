import { createHash, createHmac, randomUUID } from 'node:crypto';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { HttpStatus, type INestApplication } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { Test, type TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ErrorCode as AuthErrorCode,
  GOOGLE_IDENTITY_PROVIDER,
  SESSION_COOKIE_NAME,
  SESSION_REPOSITORY,
} from '../auth/auth.constants.js';
import { AuthModule } from '../auth/auth.module.js';
import type { GoogleIdentityProviderPort } from '../auth/application/google-identity-provider.port.js';
import type { SessionRepositoryPort } from '../auth/application/session.repository.port.js';
import type { CreateSessionInput, StoredSessionWithUser } from '../auth/domain/session.types.js';
import { hashSessionToken } from '../auth/domain/session.validator.js';
import { EnvKey } from '../common/constants/app.constants.js';
import {
  createSwaggerDocument,
  SESSION_COOKIE_AUTH_NAME,
  setupSwagger,
} from '../common/swagger/swagger.setup.js';
import { ChatUserRole } from '../conversations/conversations.constants.js';
import { PrismaModule } from '../prisma/prisma.module.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type { DocumentsRepositoryPort } from './application/documents.repository.port.js';
import {
  AllowedDocumentExtension,
  AllowedDocumentMediaType,
  DOCUMENT_ERROR_MESSAGES,
  DOCUMENTS_REPOSITORY,
  DocumentErrorCode,
  DocumentPurpose,
  MILLISECONDS_PER_DAY,
} from './documents.constants.js';
import { DocumentsModule } from './documents.module.js';
import type { CreateStoredDocumentInput, StoredDocumentRecord } from './domain/documents.types.js';

const DOCUMENTS_URL = '/documents';
const OWNER_ID = '00000000-0000-4000-8000-000000000001';
const OTHER_USER_ID = '00000000-0000-4000-8000-000000000002';
const OWNER_SESSION_TOKEN = 'documents-owner-session-token';
const OTHER_SESSION_TOKEN = 'documents-other-session-token';
const MISSING_DOCUMENT_ID = '00000000-0000-4000-8000-000000000999';
const TEST_MAX_BYTES = 2048;
const INTERNAL_SECRET = 'test-internal-document-secret-at-least-32-chars';

const VALID_PDF_BYTES = Buffer.concat([
  Buffer.from('%PDF-1.7\n'),
  Buffer.from('1 0 obj\n<< /Type /Catalog >>\nendobj\n%%EOF\n'),
]);
const VALID_XLSX_BYTES = Buffer.concat([
  Buffer.from([0x50, 0x4b, 0x03, 0x04]),
  Buffer.from('mock-xlsx-content-for-testing'),
]);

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

describe('Private documents endpoints (e2e)', () => {
  let app: INestApplication;
  let tempDir: string;
  let previousStorageDirEnv: string | undefined;
  let sessions: Map<string, StoredSessionWithUser>;
  let documents: Map<string, StoredDocumentRecord>;
  let configValues: Record<string, unknown>;
  let failNextRepoCreate = false;

  beforeEach(async () => {
    tempDir = mkdtempSync(path.join(os.tmpdir(), 'aura-chat-docs-e2e-'));
    previousStorageDirEnv = process.env[EnvKey.CHAT_DOCUMENT_STORAGE_DIR];
    delete process.env[EnvKey.CHAT_DOCUMENT_STORAGE_DIR];
    sessions = new Map<string, StoredSessionWithUser>();
    documents = new Map<string, StoredDocumentRecord>();
    failNextRepoCreate = false;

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

    const fakeDocumentsRepository: DocumentsRepositoryPort = {
      async create(input: CreateStoredDocumentInput): Promise<StoredDocumentRecord> {
        if (failNextRepoCreate) {
          failNextRepoCreate = false;
          throw new Error('Simulated DB write failure');
        }
        const record: StoredDocumentRecord = { ...input };
        documents.set(record.id, record);
        return record;
      },
      async findByIdAndOwner(
        documentId: string,
        ownerId: string,
      ): Promise<StoredDocumentRecord | null> {
        const record = documents.get(documentId);
        if (!record || record.ownerId !== ownerId) {
          return null;
        }
        return record;
      },
      async listRecentActiveByOwner(
        ownerId: string,
        limit: number,
        now: Date,
      ): Promise<StoredDocumentRecord[]> {
        return Array.from(documents.values())
          .filter((record) => record.ownerId === ownerId && record.expiresAt.getTime() > now.getTime())
          .sort((left, right) => right.createdAt.getTime() - left.createdAt.getTime())
          .slice(0, limit);
      },
      async deleteByIdAndOwner(documentId: string, ownerId: string): Promise<boolean> {
        const record = documents.get(documentId);
        if (!record || record.ownerId !== ownerId) {
          return false;
        }
        return documents.delete(documentId);
      },
    };

    configValues = {
      [EnvKey.AURA_DELEGATED_TOKEN_SECRET]: INTERNAL_SECRET,
      [EnvKey.CHAT_DOCUMENT_STORAGE_DIR]: tempDir,
      [EnvKey.CHAT_MAX_DOCUMENT_BYTES]: TEST_MAX_BYTES,
      [EnvKey.CHAT_DOCUMENT_RETENTION_DAYS]: 30,
    };

    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({ isGlobal: true, ignoreEnvFile: true }),
        PrismaModule,
        AuthModule,
        DocumentsModule,
      ],
    })
      .overrideProvider(GOOGLE_IDENTITY_PROVIDER)
      .useValue(fakeProvider)
      .overrideProvider(SESSION_REPOSITORY)
      .useValue(fakeSessionRepository)
      .overrideProvider(DOCUMENTS_REPOSITORY)
      .useValue(fakeDocumentsRepository)
      .overrideProvider(PrismaService)
      .useValue({})
      .overrideProvider(ConfigService)
      .useValue({ get: (key: string) => configValues[key] })
      .compile();

    app = moduleFixture.createNestApplication();
    setupSwagger(app);
    await app.init();
  });

  afterEach(async () => {
    await app.close();
    if (previousStorageDirEnv === undefined) {
      delete process.env[EnvKey.CHAT_DOCUMENT_STORAGE_DIR];
    } else {
      process.env[EnvKey.CHAT_DOCUMENT_STORAGE_DIR] = previousStorageDirEnv;
    }
    rmSync(tempDir, { recursive: true, force: true });
  });

  it('should serve only owned study bytes with a fresh signed service request', async () => {
    const upload = await request(app.getHttpServer())
      .post(DOCUMENTS_URL)
      .set('Cookie', `${SESSION_COOKIE_NAME}=${OWNER_SESSION_TOKEN}`)
      .field('purpose', DocumentPurpose.ACADEMIC_NOTES)
      .attach('file', VALID_PDF_BYTES, {
        filename: 'notes.pdf',
        contentType: AllowedDocumentMediaType.PDF,
      })
      .expect(HttpStatus.CREATED);
    const documentId = upload.body.documentId as string;
    const url = `/internal/documents/${documentId}/content`;
    const signedRequest = (ownerId: string, time = String(Date.now())) => ({
      'x-aura-document-owner': ownerId,
      'x-aura-document-time': time,
      'x-aura-document-signature': createHmac('sha256', INTERNAL_SECRET)
        .update(`aura.internal-document-read.v1\n${documentId}\n${ownerId}\n${time}`)
        .digest('hex'),
    });

    await request(app.getHttpServer()).get(url).expect(HttpStatus.UNAUTHORIZED);
    await request(app.getHttpServer())
      .get(url)
      .set(signedRequest(OWNER_ID, String(Date.now() - 60_000)))
      .expect(HttpStatus.UNAUTHORIZED);
    await request(app.getHttpServer())
      .get(url)
      .set({ ...signedRequest(OWNER_ID), 'x-aura-document-signature': '0'.repeat(64) })
      .expect(HttpStatus.UNAUTHORIZED);
    await request(app.getHttpServer())
      .get(url)
      .set(signedRequest(OTHER_USER_ID))
      .expect(HttpStatus.NOT_FOUND);
    const success = await request(app.getHttpServer())
      .get(url)
      .set(signedRequest(OWNER_ID))
      .expect(HttpStatus.OK);
    expect(success.body).toEqual(VALID_PDF_BYTES);
    expect(success.headers['x-aura-document-checksum']).toBe(upload.body.checksumSha256);
  });

  it('should enforce strict purpose separation between schedule and study internal document reads', async () => {
    const studyUpload = await request(app.getHttpServer())
      .post(DOCUMENTS_URL)
      .set('Cookie', `${SESSION_COOKIE_NAME}=${OWNER_SESSION_TOKEN}`)
      .field('purpose', DocumentPurpose.STUDY)
      .attach('file', VALID_PDF_BYTES, {
        filename: 'apuntes-estudio.pdf',
        contentType: AllowedDocumentMediaType.PDF,
      })
      .expect(HttpStatus.CREATED);
    const scheduleUpload = await request(app.getHttpServer())
      .post(DOCUMENTS_URL)
      .set('Cookie', `${SESSION_COOKIE_NAME}=${OWNER_SESSION_TOKEN}`)
      .field('purpose', DocumentPurpose.ACADEMIC_SCHEDULE_IMPORT)
      .attach('file', VALID_PDF_BYTES, {
        filename: 'horario-real.pdf',
        contentType: AllowedDocumentMediaType.PDF,
      })
      .expect(HttpStatus.CREATED);

    const studyId = studyUpload.body.documentId as string;
    const scheduleId = scheduleUpload.body.documentId as string;
    const signedStudyHeaders = (documentId: string, ownerId: string, time = String(Date.now())) => ({
      'x-aura-document-owner': ownerId,
      'x-aura-document-time': time,
      'x-aura-document-signature': createHmac('sha256', INTERNAL_SECRET)
        .update(`aura.internal-document-read.v1\n${documentId}\n${ownerId}\n${time}`)
        .digest('hex'),
    });
    const signedScheduleHeaders = (
      documentId: string,
      ownerId: string,
      time = String(Date.now()),
    ) => ({
      'x-aura-document-owner': ownerId,
      'x-aura-document-time': time,
      'x-aura-document-purpose': DocumentPurpose.ACADEMIC_SCHEDULE_IMPORT,
      'x-aura-document-signature': createHmac('sha256', INTERNAL_SECRET)
        .update(
          `aura.internal-document-read.v1\n${documentId}\n${ownerId}\n${time}\n${DocumentPurpose.ACADEMIC_SCHEDULE_IMPORT}`,
        )
        .digest('hex'),
    });

    // Schedule descriptor and bytes succeed with signed academic_schedule_import purpose.
    const scheduleDescriptor = await request(app.getHttpServer())
      .get(`/internal/documents/${scheduleId}`)
      .set(signedScheduleHeaders(scheduleId, OWNER_ID))
      .expect(HttpStatus.OK);
    expect(scheduleDescriptor.body).toEqual({
      documentId: scheduleId,
      fileName: 'horario-real.pdf',
      mediaType: AllowedDocumentMediaType.PDF,
      extension: AllowedDocumentExtension.PDF,
      sizeBytes: VALID_PDF_BYTES.length,
      checksumSha256: scheduleUpload.body.checksumSha256,
      purpose: DocumentPurpose.ACADEMIC_SCHEDULE_IMPORT,
      createdAt: scheduleUpload.body.createdAt,
      expiresAt: scheduleUpload.body.expiresAt,
    });
    expect(JSON.stringify(scheduleDescriptor.body)).not.toContain('storageKey');
    expect(scheduleDescriptor.headers['cache-control']).toBe('no-store');
    expect(scheduleDescriptor.headers['x-content-type-options']).toBe('nosniff');
    expect(scheduleDescriptor.headers['x-aura-document-purpose']).toBe(
      DocumentPurpose.ACADEMIC_SCHEDULE_IMPORT,
    );

    const scheduleContent = await request(app.getHttpServer())
      .get(`/internal/documents/${scheduleId}/content`)
      .set(signedScheduleHeaders(scheduleId, OWNER_ID))
      .expect(HttpStatus.OK);
    expect(scheduleContent.body).toEqual(VALID_PDF_BYTES);
    expect(scheduleContent.headers['x-aura-document-checksum']).toBe(
      scheduleUpload.body.checksumSha256,
    );
    expect(scheduleContent.headers['x-aura-document-purpose']).toBe(
      DocumentPurpose.ACADEMIC_SCHEDULE_IMPORT,
    );

    // SyncNotes (no purpose header) cannot read schedule documents (descriptor or content).
    await request(app.getHttpServer())
      .get(`/internal/documents/${scheduleId}`)
      .set(signedStudyHeaders(scheduleId, OWNER_ID))
      .expect(HttpStatus.FORBIDDEN);
    await request(app.getHttpServer())
      .get(`/internal/documents/${scheduleId}/content`)
      .set(signedStudyHeaders(scheduleId, OWNER_ID))
      .expect(HttpStatus.FORBIDDEN);

    // SyncAcademia cannot read study documents (descriptor or content).
    await request(app.getHttpServer())
      .get(`/internal/documents/${studyId}`)
      .set(signedScheduleHeaders(studyId, OWNER_ID))
      .expect(HttpStatus.FORBIDDEN);
    await request(app.getHttpServer())
      .get(`/internal/documents/${studyId}/content`)
      .set(signedScheduleHeaders(studyId, OWNER_ID))
      .expect(HttpStatus.FORBIDDEN);

    // Adding purpose header without re-signing fails with 401.
    await request(app.getHttpServer())
      .get(`/internal/documents/${scheduleId}/content`)
      .set({
        ...signedStudyHeaders(scheduleId, OWNER_ID),
        'x-aura-document-purpose': DocumentPurpose.ACADEMIC_SCHEDULE_IMPORT,
      })
      .expect(HttpStatus.UNAUTHORIZED);

    // Unsupported purpose header fails with 403.
    await request(app.getHttpServer())
      .get(`/internal/documents/${scheduleId}/content`)
      .set({
        ...signedScheduleHeaders(scheduleId, OWNER_ID),
        'x-aura-document-purpose': DocumentPurpose.STUDY,
      })
      .expect(HttpStatus.FORBIDDEN);

    // Foreign owner receives 404 on both descriptor and content.
    await request(app.getHttpServer())
      .get(`/internal/documents/${scheduleId}`)
      .set(signedScheduleHeaders(scheduleId, OTHER_USER_ID))
      .expect(HttpStatus.NOT_FOUND);
    await request(app.getHttpServer())
      .get(`/internal/documents/${scheduleId}/content`)
      .set(signedScheduleHeaders(scheduleId, OTHER_USER_ID))
      .expect(HttpStatus.NOT_FOUND);
  });

  it('should reject unauthenticated requests to all document endpoints with 401', async () => {
    const uploadResponse = await request(app.getHttpServer())
      .post(DOCUMENTS_URL)
      .attach('file', VALID_PDF_BYTES, {
        filename: 'apunte.pdf',
        contentType: AllowedDocumentMediaType.PDF,
      });
    const metadataResponse = await request(app.getHttpServer()).get(
      `${DOCUMENTS_URL}/${MISSING_DOCUMENT_ID}`,
    );
    const contentResponse = await request(app.getHttpServer()).get(
      `${DOCUMENTS_URL}/${MISSING_DOCUMENT_ID}/content`,
    );
    const deleteResponse = await request(app.getHttpServer()).delete(
      `${DOCUMENTS_URL}/${MISSING_DOCUMENT_ID}`,
    );

    for (const response of [uploadResponse, metadataResponse, contentResponse, deleteResponse]) {
      expect(response.status).toBe(HttpStatus.UNAUTHORIZED);
      expect(response.body.code).toBe(AuthErrorCode.SESSION_REQUIRED);
    }
  });

  it('should upload valid PDF and XLSX, write sidecar JSON, allow owner read/download/delete, and never leak storageKey or absolute paths', async () => {
    const pdfUpload = await request(app.getHttpServer())
      .post(DOCUMENTS_URL)
      .set('Cookie', `${SESSION_COOKIE_NAME}=${OWNER_SESSION_TOKEN}`)
      .field('purpose', DocumentPurpose.ACADEMIC_NOTES)
      .attach('file', VALID_PDF_BYTES, {
        filename: 'Apuntes Nube.pdf',
        contentType: AllowedDocumentMediaType.PDF,
      });

    expect(pdfUpload.status).toBe(HttpStatus.CREATED);
    const pdfDocId = pdfUpload.body.documentId as string;
    expect(pdfDocId).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i,
    );
    expect(pdfUpload.body).toEqual({
      documentId: pdfDocId,
      fileName: 'Apuntes Nube.pdf',
      mediaType: AllowedDocumentMediaType.PDF,
      extension: AllowedDocumentExtension.PDF,
      sizeBytes: VALID_PDF_BYTES.length,
      checksumSha256: createHash('sha256').update(VALID_PDF_BYTES).digest('hex'),
      purpose: DocumentPurpose.ACADEMIC_NOTES,
      createdAt: expect.any(String),
      expiresAt: expect.any(String),
    });
    expect(JSON.stringify(pdfUpload.body)).not.toContain('storageKey');
    expect(JSON.stringify(pdfUpload.body)).not.toContain(tempDir);

    // Sidecar JSON exists on disk with UUID-derived filename and required metadata.
    const sidecarPath = path.join(tempDir, `${pdfDocId}.meta.json`);
    const sidecar = JSON.parse(readFileSync(sidecarPath, 'utf8')) as Record<string, unknown>;
    expect(sidecar).toMatchObject({
      ownerId: OWNER_ID,
      documentId: pdfDocId,
      purpose: DocumentPurpose.ACADEMIC_NOTES,
      mediaType: AllowedDocumentMediaType.PDF,
      extension: AllowedDocumentExtension.PDF,
      checksumSha256: pdfUpload.body.checksumSha256,
      expiresAt: pdfUpload.body.expiresAt,
    });

    // Valid XLSX upload defaults purpose to "study".
    const xlsxUpload = await request(app.getHttpServer())
      .post(DOCUMENTS_URL)
      .set('Cookie', `${SESSION_COOKIE_NAME}=${OWNER_SESSION_TOKEN}`)
      .attach('file', VALID_XLSX_BYTES, {
        filename: 'horario-semestre.xlsx',
        contentType: AllowedDocumentMediaType.XLSX,
      });

    expect(xlsxUpload.status).toBe(HttpStatus.CREATED);
    expect(xlsxUpload.body).toMatchObject({
      fileName: 'horario-semestre.xlsx',
      mediaType: AllowedDocumentMediaType.XLSX,
      extension: AllowedDocumentExtension.XLSX,
      sizeBytes: VALID_XLSX_BYTES.length,
      purpose: DocumentPurpose.STUDY,
    });
    expect(JSON.stringify(xlsxUpload.body)).not.toContain('storageKey');
    expect(JSON.stringify(xlsxUpload.body)).not.toContain(tempDir);

    // Owner reads metadata.
    const ownerMeta = await request(app.getHttpServer())
      .get(`${DOCUMENTS_URL}/${pdfDocId}`)
      .set('Cookie', `${SESSION_COOKIE_NAME}=${OWNER_SESSION_TOKEN}`);

    expect(ownerMeta.status).toBe(HttpStatus.OK);
    expect(ownerMeta.body).toEqual(pdfUpload.body);
    expect(ownerMeta.body).not.toHaveProperty('storageKey');
    expect(JSON.stringify(ownerMeta.body)).not.toContain(tempDir);

    // Owner downloads raw bytes with hardened headers.
    const ownerContent = await request(app.getHttpServer())
      .get(`${DOCUMENTS_URL}/${pdfDocId}/content`)
      .set('Cookie', `${SESSION_COOKIE_NAME}=${OWNER_SESSION_TOKEN}`)
      .buffer(true)
      .parse((res, callback) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk: Buffer) => chunks.push(chunk));
        res.on('end', () => callback(null, Buffer.concat(chunks)));
      });

    expect(ownerContent.status).toBe(HttpStatus.OK);
    expect(ownerContent.headers['content-type']).toContain(AllowedDocumentMediaType.PDF);
    expect(ownerContent.headers['content-disposition']).toMatch(
      /^attachment; filename="Apuntes Nube\.pdf"/,
    );
    expect(ownerContent.headers['x-content-type-options']).toBe('nosniff');
    expect(ownerContent.headers['cache-control']).toBe('no-store');
    expect(Buffer.compare(ownerContent.body as Buffer, VALID_PDF_BYTES)).toBe(0);

    // Another user receives 404 for metadata, content, and delete without affecting the owner.
    const otherMeta = await request(app.getHttpServer())
      .get(`${DOCUMENTS_URL}/${pdfDocId}`)
      .set('Cookie', `${SESSION_COOKIE_NAME}=${OTHER_SESSION_TOKEN}`);
    const otherContent = await request(app.getHttpServer())
      .get(`${DOCUMENTS_URL}/${pdfDocId}/content`)
      .set('Cookie', `${SESSION_COOKIE_NAME}=${OTHER_SESSION_TOKEN}`);
    const otherDelete = await request(app.getHttpServer())
      .delete(`${DOCUMENTS_URL}/${pdfDocId}`)
      .set('Cookie', `${SESSION_COOKIE_NAME}=${OTHER_SESSION_TOKEN}`);

    for (const res of [otherMeta, otherContent, otherDelete]) {
      expect(res.status).toBe(HttpStatus.NOT_FOUND);
      expect(res.body.code).toBe(DocumentErrorCode.DOCUMENT_NOT_FOUND);
    }

    // Owner deletes the document (204) and subsequent reads return 404; files removed from disk.
    const ownerDelete = await request(app.getHttpServer())
      .delete(`${DOCUMENTS_URL}/${pdfDocId}`)
      .set('Cookie', `${SESSION_COOKIE_NAME}=${OWNER_SESSION_TOKEN}`);
    expect(ownerDelete.status).toBe(HttpStatus.NO_CONTENT);

    const remainingFiles = readdirSync(tempDir);
    expect(remainingFiles.some((name) => name.startsWith(pdfDocId))).toBe(false);

    const metaAfterDelete = await request(app.getHttpServer())
      .get(`${DOCUMENTS_URL}/${pdfDocId}`)
      .set('Cookie', `${SESSION_COOKIE_NAME}=${OWNER_SESSION_TOKEN}`);
    const contentAfterDelete = await request(app.getHttpServer())
      .get(`${DOCUMENTS_URL}/${pdfDocId}/content`)
      .set('Cookie', `${SESSION_COOKIE_NAME}=${OWNER_SESSION_TOKEN}`);

    expect(metaAfterDelete.status).toBe(HttpStatus.NOT_FOUND);
    expect(contentAfterDelete.status).toBe(HttpStatus.NOT_FOUND);
  });

  it('should reject invalid format, size, MIME/signature mismatch, empty file, bad purpose, and spoofed body fields', async () => {
    const missingFile = await request(app.getHttpServer())
      .post(DOCUMENTS_URL)
      .set('Cookie', `${SESSION_COOKIE_NAME}=${OWNER_SESSION_TOKEN}`);
    expect(missingFile.status).toBe(HttpStatus.BAD_REQUEST);
    expect(missingFile.body.code).toBe(DocumentErrorCode.DOCUMENT_REQUIRED);

    const emptyFile = await request(app.getHttpServer())
      .post(DOCUMENTS_URL)
      .set('Cookie', `${SESSION_COOKIE_NAME}=${OWNER_SESSION_TOKEN}`)
      .attach('file', Buffer.alloc(0), {
        filename: 'vacio.pdf',
        contentType: AllowedDocumentMediaType.PDF,
      });
    expect(emptyFile.status).toBe(HttpStatus.BAD_REQUEST);
    expect(emptyFile.body.code).toBe(DocumentErrorCode.DOCUMENT_EMPTY);

    const oversizedPdf = Buffer.concat([Buffer.from('%PDF-1.7\n'), Buffer.alloc(TEST_MAX_BYTES + 100, 0x41)]);
    const tooLarge = await request(app.getHttpServer())
      .post(DOCUMENTS_URL)
      .set('Cookie', `${SESSION_COOKIE_NAME}=${OWNER_SESSION_TOKEN}`)
      .attach('file', oversizedPdf, {
        filename: 'enorme.pdf',
        contentType: AllowedDocumentMediaType.PDF,
      });
    expect(tooLarge.status).toBe(HttpStatus.PAYLOAD_TOO_LARGE);
    expect(tooLarge.body.code).toBe(DocumentErrorCode.DOCUMENT_TOO_LARGE);

    const unsupportedFormat = await request(app.getHttpServer())
      .post(DOCUMENTS_URL)
      .set('Cookie', `${SESSION_COOKIE_NAME}=${OWNER_SESSION_TOKEN}`)
      .attach('file', Buffer.from('plain text'), {
        filename: 'notas.txt',
        contentType: 'text/plain',
      });
    expect(unsupportedFormat.status).toBe(HttpStatus.UNSUPPORTED_MEDIA_TYPE);
    expect(unsupportedFormat.body.code).toBe(DocumentErrorCode.DOCUMENT_UNSUPPORTED_MEDIA_TYPE);

    const badSignature = await request(app.getHttpServer())
      .post(DOCUMENTS_URL)
      .set('Cookie', `${SESSION_COOKIE_NAME}=${OWNER_SESSION_TOKEN}`)
      .attach('file', Buffer.from('not a pdf header'), {
        filename: 'falso.pdf',
        contentType: AllowedDocumentMediaType.PDF,
      });
    expect(badSignature.status).toBe(HttpStatus.UNPROCESSABLE_ENTITY);
    expect(badSignature.body.code).toBe(DocumentErrorCode.DOCUMENT_SIGNATURE_MISMATCH);

    const badPurpose = await request(app.getHttpServer())
      .post(DOCUMENTS_URL)
      .set('Cookie', `${SESSION_COOKIE_NAME}=${OWNER_SESSION_TOKEN}`)
      .field('purpose', 'arbitrary_purpose')
      .attach('file', VALID_PDF_BYTES, {
        filename: 'valido.pdf',
        contentType: AllowedDocumentMediaType.PDF,
      });
    expect(badPurpose.status).toBe(HttpStatus.BAD_REQUEST);
    expect(badPurpose.body.code).toBe(DocumentErrorCode.DOCUMENT_INVALID_PURPOSE);

    const spoofedBody = await request(app.getHttpServer())
      .post(DOCUMENTS_URL)
      .set('Cookie', `${SESSION_COOKIE_NAME}=${OWNER_SESSION_TOKEN}`)
      .field('ownerId', OTHER_USER_ID)
      .attach('file', VALID_PDF_BYTES, {
        filename: 'valido.pdf',
        contentType: AllowedDocumentMediaType.PDF,
      });
    expect(spoofedBody.status).toBe(HttpStatus.BAD_REQUEST);
    expect(spoofedBody.body.code).toBe(DocumentErrorCode.DOCUMENT_VALIDATION_ERROR);

    const invalidUuid = await request(app.getHttpServer())
      .get(`${DOCUMENTS_URL}/not-a-uuid`)
      .set('Cookie', `${SESSION_COOKIE_NAME}=${OWNER_SESSION_TOKEN}`);
    expect(invalidUuid.status).toBe(HttpStatus.BAD_REQUEST);
    expect(invalidUuid.body.code).toBe(DocumentErrorCode.DOCUMENT_INVALID_ID);
  });

  it('should accept a valid PDF of exactly TEST_MAX_BYTES and reject TEST_MAX_BYTES + 1 without writing new files', async () => {
    const exactMaxPdf = Buffer.concat([
      VALID_PDF_BYTES,
      Buffer.alloc(TEST_MAX_BYTES - VALID_PDF_BYTES.length, 0x20),
    ]);
    expect(exactMaxPdf.length).toBe(TEST_MAX_BYTES);

    const exactUpload = await request(app.getHttpServer())
      .post(DOCUMENTS_URL)
      .set('Cookie', `${SESSION_COOKIE_NAME}=${OWNER_SESSION_TOKEN}`)
      .attach('file', exactMaxPdf, {
        filename: 'exacto.pdf',
        contentType: AllowedDocumentMediaType.PDF,
      });
    expect(exactUpload.status).toBe(HttpStatus.CREATED);
    expect(exactUpload.body.sizeBytes).toBe(TEST_MAX_BYTES);

    const filesAfterExactUpload = readdirSync(tempDir).sort();

    const oversizedByOnePdf = Buffer.concat([exactMaxPdf, Buffer.from([0x20])]);
    expect(oversizedByOnePdf.length).toBe(TEST_MAX_BYTES + 1);

    const rejectedUpload = await request(app.getHttpServer())
      .post(DOCUMENTS_URL)
      .set('Cookie', `${SESSION_COOKIE_NAME}=${OWNER_SESSION_TOKEN}`)
      .attach('file', oversizedByOnePdf, {
        filename: 'excede-un-byte.pdf',
        contentType: AllowedDocumentMediaType.PDF,
      });
    expect(rejectedUpload.status).toBe(HttpStatus.PAYLOAD_TOO_LARGE);
    expect(rejectedUpload.body.code).toBe(DocumentErrorCode.DOCUMENT_TOO_LARGE);
    expect(rejectedUpload.body.message).toBe(
      DOCUMENT_ERROR_MESSAGES[DocumentErrorCode.DOCUMENT_TOO_LARGE],
    );
    expect(readdirSync(tempDir).sort()).toEqual(filesAfterExactUpload);
  });

  it('should reject XLSX bytes uploaded with PDF extension and MIME type without writing files', async () => {
    const disguisedPdf = await request(app.getHttpServer())
      .post(DOCUMENTS_URL)
      .set('Cookie', `${SESSION_COOKIE_NAME}=${OWNER_SESSION_TOKEN}`)
      .attach('file', VALID_XLSX_BYTES, {
        filename: 'apuntes.pdf',
        contentType: AllowedDocumentMediaType.PDF,
      });

    expect(disguisedPdf.status).toBe(HttpStatus.UNPROCESSABLE_ENTITY);
    expect(disguisedPdf.body.code).toBe(DocumentErrorCode.DOCUMENT_SIGNATURE_MISMATCH);
    expect(readdirSync(tempDir)).toEqual([]);
  });

  it('should expire a document based on CHAT_DOCUMENT_RETENTION_DAYS and still allow owner deletion', async () => {
    configValues[EnvKey.CHAT_DOCUMENT_RETENTION_DAYS] = 1;

    const uploaded = await request(app.getHttpServer())
      .post(DOCUMENTS_URL)
      .set('Cookie', `${SESSION_COOKIE_NAME}=${OWNER_SESSION_TOKEN}`)
      .field('purpose', DocumentPurpose.ACADEMIC_NOTES)
      .attach('file', VALID_PDF_BYTES, {
        filename: 'retencion.pdf',
        contentType: AllowedDocumentMediaType.PDF,
      });
    expect(uploaded.status).toBe(HttpStatus.CREATED);

    const documentId = uploaded.body.documentId as string;
    const createdAtMs = Date.parse(uploaded.body.createdAt as string);
    const expiresAtMs = Date.parse(uploaded.body.expiresAt as string);
    expect(expiresAtMs - createdAtMs).toBe(MILLISECONDS_PER_DAY);

    const ownerTokenHash = hashSessionToken(OWNER_SESSION_TOKEN);
    const ownerSession = sessions.get(ownerTokenHash);
    expect(ownerSession).toBeDefined();
    if (ownerSession) {
      sessions.set(ownerTokenHash, {
        ...ownerSession,
        expiresAt: new Date(expiresAtMs + 60 * 60 * 1000),
      });
    }

    try {
      vi.useFakeTimers({ toFake: ['Date'] });

      vi.setSystemTime(new Date(expiresAtMs - 1_000));
      const metaBeforeExpiry = await request(app.getHttpServer())
        .get(`${DOCUMENTS_URL}/${documentId}`)
        .set('Cookie', `${SESSION_COOKIE_NAME}=${OWNER_SESSION_TOKEN}`);
      expect(metaBeforeExpiry.status).toBe(HttpStatus.OK);

      vi.setSystemTime(new Date(expiresAtMs));
      const metaAtExpiry = await request(app.getHttpServer())
        .get(`${DOCUMENTS_URL}/${documentId}`)
        .set('Cookie', `${SESSION_COOKIE_NAME}=${OWNER_SESSION_TOKEN}`);
      expect(metaAtExpiry.status).toBe(HttpStatus.NOT_FOUND);
      expect(metaAtExpiry.body.code).toBe(DocumentErrorCode.DOCUMENT_NOT_FOUND);

      const contentAtExpiry = await request(app.getHttpServer())
        .get(`${DOCUMENTS_URL}/${documentId}/content`)
        .set('Cookie', `${SESSION_COOKIE_NAME}=${OWNER_SESSION_TOKEN}`);
      expect(contentAtExpiry.status).toBe(HttpStatus.GONE);
      expect(contentAtExpiry.body.code).toBe(DocumentErrorCode.DOCUMENT_EXPIRED);

      const simulatedTime = String(Date.now());
      const internalSignature = createHmac('sha256', INTERNAL_SECRET)
        .update(`aura.internal-document-read.v1\n${documentId}\n${OWNER_ID}\n${simulatedTime}`)
        .digest('hex');
      const internalReadAtExpiry = await request(app.getHttpServer())
        .get(`/internal/documents/${documentId}/content`)
        .set({
          'x-aura-document-owner': OWNER_ID,
          'x-aura-document-time': simulatedTime,
          'x-aura-document-signature': internalSignature,
        });
      expect(internalReadAtExpiry.status).toBe(HttpStatus.NOT_FOUND);

      const ownerDeleteAtExpiry = await request(app.getHttpServer())
        .delete(`${DOCUMENTS_URL}/${documentId}`)
        .set('Cookie', `${SESSION_COOKIE_NAME}=${OWNER_SESSION_TOKEN}`);
      expect(ownerDeleteAtExpiry.status).toBe(HttpStatus.NO_CONTENT);
      expect(readdirSync(tempDir).some((name) => name.startsWith(documentId))).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it('should return 404 on metadata and 410 without leaking bytes on content for an expired owner document, while returning 404 to another user', async () => {
    const uploaded = await request(app.getHttpServer())
      .post(DOCUMENTS_URL)
      .set('Cookie', `${SESSION_COOKIE_NAME}=${OWNER_SESSION_TOKEN}`)
      .attach('file', VALID_PDF_BYTES, {
        filename: 'expirado.pdf',
        contentType: AllowedDocumentMediaType.PDF,
      });
    expect(uploaded.status).toBe(HttpStatus.CREATED);
    const documentId = uploaded.body.documentId as string;

    const stored = documents.get(documentId)!;
    documents.set(documentId, {
      ...stored,
      expiresAt: new Date(Date.now() - 60_000),
    });

    const ownerMeta = await request(app.getHttpServer())
      .get(`${DOCUMENTS_URL}/${documentId}`)
      .set('Cookie', `${SESSION_COOKIE_NAME}=${OWNER_SESSION_TOKEN}`);
    expect(ownerMeta.status).toBe(HttpStatus.NOT_FOUND);
    expect(ownerMeta.body.code).toBe(DocumentErrorCode.DOCUMENT_NOT_FOUND);

    const ownerContent = await request(app.getHttpServer())
      .get(`${DOCUMENTS_URL}/${documentId}/content`)
      .set('Cookie', `${SESSION_COOKIE_NAME}=${OWNER_SESSION_TOKEN}`);
    expect(ownerContent.status).toBe(HttpStatus.GONE);
    expect(ownerContent.body.code).toBe(DocumentErrorCode.DOCUMENT_EXPIRED);
    expect(ownerContent.text).not.toContain('%PDF-');

    const otherContent = await request(app.getHttpServer())
      .get(`${DOCUMENTS_URL}/${documentId}/content`)
      .set('Cookie', `${SESSION_COOKIE_NAME}=${OTHER_SESSION_TOKEN}`);
    expect(otherContent.status).toBe(HttpStatus.NOT_FOUND);
    expect(otherContent.body.code).toBe(DocumentErrorCode.DOCUMENT_NOT_FOUND);
  });

  it('should roll back stored files when database persistence fails so no orphan files remain', async () => {
    failNextRepoCreate = true;

    const failedUpload = await request(app.getHttpServer())
      .post(DOCUMENTS_URL)
      .set('Cookie', `${SESSION_COOKIE_NAME}=${OWNER_SESSION_TOKEN}`)
      .attach('file', VALID_PDF_BYTES, {
        filename: 'rollback.pdf',
        contentType: AllowedDocumentMediaType.PDF,
      });

    expect(failedUpload.status).toBe(HttpStatus.INTERNAL_SERVER_ERROR);
    expect(failedUpload.body.code).toBe(DocumentErrorCode.DOCUMENT_STORAGE_ERROR);
    expect(readdirSync(tempDir)).toEqual([]);
    expect(documents.size).toBe(0);
  });

  it('should document all private document routes, DTOs, and error status codes in Swagger', () => {
    const document = createSwaggerDocument(app);

    expect(document.components?.securitySchemes).toHaveProperty(SESSION_COOKIE_AUTH_NAME);
    expect(document.paths).toHaveProperty('/documents');
    expect(document.paths).toHaveProperty('/documents/{documentId}');
    expect(document.paths).toHaveProperty('/documents/{documentId}/content');

    expect(document.paths['/documents']?.post?.responses).toMatchObject({
      '201': expect.any(Object),
      '400': expect.any(Object),
      '401': expect.any(Object),
      '413': expect.any(Object),
      '415': expect.any(Object),
      '422': expect.any(Object),
    });
    expect(document.paths['/documents/{documentId}']?.get?.responses).toMatchObject({
      '200': expect.any(Object),
      '400': expect.any(Object),
      '401': expect.any(Object),
      '404': expect.any(Object),
    });
    expect(document.paths['/documents/{documentId}/content']?.get?.responses).toMatchObject({
      '200': expect.any(Object),
      '400': expect.any(Object),
      '401': expect.any(Object),
      '404': expect.any(Object),
      '410': expect.any(Object),
    });
    expect(document.paths['/documents/{documentId}']?.delete?.responses).toMatchObject({
      '204': expect.any(Object),
      '400': expect.any(Object),
      '401': expect.any(Object),
      '404': expect.any(Object),
    });

    const schemas = document.components?.schemas ?? {};
    expect(schemas).toHaveProperty('UploadDocumentMultipartDto');
    expect(schemas).toHaveProperty('StoredDocumentDto');
    expect(schemas).toHaveProperty('DocumentErrorResponseDto');
  });
});
