import { createHash, createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import { readFileSync } from 'node:fs';
import {
  createServer,
  type IncomingMessage,
  type Server,
  type ServerResponse,
} from 'node:http';
import type { AddressInfo } from 'node:net';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import {
  AcademicImportOperationStatus,
  AcademicImportOperationType,
  AcademicPeriodStatus,
  AcademicSourceType,
  PrismaClient,
} from '@prisma/client';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import {
  DelegatedAudience,
  DelegatedAuthDefaults,
  DelegatedAuthEnv,
  DelegatedScope,
  DelegatedUserRole,
  G1AuthMode,
} from '../common/auth/delegated-auth.constants.js';
import { ChatDocumentReader } from '../syncnotes/infrastructure/chat-document.reader.js';
import type { PrismaService as SyncnotesPrismaService } from '../syncnotes/infrastructure/prisma.service.js';
import { ImportOperationRunnerService } from './application/import-operation-runner.service.js';
import { DOCUMENT_STORAGE_PORT } from './application/ports/document-storage.port.js';
import {
  ScheduleImportPurpose,
  ScheduleOperationResponseStatus,
  StorageMode,
} from './domain/syncacademia.enums.js';
import { ChatDocumentStorageAdapter } from './infrastructure/adapters/chat-document-storage.adapter.js';
import { LocalDocumentStorageAdapter } from './infrastructure/adapters/local-document-storage.adapter.js';
import {
  ErrorCode,
  ScheduleStorageErrorCode,
} from './syncacademia.constants.js';
import { SyncacademiaModule } from './syncacademia.module.js';

const SHARED_SECRET = 'aura-integrated-schedule-storage-secret-2026-verify';
const SIGNING_CONTEXT = 'aura.internal-document-read.v1';
const STUDY_PURPOSES = new Set([
  'study',
  'private_study',
  'academic_notes',
  'course_material',
]);
const SCHEDULE_PURPOSES = new Set([
  ScheduleImportPurpose.ACADEMIC_SCHEDULE_IMPORT,
]);

const STUDENT_A = '550e8400-e29b-41d4-a716-446655440101';
const STUDENT_B = '550e8400-e29b-41d4-a716-446655440102';
const DOC_SCHEDULE_A = '550e8400-e29b-41d4-a716-446655440201';
const DOC_SCHEDULE_B = '550e8400-e29b-41d4-a716-446655440202';
const DOC_STUDY_A = '550e8400-e29b-41d4-a716-446655440203';

const SCHEDULE_PDF_BYTES = readFileSync(
  new URL(
    '../../../../docs/fixtures/juan-perez/Juan_Perez_horario_2026_1.pdf',
    import.meta.url,
  ),
);
const SCHEDULE_PDF_CHECKSUM = createHash('sha256')
  .update(SCHEDULE_PDF_BYTES)
  .digest('hex');

interface StoredDocFixture {
  documentId: string;
  ownerId: string;
  purpose: string;
  fileName: string;
  bytes: Buffer;
  checksumSha256: string;
  createdAt: string;
  expiresAt: string;
}

function mintDelegatedJwt(subject: string): string {
  const nowSec = Math.floor(Date.now() / 1000);
  const header = {
    alg: DelegatedAuthDefaults.EXPECTED_ALG,
    typ: DelegatedAuthDefaults.EXPECTED_TYP,
    kid: 'aura-delegated-v1',
  };
  const payload = {
    iss: DelegatedAuthDefaults.ISSUER,
    sub: subject,
    aud: DelegatedAudience.SYNCACADEMIA,
    azp: DelegatedAuthDefaults.ISSUER,
    role: DelegatedUserRole.USER,
    scope: `${DelegatedScope.SYNCACADEMIA_READ} ${DelegatedScope.SYNCACADEMIA_WRITE}`,
    jti: `jti-${randomUUID()}`,
    iat: nowSec,
    nbf: nowSec,
    exp: nowSec + 120,
  };
  const encode = (val: unknown) =>
    Buffer.from(JSON.stringify(val)).toString('base64url');
  const signingInput = `${encode(header)}.${encode(payload)}`;
  const sig = createHmac('sha256', SHARED_SECRET)
    .update(signingInput)
    .digest('base64url');
  return `${signingInput}.${sig}`;
}

function startChatInternalStubServer(
  docs: ReadonlyMap<string, StoredDocFixture>,
): Promise<{ server: Server; baseUrl: string }> {
  const server = createServer((req: IncomingMessage, res: ServerResponse) => {
    const reqPath = (req.url ?? '').split('?')[0] ?? '';
    const match =
      /^\/internal\/documents\/([0-9a-f-]{36})(\/content)?$/i.exec(reqPath);
    if (!match) {
      res.writeHead(404).end();
      return;
    }
    const documentId = match[1]!;
    const isContent = Boolean(match[2]);
    const ownerId = String(req.headers['x-aura-document-owner'] ?? '');
    const timestamp = String(req.headers['x-aura-document-time'] ?? '');
    const requestedPurposeHeader = req.headers['x-aura-document-purpose'];
    const requestedPurpose =
      typeof requestedPurposeHeader === 'string'
        ? requestedPurposeHeader
        : undefined;
    const signature = String(req.headers['x-aura-document-signature'] ?? '');

    if (
      requestedPurpose !== undefined &&
      requestedPurpose !== ScheduleImportPurpose.ACADEMIC_SCHEDULE_IMPORT
    ) {
      res.writeHead(403, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ code: 'DOCUMENT_INVALID_PURPOSE' }));
      return;
    }

    const isSchedule =
      requestedPurpose === ScheduleImportPurpose.ACADEMIC_SCHEDULE_IMPORT;
    const signed = isSchedule
      ? `${SIGNING_CONTEXT}\n${documentId}\n${ownerId}\n${timestamp}\n${requestedPurpose}`
      : `${SIGNING_CONTEXT}\n${documentId}\n${ownerId}\n${timestamp}`;
    const expected = createHmac('sha256', SHARED_SECRET).update(signed).digest();
    const provided = /^[0-9a-f]{64}$/i.test(signature)
      ? Buffer.from(signature, 'hex')
      : Buffer.alloc(0);
    if (provided.length !== expected.length || !timingSafeEqual(provided, expected)) {
      res.writeHead(401).end();
      return;
    }

    const doc = docs.get(documentId);
    if (!doc || doc.ownerId !== ownerId) {
      res.writeHead(404).end();
      return;
    }

    const allowed = isSchedule ? SCHEDULE_PURPOSES : STUDY_PURPOSES;
    if (!allowed.has(doc.purpose)) {
      res.writeHead(403, { 'content-type': 'application/json' });
      res.end(
        JSON.stringify({
          code: isSchedule
            ? 'DOCUMENT_NOT_AVAILABLE_FOR_SCHEDULE'
            : 'DOCUMENT_NOT_AVAILABLE_FOR_STUDY',
        }),
      );
      return;
    }

    if (!isContent) {
      res.writeHead(200, {
        'content-type': 'application/json',
        'x-aura-document-purpose': doc.purpose,
        'cache-control': 'no-store',
        'x-content-type-options': 'nosniff',
      });
      res.end(
        JSON.stringify({
          documentId: doc.documentId,
          fileName: doc.fileName,
          mediaType: 'application/pdf',
          extension: '.pdf',
          sizeBytes: doc.bytes.length,
          checksumSha256: doc.checksumSha256,
          purpose: doc.purpose,
          createdAt: doc.createdAt,
          expiresAt: doc.expiresAt,
        }),
      );
      return;
    }

    res.writeHead(200, {
      'content-type': 'application/pdf',
      'content-length': String(doc.bytes.length),
      'x-aura-document-checksum': doc.checksumSha256,
      'x-aura-document-purpose': doc.purpose,
      'cache-control': 'no-store',
      'x-content-type-options': 'nosniff',
    });
    res.end(doc.bytes);
  });

  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address() as AddressInfo;
      resolve({ server, baseUrl: `http://127.0.0.1:${addr.port}` });
    });
  });
}

function closeServer(server: Server | null): Promise<void> {
  if (!server || !server.listening) return Promise.resolve();
  return new Promise((resolve, reject) => {
    server.close((err) => (err ? reject(err) : resolve()));
  });
}

const originalMode = process.env[DelegatedAuthEnv.G1_AUTH_MODE];
const originalSecret = process.env[DelegatedAuthEnv.AURA_DELEGATED_TOKEN_SECRET];
const originalUrl = process.env.CHAT_API_INTERNAL_URL;

describe('SyncAcademia integrated schedule document storage (e2e against real PostgreSQL)', () => {
  const prisma = new PrismaClient();
  const docs = new Map<string, StoredDocFixture>([
    [
      DOC_SCHEDULE_A,
      {
        documentId: DOC_SCHEDULE_A,
        ownerId: STUDENT_A,
        purpose: ScheduleImportPurpose.ACADEMIC_SCHEDULE_IMPORT,
        fileName: 'Juan_Perez_horario_2026_1.pdf',
        bytes: SCHEDULE_PDF_BYTES,
        checksumSha256: SCHEDULE_PDF_CHECKSUM,
        createdAt: '2026-12-30T12:00:00.000Z',
        expiresAt: '2027-01-30T12:00:00.000Z',
      },
    ],
    [
      DOC_SCHEDULE_B,
      {
        documentId: DOC_SCHEDULE_B,
        ownerId: STUDENT_B,
        purpose: ScheduleImportPurpose.ACADEMIC_SCHEDULE_IMPORT,
        fileName: 'otro-estudiante-horario.pdf',
        bytes: SCHEDULE_PDF_BYTES,
        checksumSha256: SCHEDULE_PDF_CHECKSUM,
        createdAt: '2026-12-30T12:00:00.000Z',
        expiresAt: '2027-01-30T12:00:00.000Z',
      },
    ],
    [
      DOC_STUDY_A,
      {
        documentId: DOC_STUDY_A,
        ownerId: STUDENT_A,
        purpose: 'study',
        fileName: 'apuntes.pdf',
        bytes: SCHEDULE_PDF_BYTES,
        checksumSha256: SCHEDULE_PDF_CHECKSUM,
        createdAt: '2026-12-30T12:00:00.000Z',
        expiresAt: '2027-01-30T12:00:00.000Z',
      },
    ],
  ]);

  let server: Server | null = null;
  let app: INestApplication<App>;
  let runner: ImportOperationRunnerService;
  let localStorage: LocalDocumentStorageAdapter;
  let periodExternalId: string;
  let periodId: string;

  beforeAll(async () => {
    await prisma.$connect();
  });

  beforeEach(async () => {
    const started = await startChatInternalStubServer(docs);
    server = started.server;

    process.env[DelegatedAuthEnv.G1_AUTH_MODE] = G1AuthMode.INTEGRATED;
    process.env[DelegatedAuthEnv.AURA_DELEGATED_TOKEN_SECRET] = SHARED_SECRET;
    process.env.CHAT_API_INTERNAL_URL = started.baseUrl;

    periodExternalId = `int-period-${randomUUID()}`;
    const period = await prisma.academicPeriod.create({
      data: {
        externalId: periodExternalId,
        name: `INT-${randomUUID().slice(0, 8)}`,
        startsAt: new Date('2026-01-15T00:00:00.000Z'),
        endsAt: new Date('2026-06-30T00:00:00.000Z'),
        status: AcademicPeriodStatus.ACTIVE,
      },
    });
    periodId = period.id;

    const moduleRef = await Test.createTestingModule({
      imports: [SyncacademiaModule],
    }).compile();

    app = moduleRef.createNestApplication();
    await app.init();

    runner = moduleRef.get(ImportOperationRunnerService);
    localStorage = moduleRef.get(LocalDocumentStorageAdapter);
    expect(moduleRef.get(DOCUMENT_STORAGE_PORT)).toBeInstanceOf(
      ChatDocumentStorageAdapter,
    );
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await app.close();
    await closeServer(server);
    server = null;

    await prisma.importOperation.deleteMany({ where: { periodId } });
    await prisma.academicPeriod.deleteMany({ where: { id: periodId } });
    await prisma.academicOwner.deleteMany({
      where: { externalId: { in: [STUDENT_A, STUDENT_B] } },
    });
    await prisma.academicSource.deleteMany({
      where: {
        documentId: { in: [DOC_SCHEDULE_A, DOC_SCHEDULE_B, DOC_STUDY_A] },
      },
    });

    if (originalMode === undefined) delete process.env[DelegatedAuthEnv.G1_AUTH_MODE];
    else process.env[DelegatedAuthEnv.G1_AUTH_MODE] = originalMode;
    if (originalSecret === undefined) delete process.env[DelegatedAuthEnv.AURA_DELEGATED_TOKEN_SECRET];
    else process.env[DelegatedAuthEnv.AURA_DELEGATED_TOKEN_SECRET] = originalSecret;
    if (originalUrl === undefined) delete process.env.CHAT_API_INTERNAL_URL;
    else process.env.CHAT_API_INTERNAL_URL = originalUrl;
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it('imports real Juan_Perez_horario_2026_1.pdf into needs_input with 3 classes and never uses LocalDocumentStorageAdapter', async () => {
    const localDescSpy = vi.spyOn(localStorage, 'getDocumentDescriptor');
    const localContentSpy = vi.spyOn(localStorage, 'getDocumentContent');
    const token = mintDelegatedJwt(STUDENT_A);

    const accepted = await request(app.getHttpServer())
      .post('/api/v1/syncacademia/importaciones/horario')
      .set('Authorization', `Bearer ${token}`)
      .send({
        documentId: DOC_SCHEDULE_A,
        periodId: periodExternalId,
        purpose: ScheduleImportPurpose.ACADEMIC_SCHEDULE_IMPORT,
        declaredFormat: 'application/pdf',
      })
      .expect(202);

    expect(
      (accepted.body.meta.warnings as string[]).some((w) =>
        w.includes('local_double'),
      ),
    ).toBe(false);

    await runner.flushPendingJobs();

    const status = await request(app.getHttpServer())
      .get(accepted.body.data.statusUrl)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);

    expect(status.body.data).toMatchObject({
      status: ScheduleOperationResponseStatus.NEEDS_INPUT,
      confirmed: false,
      resultRefs: [],
      source: {
        sourceType: AcademicSourceType.PDF,
        documentId: DOC_SCHEDULE_A,
        certified: false,
      },
      draftSummary: {
        itemCount: 3,
        requiresReview: true,
        canConfirm: false,
      },
      draft: {
        confirmed: false,
      },
    });

    const items = status.body.data.draft.items as Array<{
      fields: {
        subject: { value: string };
        dayOfWeekIso: { value: number };
        startTime: { value: string };
        endTime: { value: string };
        classroom: { value: string };
      };
    }>;
    expect(items).toHaveLength(3);
    expect(items.map((item) => ({
      subject: item.fields.subject.value,
      day: item.fields.dayOfWeekIso.value,
      start: item.fields.startTime.value,
      end: item.fields.endTime.value,
      classroom: item.fields.classroom.value,
    }))).toEqual([
      { subject: 'Calculo I', day: 1, start: '08:00', end: '10:00', classroom: 'A-101' },
      { subject: 'Calculo I', day: 3, start: '08:00', end: '10:00', classroom: 'A-101' },
      { subject: 'Computacion en la Nube', day: 2, start: '10:00', end: '12:00', classroom: 'B-204' },
    ]);

    const storedSource = await prisma.academicSource.findFirst({
      where: { documentId: DOC_SCHEDULE_A },
    });
    expect((storedSource?.metadata as Record<string, unknown>)?.storageMode).toBe(
      StorageMode.PLATFORM_STORAGE,
    );

    // Synthetic local IDs are rejected in integrated mode.
    await request(app.getHttpServer())
      .post('/api/v1/syncacademia/importaciones/horario')
      .set('Authorization', `Bearer ${token}`)
      .send({
        documentId: 'doc-horario-2026-01',
        periodId: periodExternalId,
        purpose: ScheduleImportPurpose.ACADEMIC_SCHEDULE_IMPORT,
        declaredFormat: 'application/pdf',
      })
      .expect(404);

    expect(localDescSpy).not.toHaveBeenCalled();
    expect(localContentSpy).not.toHaveBeenCalled();
  });

  it('rejects a foreign student documentId without creating an operation or draft', async () => {
    const token = mintDelegatedJwt(STUDENT_A);

    await request(app.getHttpServer())
      .post('/api/v1/syncacademia/importaciones/horario')
      .set('Authorization', `Bearer ${token}`)
      .send({
        documentId: DOC_SCHEDULE_B,
        periodId: periodExternalId,
        purpose: ScheduleImportPurpose.ACADEMIC_SCHEDULE_IMPORT,
        declaredFormat: 'application/pdf',
      })
      .expect(404);

    expect(await prisma.importOperation.count({ where: { periodId } })).toBe(0);
  });

  it('rejects study documents as schedules and prevents SyncNotes from reading schedule PDFs', async () => {
    const token = mintDelegatedJwt(STUDENT_A);

    const scheduleRejection = await request(app.getHttpServer())
      .post('/api/v1/syncacademia/importaciones/horario')
      .set('Authorization', `Bearer ${token}`)
      .send({
        documentId: DOC_STUDY_A,
        periodId: periodExternalId,
        purpose: ScheduleImportPurpose.ACADEMIC_SCHEDULE_IMPORT,
        declaredFormat: 'application/pdf',
      })
      .expect(403);

    expect(scheduleRejection.body.code).toBe(ErrorCode.ACCESS_DENIED);
    expect(await prisma.importOperation.count({ where: { periodId } })).toBe(0);

    // SyncNotes ChatDocumentReader must fail when attempting to read a schedule PDF.
    const fakeOwnerId = '11111111-1111-4111-8111-111111111111';
    const fakeMaterialId = '33333333-3333-4333-8333-333333333333';
    const notesReader = new ChatDocumentReader({
      studyMaterial: {
        findUnique: vi.fn().mockResolvedValue({
          ownerId: fakeOwnerId,
          sources: [
            {
              reference: DOC_SCHEDULE_A,
              metadata: {
                format: 'pdf',
                mediaType: 'application/pdf',
                fileSize: SCHEDULE_PDF_BYTES.length,
              },
            },
          ],
        }),
      },
      owner: { findUnique: vi.fn().mockResolvedValue({ externalId: STUDENT_A }) },
    } as unknown as SyncnotesPrismaService);

    await expect(
      notesReader.readPdf({
        documentId: DOC_SCHEDULE_A,
        ownerId: fakeOwnerId,
        materialId: fakeMaterialId,
      }),
    ).rejects.toThrow();
  });

  it('marks async operation as failed with DOCUMENT_STORAGE_UNAVAILABLE and rejects new imports with 503 when chat-api is stopped', async () => {
    const owner = await prisma.academicOwner.create({
      data: { externalId: STUDENT_A, displayName: 'Juan Perez' },
    });
    const source = await prisma.academicSource.create({
      data: {
        sourceType: AcademicSourceType.PDF,
        documentId: DOC_SCHEDULE_A,
        uploadedBy: STUDENT_A,
        checksum: SCHEDULE_PDF_CHECKSUM,
      },
    });
    const queuedOp = await prisma.importOperation.create({
      data: {
        sourceId: source.id,
        ownerId: owner.id,
        periodId,
        operationType: AcademicImportOperationType.SCHEDULE_IMPORT,
        status: AcademicImportOperationStatus.QUEUED,
        purpose: ScheduleImportPurpose.ACADEMIC_SCHEDULE_IMPORT,
        declaredFormat: 'application/pdf',
        requestId: 'req-chat-down',
        metadata: {
          channel: 'pdf_schedule',
          sourceVersion: 1,
          confirmed: false,
          resultRefs: [],
          warnings: [],
        },
      },
    });

    await closeServer(server);
    server = null;

    await runner.processOperation({
      operationId: queuedOp.id,
      channel: 'pdf_schedule',
      correlationId: 'corr-chat-down',
      requestId: 'req-chat-down',
      documentId: DOC_SCHEDULE_A,
      ownerExternalId: STUDENT_A,
      periodId: periodExternalId,
      sourceVersion: 1,
    });

    const token = mintDelegatedJwt(STUDENT_A);
    const failedStatus = await request(app.getHttpServer())
      .get(`/api/v1/syncacademia/operaciones/${queuedOp.id}`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);

    expect(failedStatus.body.data).toMatchObject({
      status: ScheduleOperationResponseStatus.FAILED,
      confirmed: false,
      resultRefs: [],
      errorCode: ScheduleStorageErrorCode.DOCUMENT_STORAGE_UNAVAILABLE,
    });
    expect(failedStatus.body.data.draft).toBeUndefined();

    const rejectedNewImport = await request(app.getHttpServer())
      .post('/api/v1/syncacademia/importaciones/horario')
      .set('Authorization', `Bearer ${token}`)
      .send({
        documentId: DOC_SCHEDULE_A,
        periodId: periodExternalId,
        purpose: ScheduleImportPurpose.ACADEMIC_SCHEDULE_IMPORT,
        declaredFormat: 'application/pdf',
      })
      .expect(503);

    expect(rejectedNewImport.body.code).toBe(ErrorCode.DEPENDENCY_UNAVAILABLE);
  });
});
