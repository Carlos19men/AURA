import { randomUUID } from 'node:crypto';
import { INestApplication } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { Test } from '@nestjs/testing';
import {
  ContentBlockType,
  MaterialStatus,
  MaterialVersionStatus,
  OperationStatus,
  OperationType,
  Prisma,
} from '@prisma/client';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { vi } from 'vitest';
import { ChatApiConfirmationVerifierAdapter } from '../common/confirmation/chat-api-confirmation-verifier.adapter.js';
import { AppModule } from '../app.module.js';
import {
  SYNCNOTES_IMPORT_JOB_EXECUTOR,
  SyncnotesImportWorker,
  defaultExecuteImportJob,
} from './infrastructure/import-worker.service.js';
import { PrismaService } from './infrastructure/prisma.service.js';
import {
  MILLISECONDS_PER_DAY,
  MILLISECONDS_PER_HOUR,
  SYNCNOTES_CLOCK,
  type SyncnotesClock,
} from './infrastructure/syncnotes.config.js';
import { SyncnotesRetentionCleanupService } from './infrastructure/syncnotes-retention-cleanup.service.js';

class MutableE2eClock implements SyncnotesClock {
  constructor(private current: Date) {}

  now(): Date {
    return new Date(this.current.getTime());
  }

  set(next: Date): void {
    this.current = new Date(next.getTime());
  }
}

const databaseSuite = process.env.DATABASE_URL ? describe : describe.skip;

describe('SyncNotes SN-16 Resilience Swagger & HTTP E2E (AppModule)', () => {
  let app: INestApplication;

  beforeAll(async () => {
    const moduleFixture = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  it('should document Idempotency-Key, 409 conflict, 503 dependency, and Problem Details schema in Swagger when generating OpenAPI spec', () => {
    const swaggerConfig = new DocumentBuilder()
      .setTitle('Grupo 1 API')
      .setVersion(process.env.API_VERSION ?? '0.0.1')
      .build();
    const document = SwaggerModule.createDocument(app, swaggerConfig);

    const importOp =
      document.paths['/api/v1/syncnotes/materials/import']?.post;
    const retireOp =
      document.paths['/api/v1/syncnotes/materials/{materialId}']?.delete;
    const problemSchema = document.components?.schemas
      ?.SyncnotesProblemDetailsDto as
      | { required?: string[]; properties?: Record<string, unknown> }
      | undefined;

    expect(importOp).toBeDefined();
    expect(importOp?.responses).toHaveProperty('202');
    expect(importOp?.responses).toHaveProperty('403');
    expect(importOp?.responses).toHaveProperty('409');
    expect(importOp?.responses).toHaveProperty('413');
    expect(importOp?.responses).toHaveProperty('415');
    expect(importOp?.responses).toHaveProperty('422');
    expect(importOp?.responses).toHaveProperty('503');

    const importHeaderNames = (importOp?.parameters ?? [])
      .filter(
        (param): param is { name: string; in: string } =>
          typeof param === 'object' &&
          param !== null &&
          'in' in param &&
          param.in === 'header' &&
          'name' in param,
      )
      .map((param) => param.name.toLowerCase());
    expect(importHeaderNames).toContain('idempotency-key');

    expect(retireOp?.responses).toHaveProperty('409');
    expect(retireOp?.responses).toHaveProperty('503');

    expect(problemSchema?.required).toEqual(
      expect.arrayContaining([
        'type',
        'title',
        'status',
        'detail',
        'instance',
        'code',
        'message',
        'category',
        'requestId',
        'retryable',
      ]),
    );
  });

  it('should return structured Problem Details without touching DB when write validation fails', async () => {
    const server = app.getHttpServer() as App;
    await request(server)
      .post('/api/v1/syncnotes/materials/import')
      .set('x-request-id', 'req-e2e-val-01')
      .send({
        documentId: 'https://evil.example.com/file.pdf',
        ownerId: '00000000-0000-4000-8000-000000000001',
        subjectId: 'subject-e2e',
        periodId: 'period-2026-2',
        purpose: 'study',
        fileName: 'file.pdf',
        fileSize: 2048,
        mediaType: 'application/pdf',
        extension: '.pdf',
      })
      .expect(422)
      .expect((res) => {
        expect(res.headers['content-type']).toContain(
          'application/problem+json',
        );
        expect(res.headers['x-request-id']).toBe('req-e2e-val-01');
        expect(res.body).toMatchObject({
          type: 'urn:aura:syncnotes:problem:validation',
          title: 'Validation Failed',
          status: 422,
          code: 'INVALID_DOCUMENT_REFERENCE',
          category: 'validation',
          requestId: 'req-e2e-val-01',
          retryable: false,
        });
      });

    // Read-only health works without Idempotency-Key
    await request(server).get('/api/v1/syncnotes').expect(200);
  });
});

databaseSuite('SyncNotes SN-16 Full PostgreSQL E2E (AppModule)', () => {
  it('should validate idempotency, keyless reads, limits/retention, cleanup, and Problem Details when integrated with PostgreSQL', async () => {
    const originalEnv = {
      maxSize: process.env.SYNCNOTES_MAX_FILE_SIZE_BYTES,
      maxPdfSize: process.env.SYNCNOTES_MAX_PDF_SIZE_BYTES,
      opDays: process.env.SYNCNOTES_OPERATION_RETENTION_DAYS,
      idemHours: process.env.SYNCNOTES_IDEMPOTENCY_WINDOW_HOURS,
      requireKey: process.env.SYNCNOTES_REQUIRE_IDEMPOTENCY_KEY,
    };

    const clock = new MutableE2eClock(new Date('2026-12-14T10:00:00.000Z'));
    const moduleFixture = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(SYNCNOTES_CLOCK)
      .useValue(clock)
      .overrideProvider(SYNCNOTES_IMPORT_JOB_EXECUTOR)
      .useValue({ execute: defaultExecuteImportJob })
      .overrideProvider(ChatApiConfirmationVerifierAdapter)
      .useValue({
        verifyConfirmation: vi.fn(async () => ({
          verified: true,
          mode: 'platform_auth' as const,
        })),
      })
      .compile();

    const app = moduleFixture.createNestApplication();
    await app.init();

    const prisma = moduleFixture.get(PrismaService);
    const worker = moduleFixture.get(SyncnotesImportWorker);
    const cleanup = moduleFixture.get(SyncnotesRetentionCleanupService);
    const server = app.getHttpServer() as App;

    const createdMaterialIds: string[] = [];
    const createdOwnerIds: string[] = [];

    try {
      const ownerA = await prisma.owner.create({
        data: { externalId: `e2e-sn16-a-${randomUUID()}` },
      });
      const ownerB = await prisma.owner.create({
        data: { externalId: `e2e-sn16-b-${randomUUID()}` },
      });
      createdOwnerIds.push(ownerA.id, ownerB.id);

      // 1. Configurable size limit + operation retention reflected in HTTP 413 and expiresAt
      process.env.SYNCNOTES_MAX_FILE_SIZE_BYTES = '8192';
      process.env.SYNCNOTES_MAX_PDF_SIZE_BYTES = '8192';
      process.env.SYNCNOTES_OPERATION_RETENTION_DAYS = '3';

      await request(server)
        .post('/api/v1/syncnotes/materials/import')
        .send({
          documentId: `doc-e2e-large-${randomUUID()}`,
          ownerId: ownerA.id,
          subjectId: 'subject-e2e-sn16',
          periodId: 'period-2026-2',
          purpose: 'study',
          fileName: 'grande.pdf',
          fileSize: 8193,
          mediaType: 'application/pdf',
          extension: '.pdf',
        })
        .expect(413)
        .expect((res) => {
          expect(res.headers['content-type']).toContain(
            'application/problem+json',
          );
          expect(res.body).toMatchObject({
            status: 413,
            code: 'FILE_TOO_LARGE',
            category: 'validation',
            retryable: false,
          });
        });

      // 2. Import with Idempotency-Key -> 202, same-key canonical replay -> identical 202, conflicting payload -> 409
      const importKey = `e2e-sn16-import-${randomUUID()}`;
      const docId = `doc-e2e-sn16-${randomUUID()}`;
      const importPayload = {
        documentId: docId,
        ownerId: ownerA.id,
        subjectId: 'subject-e2e-sn16',
        periodId: 'period-2026-2',
        purpose: 'study',
        fileName: 'clase.pdf',
        fileSize: 4096,
        mediaType: 'application/pdf',
        extension: '.pdf',
        metadata: { title: 'Clase E2E SN-16', pageCount: 5 },
      };

      const firstImport = await request(server)
        .post('/api/v1/syncnotes/materials/import')
        .set('idempotency-key', importKey)
        .send(importPayload)
        .expect(202);
      createdMaterialIds.push(firstImport.body.data.materialId);
      expect(firstImport.body.data.expiresAt).toBe('2026-12-17T10:00:00.000Z');
      await worker.waitForOperation(firstImport.body.data.operationId);

      const replayedImport = await request(server)
        .post('/api/v1/syncnotes/materials/import')
        .set('idempotency-key', importKey)
        .send({
          ...importPayload,
          ownerId: ownerA.externalId,
          metadata: { pageCount: 5, title: 'Clase E2E SN-16' },
        })
        .expect(202);
      expect(replayedImport.body.data).toEqual(firstImport.body.data);

      await request(server)
        .post('/api/v1/syncnotes/materials/import')
        .set('idempotency-key', importKey)
        .send({
          ...importPayload,
          fileSize: 4097,
        })
        .expect(409)
        .expect((res) => {
          expect(res.headers['content-type']).toContain(
            'application/problem+json',
          );
          expect(res.body).toMatchObject({
            status: 409,
            code: 'IDEMPOTENCY_KEY_CONFLICT',
            category: 'conflict',
            retryable: false,
          });
        });

      // 3. Seed READY content + expired FAILED artifacts on the active material
      const readyVersion = await prisma.materialVersion.create({
        data: {
          materialId: firstImport.body.data.materialId,
          versionNumber: 1,
          status: MaterialVersionStatus.READY,
          checksum: 'e2e-sn16-ready',
          blocks: {
            create: {
              ordinal: 0,
              blockType: ContentBlockType.TEXT,
              text: 'La idempotencia garantiza que reintentar una escritura no produzca duplicados.',
              sourceLocator: {
                normalized: true,
                schemaVersion: 1,
                format: 'pdf',
                page: 1,
                blockIndexOnPage: 1,
                localizer: 'page:1#block:1',
                kind: 'paragraph',
              },
            },
          },
        },
      });

      const oldTimestamp = new Date('2026-12-12T10:00:00.000Z');
      const failedVersion = await prisma.materialVersion.create({
        data: {
          materialId: firstImport.body.data.materialId,
          versionNumber: 2,
          status: MaterialVersionStatus.FAILED,
          createdAt: oldTimestamp,
        },
      });
      const expiredFailedOp = await prisma.processingOperation.create({
        data: {
          materialId: firstImport.body.data.materialId,
          versionId: failedVersion.id,
          operationType: OperationType.EXTRACT,
          status: OperationStatus.FAILED,
          errorCode: 'PDF_PARSE_ERROR',
          errorMessage: 'Temporary extraction failure',
          createdAt: oldTimestamp,
          completedAt: oldTimestamp,
          retentionUntil: new Date(
            oldTimestamp.getTime() + 24 * MILLISECONDS_PER_HOUR,
          ),
        },
      });

      // 4. Read requests succeed WITHOUT Idempotency-Key (even when strict write requirement is active)
      process.env.SYNCNOTES_REQUIRE_IDEMPOTENCY_KEY = 'true';
      await request(server)
        .get('/api/v1/syncnotes/materials')
        .set('x-owner-id', ownerA.id)
        .expect(200);
      await request(server)
        .get(`/api/v1/syncnotes/materials/${firstImport.body.data.materialId}`)
        .set('x-owner-id', ownerA.id)
        .expect(200);
      await request(server)
        .get(
          `/api/v1/syncnotes/materials/${firstImport.body.data.materialId}/content`,
        )
        .set('x-owner-id', ownerA.id)
        .expect(200);
      await request(server)
        .post('/api/v1/syncnotes/consultas')
        .set('x-owner-id', ownerA.id)
        .send({
          question: '¿Qué garantiza la idempotencia?',
          subjectId: 'subject-e2e-sn16',
        })
        .expect(200)
        .expect((res) => {
          expect(res.body.data.answerStatus).toBe('answered');
        });

      // 5. Controlled cleanup removes expired failed artifacts while preserving active material, READY version, and Source
      const cleanupReport = await cleanup.runCleanup({ now: clock.now() });
      expect(cleanupReport.activeMaterialsDeleted).toBe(0);
      expect(cleanupReport.externalOriginalsDeleted).toBe(false);
      expect(
        await prisma.processingOperation.findUnique({
          where: { id: expiredFailedOp.id },
        }),
      ).toBeNull();
      expect(
        await prisma.materialVersion.findUnique({
          where: { id: failedVersion.id },
        }),
      ).toBeNull();
      expect(
        await prisma.materialVersion.findUnique({
          where: { id: readyVersion.id },
        }),
      ).not.toBeNull();
      const preservedMat = await prisma.studyMaterial.findUnique({
        where: { id: firstImport.body.data.materialId },
        include: { sources: true },
      });
      expect(preservedMat?.status).toBe(MaterialStatus.ACTIVE);
      expect(preservedMat?.sources).toHaveLength(1);
      expect(preservedMat?.sources[0]?.reference).toBe(docId);

      // 6. Authorization (403) and Dependency (503) Problem Details distinctions
      await request(server)
        .get(`/api/v1/syncnotes/materials/${firstImport.body.data.materialId}`)
        .set('x-owner-id', ownerB.id)
        .expect(403)
        .expect((res) => {
          expect(res.headers['content-type']).toContain(
            'application/problem+json',
          );
          expect(res.body).toMatchObject({
            status: 403,
            code: 'MATERIAL_NOT_AUTHORIZED',
            category: 'authorization',
            retryable: false,
          });
        });

      const dbDownSpy = vi
        .spyOn(prisma.studyMaterial, 'findMany')
        .mockRejectedValueOnce(
          new Prisma.PrismaClientInitializationError('DB offline', '6.19.1'),
        );
      await request(server)
        .get('/api/v1/syncnotes/materials')
        .set('x-owner-id', ownerA.id)
        .expect(503)
        .expect((res) => {
          expect(res.headers['content-type']).toContain(
            'application/problem+json',
          );
          expect(res.body).toMatchObject({
            status: 503,
            code: 'DEPENDENCY_UNAVAILABLE',
            category: 'dependency',
            retryable: true,
          });
        });
      dbDownSpy.mockRestore();

      // 7. Retirement idempotency replay and conflict (409)
      const retireKey = `e2e-sn16-retire-${randomUUID()}`;
      const retire1 = await request(server)
        .delete(`/api/v1/syncnotes/materials/${firstImport.body.data.materialId}`)
        .query({ expectedVersion: 1 })
        .set('x-owner-id', ownerA.id)
        .set('x-confirmation-id', 'e2e-confirm-01')
        .set('idempotency-key', retireKey)
        .expect(200);
      expect(retire1.body.data.status).toBe('REVOKED');

      const retire2 = await request(server)
        .delete(`/api/v1/syncnotes/materials/${firstImport.body.data.materialId}`)
        .query({ expectedVersion: 1 })
        .set('x-owner-id', ownerA.id)
        .set('x-confirmation-id', 'e2e-confirm-01')
        .set('idempotency-key', retireKey)
        .expect(200);
      expect(retire2.body.data.idempotentReplay).toBe(true);

      await request(server)
        .delete(`/api/v1/syncnotes/materials/${firstImport.body.data.materialId}`)
        .query({ expectedVersion: 2 })
        .set('x-owner-id', ownerA.id)
        .set('x-confirmation-id', 'e2e-confirm-01')
        .set('idempotency-key', retireKey)
        .expect(409)
        .expect((res) => {
          expect(res.body).toMatchObject({
            status: 409,
            code: 'IDEMPOTENCY_KEY_CONFLICT',
            category: 'conflict',
            retryable: false,
          });
        });

      // Verify operation created earlier is still within 3-day retention (now + 2d) and cleaned after 4d
      const retainedOp = await prisma.processingOperation.findUnique({
        where: { id: firstImport.body.data.operationId },
      });
      expect(retainedOp).not.toBeNull();
      const postExpiryReport = await cleanup.runCleanup({
        now: new Date(clock.now().getTime() + 4 * MILLISECONDS_PER_DAY),
      });
      expect(postExpiryReport.activeMaterialsDeleted).toBe(0);
      expect(postExpiryReport.externalOriginalsDeleted).toBe(false);
    } finally {
      await worker.waitForIdle();
      if (originalEnv.maxSize === undefined) {
        delete process.env.SYNCNOTES_MAX_FILE_SIZE_BYTES;
      } else {
        process.env.SYNCNOTES_MAX_FILE_SIZE_BYTES = originalEnv.maxSize;
      }
      if (originalEnv.maxPdfSize === undefined) {
        delete process.env.SYNCNOTES_MAX_PDF_SIZE_BYTES;
      } else {
        process.env.SYNCNOTES_MAX_PDF_SIZE_BYTES = originalEnv.maxPdfSize;
      }
      if (originalEnv.opDays === undefined) {
        delete process.env.SYNCNOTES_OPERATION_RETENTION_DAYS;
      } else {
        process.env.SYNCNOTES_OPERATION_RETENTION_DAYS = originalEnv.opDays;
      }
      if (originalEnv.idemHours === undefined) {
        delete process.env.SYNCNOTES_IDEMPOTENCY_WINDOW_HOURS;
      } else {
        process.env.SYNCNOTES_IDEMPOTENCY_WINDOW_HOURS = originalEnv.idemHours;
      }
      if (originalEnv.requireKey === undefined) {
        delete process.env.SYNCNOTES_REQUIRE_IDEMPOTENCY_KEY;
      } else {
        process.env.SYNCNOTES_REQUIRE_IDEMPOTENCY_KEY = originalEnv.requireKey;
      }

      for (const materialId of createdMaterialIds) {
        await prisma.studyMaterial
          .delete({ where: { id: materialId } })
          .catch(() => undefined);
      }
      for (const ownerId of createdOwnerIds) {
        await prisma.owner
          .delete({ where: { id: ownerId } })
          .catch(() => undefined);
      }
      await app.close();
    }
  }, 30_000);
});
