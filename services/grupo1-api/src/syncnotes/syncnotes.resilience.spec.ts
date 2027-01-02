import { randomUUID } from 'node:crypto';
import {
  ConflictException,
  ForbiddenException,
  GatewayTimeoutException,
  INestApplication,
  NotFoundException,
  PayloadTooLargeException,
  ServiceUnavailableException,
  UnauthorizedException,
  UnprocessableEntityException,
  UnsupportedMediaTypeException,
} from '@nestjs/common';
import { Test } from '@nestjs/testing';
import {
  ContentBlockType,
  MaterialStatus,
  MaterialVersionStatus,
  OperationStatus,
  OperationType,
  Prisma,
  SourceType,
} from '@prisma/client';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { vi } from 'vitest';
import { ChatApiConfirmationVerifierAdapter } from '../common/confirmation/chat-api-confirmation-verifier.adapter.js';
import { validateImportMaterialInput } from './domain/import-validation.js';
import {
  SYNCNOTES_IMPORT_JOB_EXECUTOR,
  SyncnotesImportJobExecutor,
  SyncnotesImportWorker,
  defaultExecuteImportJob,
} from './infrastructure/import-worker.service.js';
import { MaterialAccessService } from './application/material-access.service.js';
import { MaterialAccessRepository } from './infrastructure/persistence/material-access.repository.js';
import { PrismaService } from './infrastructure/prisma.service.js';
import {
  DEFAULT_CLEANUP_BATCH_SIZE,
  DEFAULT_FAILED_OPERATION_RETENTION_HOURS,
  DEFAULT_IDEMPOTENCY_KEY_MAX_LENGTH,
  DEFAULT_IDEMPOTENCY_WINDOW_HOURS,
  DEFAULT_IDEMPOTENCY_WINDOW_MS,
  DEFAULT_MAX_CONCURRENT_OPERATIONS,
  DEFAULT_MAX_FILE_SIZE_BYTES,
  DEFAULT_MAX_PDF_PAGES,
  DEFAULT_MAX_XLSX_SHEETS,
  DEFAULT_MIN_FILE_SIZE_BYTES,
  DEFAULT_OPERATION_RETENTION_DAYS,
  DEFAULT_PROCESSING_TIMEOUT_MS,
  MILLISECONDS_PER_DAY,
  MILLISECONDS_PER_HOUR,
  SYNCNOTES_CLOCK,
  type SyncnotesClock,
  calculateFailedOperationRetentionUntil,
  calculateIdempotencyExpiresAt,
  calculateOperationRetentionUntilFromConfig,
  getSyncnotesRuntimeConfig,
} from './infrastructure/syncnotes.config.js';
import {
  computeCanonicalImportFingerprint,
  extractCanonicalImportFingerprintFromOperation,
  isOperationIdempotencyWindowActive,
  parseWriteIdempotencyKey,
} from './domain/syncnotes-idempotency.utils.js';
import {
  buildSyncnotesProblemDetails,
  rethrowSyncnotesDependencyError,
} from './presentation/syncnotes-problem-details.js';
import { SyncnotesRetentionCleanupService } from './infrastructure/syncnotes-retention-cleanup.service.js';
import { SyncnotesModule } from './syncnotes.module.js';
import { SyncnotesService } from './application/syncnotes.service.js';

const MANAGED_ENV_KEYS = [
  'SYNCNOTES_IDEMPOTENCY_WINDOW_HOURS',
  'SYNCNOTES_IDEMPOTENCY_WINDOW_MS',
  'SYNCNOTES_IDEMPOTENCY_KEY_MAX_LENGTH',
  'SYNCNOTES_REQUIRE_IDEMPOTENCY_KEY',
  'SYNCNOTES_OPERATION_RETENTION_DAYS',
  'SYNCNOTES_OPERATION_RETENTION_HOURS',
  'SYNCNOTES_OPERATION_RETENTION_MS',
  'SYNCNOTES_FAILED_OPERATION_RETENTION_HOURS',
  'SYNCNOTES_FAILED_OPERATION_RETENTION_MS',
  'SYNCNOTES_RETIRED_MATERIAL_RETENTION_HOURS',
  'SYNCNOTES_RETIRED_MATERIAL_RETENTION_MS',
  'SYNCNOTES_MIN_FILE_SIZE_BYTES',
  'SYNCNOTES_MAX_FILE_SIZE_BYTES',
  'SYNCNOTES_MAX_PDF_SIZE_BYTES',
  'SYNCNOTES_MAX_XLSX_SIZE_BYTES',
  'SYNCNOTES_MAX_PDF_PAGES',
  'SYNCNOTES_MAX_XLSX_SHEETS',
  'SYNCNOTES_PROCESSING_TIMEOUT_MS',
  'SYNCNOTES_MAX_CONCURRENT_OPERATIONS',
  'SYNCNOTES_CLEANUP_BATCH_SIZE',
  'SYNCNOTES_CLEANUP_INTERVAL_MS',
] as const;

function snapshotEnv(): Record<string, string | undefined> {
  const snapshot: Record<string, string | undefined> = {};
  for (const key of MANAGED_ENV_KEYS) {
    snapshot[key] = process.env[key];
    delete process.env[key];
  }
  return snapshot;
}

function restoreEnv(snapshot: Record<string, string | undefined>): void {
  for (const key of MANAGED_ENV_KEYS) {
    const original = snapshot[key];
    if (original === undefined) {
      delete process.env[key];
    } else {
      process.env[key] = original;
    }
  }
}

class MutableClock implements SyncnotesClock {
  constructor(private current: Date) {}

  now(): Date {
    return new Date(this.current.getTime());
  }

  set(next: Date): void {
    this.current = new Date(next.getTime());
  }

  advanceMs(ms: number): void {
    this.current = new Date(this.current.getTime() + ms);
  }
}

describe('SyncNotes SN-16 configuration, idempotency, Problem Details, limits, and cleanup (unit)', () => {
  let envSnapshot: Record<string, string | undefined>;

  beforeEach(() => {
    envSnapshot = snapshotEnv();
  });

  afterEach(() => {
    restoreEnv(envSnapshot);
  });

  describe('environment-driven retention, 24h idempotency window, and processing limits', () => {
    it('should expose default config including 24h idempotency window when env vars are unset', () => {
      const defaults = getSyncnotesRuntimeConfig();
      expect(defaults).toEqual({
        idempotencyWindowMs: DEFAULT_IDEMPOTENCY_WINDOW_MS,
        idempotencyKeyMaxLength: DEFAULT_IDEMPOTENCY_KEY_MAX_LENGTH,
        requireIdempotencyKey: false,
        operationRetentionMs:
          DEFAULT_OPERATION_RETENTION_DAYS * MILLISECONDS_PER_DAY,
        failedOperationRetentionMs:
          DEFAULT_FAILED_OPERATION_RETENTION_HOURS * MILLISECONDS_PER_HOUR,
        retiredMaterialRetentionMs: 24 * MILLISECONDS_PER_HOUR,
        minFileSizeBytes: DEFAULT_MIN_FILE_SIZE_BYTES,
        maxFileSizeBytes: DEFAULT_MAX_FILE_SIZE_BYTES,
        maxPdfSizeBytes: DEFAULT_MAX_FILE_SIZE_BYTES,
        maxXlsxSizeBytes: DEFAULT_MAX_FILE_SIZE_BYTES,
        maxPdfPages: DEFAULT_MAX_PDF_PAGES,
        maxXlsxSheets: DEFAULT_MAX_XLSX_SHEETS,
        processingTimeoutMs: DEFAULT_PROCESSING_TIMEOUT_MS,
        maxConcurrentOperations: DEFAULT_MAX_CONCURRENT_OPERATIONS,
        cleanupBatchSize: DEFAULT_CLEANUP_BATCH_SIZE,
        cleanupIntervalMs: 0,
      });
      expect(DEFAULT_IDEMPOTENCY_WINDOW_HOURS).toBe(24);
    });

    it('should apply env overrides and fall back to defaults when env values are malformed', () => {
      process.env.SYNCNOTES_IDEMPOTENCY_WINDOW_HOURS = '12';
      process.env.SYNCNOTES_IDEMPOTENCY_KEY_MAX_LENGTH = '64';
      process.env.SYNCNOTES_REQUIRE_IDEMPOTENCY_KEY = 'true';
      process.env.SYNCNOTES_OPERATION_RETENTION_DAYS = '3';
      process.env.SYNCNOTES_FAILED_OPERATION_RETENTION_HOURS = '6';
      process.env.SYNCNOTES_RETIRED_MATERIAL_RETENTION_HOURS = '48';
      process.env.SYNCNOTES_MIN_FILE_SIZE_BYTES = '512';
      process.env.SYNCNOTES_MAX_FILE_SIZE_BYTES = '1048576';
      process.env.SYNCNOTES_MAX_PDF_SIZE_BYTES = '2097152';
      process.env.SYNCNOTES_MAX_PDF_PAGES = '25';
      process.env.SYNCNOTES_MAX_XLSX_SHEETS = '10';
      process.env.SYNCNOTES_PROCESSING_TIMEOUT_MS = '15000';
      process.env.SYNCNOTES_MAX_CONCURRENT_OPERATIONS = '2';
      process.env.SYNCNOTES_CLEANUP_BATCH_SIZE = '50';
      process.env.SYNCNOTES_CLEANUP_INTERVAL_MS = '60000';

      const configured = getSyncnotesRuntimeConfig();
      expect(configured.idempotencyWindowMs).toBe(12 * MILLISECONDS_PER_HOUR);
      expect(configured.idempotencyKeyMaxLength).toBe(64);
      expect(configured.requireIdempotencyKey).toBe(true);
      expect(configured.operationRetentionMs).toBe(3 * MILLISECONDS_PER_DAY);
      expect(configured.failedOperationRetentionMs).toBe(
        6 * MILLISECONDS_PER_HOUR,
      );
      expect(configured.retiredMaterialRetentionMs).toBe(
        48 * MILLISECONDS_PER_HOUR,
      );
      expect(configured.minFileSizeBytes).toBe(512);
      expect(configured.maxFileSizeBytes).toBe(1048576);
      expect(configured.maxPdfSizeBytes).toBe(2097152);
      expect(configured.maxXlsxSizeBytes).toBe(1048576);
      expect(configured.maxPdfPages).toBe(25);
      expect(configured.maxXlsxSheets).toBe(10);
      expect(configured.processingTimeoutMs).toBe(15000);
      expect(configured.maxConcurrentOperations).toBe(2);
      expect(configured.cleanupBatchSize).toBe(50);
      expect(configured.cleanupIntervalMs).toBe(60000);

      const base = new Date('2026-12-14T10:00:00.000Z');
      expect(calculateIdempotencyExpiresAt(base).toISOString()).toBe(
        '2026-12-14T22:00:00.000Z',
      );
      expect(calculateFailedOperationRetentionUntil(base).toISOString()).toBe(
        '2026-12-14T16:00:00.000Z',
      );
      expect(
        calculateOperationRetentionUntilFromConfig(base).toISOString(),
      ).toBe('2026-12-17T10:00:00.000Z');

      // Finer ms override wins over hours/days, and malformed env values fall back
      process.env.SYNCNOTES_IDEMPOTENCY_WINDOW_MS = '5000';
      process.env.SYNCNOTES_OPERATION_RETENTION_DAYS = 'not-a-number';
      process.env.SYNCNOTES_PROCESSING_TIMEOUT_MS = '-100';
      expect(getSyncnotesRuntimeConfig().idempotencyWindowMs).toBe(5000);
      expect(getSyncnotesRuntimeConfig().operationRetentionMs).toBe(
        DEFAULT_OPERATION_RETENTION_DAYS * MILLISECONDS_PER_DAY,
      );
      expect(getSyncnotesRuntimeConfig().processingTimeoutMs).toBe(
        DEFAULT_PROCESSING_TIMEOUT_MS,
      );
    });
  });

  describe('canonical request fingerprinting and idempotency window checks', () => {
    const ownerUuid = '00000000-0000-4000-8000-000000000001';

    it('should produce identical fingerprints when requests are canonically equivalent', () => {
      const reqA = validateImportMaterialInput({
        documentId: '  doc-canonical-01  ',
        ownerId: ownerUuid,
        subjectId: 'subject-algoritmos',
        periodId: 'period-2026-2',
        purpose: 'study',
        fileName: 'apuntes.pdf',
        fileSize: 4096,
        mediaType: 'APPLICATION/PDF',
        extension: 'PDF',
        metadata: {
          title: 'Algoritmos',
          pageCount: 8,
          tags: ['grafos', 'arboles'],
        },
      });
      const reqB = validateImportMaterialInput({
        documentId: 'doc-canonical-01',
        ownerId: 'student-external-alias',
        subjectId: 'subject-algoritmos',
        periodId: 'period-2026-2',
        purpose: 'study',
        fileName: 'apuntes.pdf',
        fileSize: 4096,
        mediaType: 'application/pdf',
        extension: '.pdf',
        metadata: {
          tags: ['grafos', 'arboles'],
          pageCount: 8,
          title: 'Algoritmos',
        },
      });

      const fpA = computeCanonicalImportFingerprint(ownerUuid, reqA);
      const fpB = computeCanonicalImportFingerprint(ownerUuid, reqB);
      expect(fpA).toBe(fpB);

      const persistedFp = extractCanonicalImportFingerprintFromOperation({
        id: '00000000-0000-4000-8000-000000000020',
        materialId: '00000000-0000-4000-8000-000000000010',
        operationType: OperationType.INGEST,
        status: OperationStatus.SUCCEEDED,
        idempotencyKey: 'idem-01',
        retentionUntil: new Date('2026-12-21T10:00:00.000Z'),
        createdAt: new Date('2026-12-14T10:00:00.000Z'),
        material: {
          id: '00000000-0000-4000-8000-000000000010',
          ownerId: ownerUuid,
          subjectId: 'subject-algoritmos',
          periodId: 'period-2026-2',
          title: 'Algoritmos',
          sources: [
            {
              reference: 'doc-canonical-01',
              label: 'pdf',
              metadata: {
                purpose: 'study',
                fileName: 'apuntes.pdf',
                fileSize: 4096,
                format: 'pdf',
                mediaType: 'application/pdf',
                extension: '.pdf',
                declaredMetadata: {
                  pageCount: 8,
                  title: 'Algoritmos',
                  tags: ['grafos', 'arboles'],
                },
              },
            },
          ],
        },
      });
      expect(persistedFp).toBe(fpA);

      // Different payload -> different fingerprint
      const reqDifferent = validateImportMaterialInput({
        documentId: 'doc-canonical-01',
        ownerId: ownerUuid,
        subjectId: 'subject-algoritmos',
        periodId: 'period-2026-2',
        purpose: 'study',
        fileName: 'apuntes.pdf',
        fileSize: 8192,
        mediaType: 'application/pdf',
        extension: '.pdf',
        metadata: {
          title: 'Algoritmos',
          pageCount: 8,
          tags: ['grafos', 'arboles'],
        },
      });
      expect(computeCanonicalImportFingerprint(ownerUuid, reqDifferent)).not.toBe(
        fpA,
      );
    });

    it('should validate Idempotency-Key constraints when header is missing or malformed', () => {
      expect(parseWriteIdempotencyKey(undefined)).toBeNull();
      expect(parseWriteIdempotencyKey('  key-abc-01  ')).toBe('key-abc-01');

      process.env.SYNCNOTES_REQUIRE_IDEMPOTENCY_KEY = 'true';
      expect(() => parseWriteIdempotencyKey(undefined)).toThrow(
        UnprocessableEntityException,
      );

      process.env.SYNCNOTES_IDEMPOTENCY_KEY_MAX_LENGTH = '8';
      expect(() => parseWriteIdempotencyKey('123456789')).toThrow(
        UnprocessableEntityException,
      );
      expect(() => parseWriteIdempotencyKey('   ')).toThrow(
        UnprocessableEntityException,
      );
      expect(() => parseWriteIdempotencyKey(['k1', 'k2'])).toThrow(
        UnprocessableEntityException,
      );
      expect(() => parseWriteIdempotencyKey('bad\nkey')).toThrow(
        UnprocessableEntityException,
      );
    });

    it('should keep in-flight operations active and expire terminal ones when window elapses', () => {
      const createdAt = new Date('2026-12-14T10:00:00.000Z');
      const after25Hours = new Date('2026-12-15T11:00:00.000Z');

      expect(
        isOperationIdempotencyWindowActive(
          { status: OperationStatus.QUEUED, createdAt },
          after25Hours,
        ),
      ).toBe(true);
      expect(
        isOperationIdempotencyWindowActive(
          { status: OperationStatus.PROCESSING, createdAt },
          after25Hours,
        ),
      ).toBe(true);
      expect(
        isOperationIdempotencyWindowActive(
          { status: OperationStatus.SUCCEEDED, createdAt },
          new Date('2026-12-15T09:59:59.000Z'),
        ),
      ).toBe(true);
      expect(
        isOperationIdempotencyWindowActive(
          { status: OperationStatus.SUCCEEDED, createdAt },
          new Date('2026-12-15T10:00:00.000Z'),
        ),
      ).toBe(false);
    });
  });

  describe('structured Problem Details error distinctions', () => {
    it('should map validation, auth, conflict, dependency, timeout, and internal errors when building Problem Details', () => {
      const validation = buildSyncnotesProblemDetails({
        exception: new UnprocessableEntityException({
          code: 'INVALID_INPUT',
          message: 'subjectId is required',
        }),
        instance: '/api/v1/syncnotes/materials/import?debug=1',
        requestId: 'req-client-001',
      });
      expect(validation).toEqual({
        type: 'urn:aura:syncnotes:problem:validation',
        title: 'Validation Failed',
        status: 422,
        detail: 'subjectId is required',
        instance: '/api/v1/syncnotes/materials/import',
        code: 'INVALID_INPUT',
        message: 'subjectId is required',
        category: 'validation',
        requestId: 'req-client-001',
        retryable: false,
      });

      const tooLarge = buildSyncnotesProblemDetails({
        exception: new PayloadTooLargeException({
          code: 'FILE_TOO_LARGE',
          message: 'Too large',
        }),
        instance: '/api/v1/syncnotes/materials/import',
      });
      expect(tooLarge).toMatchObject({
        status: 413,
        category: 'validation',
        code: 'FILE_TOO_LARGE',
        retryable: false,
      });

      const unsupported = buildSyncnotesProblemDetails({
        exception: new UnsupportedMediaTypeException({
          code: 'UNSUPPORTED_FORMAT',
          message: 'Only PDF and XLSX',
        }),
        instance: '/api/v1/syncnotes/materials/import',
      });
      expect(unsupported).toMatchObject({
        status: 415,
        category: 'validation',
        code: 'UNSUPPORTED_FORMAT',
        retryable: false,
      });

      const unauth = buildSyncnotesProblemDetails({
        exception: new UnauthorizedException({
          code: 'AUTHENTICATION_REQUIRED',
          message: 'Missing identity',
        }),
        instance: '/api/v1/syncnotes/materials',
      });
      expect(unauth).toMatchObject({
        status: 401,
        category: 'authentication',
        code: 'AUTHENTICATION_REQUIRED',
        retryable: false,
      });

      const forbidden = buildSyncnotesProblemDetails({
        exception: new ForbiddenException({
          code: 'MATERIAL_NOT_AUTHORIZED',
          message: 'Denied',
        }),
        instance: '/api/v1/syncnotes/materials/mat-1',
      });
      expect(forbidden).toMatchObject({
        status: 403,
        category: 'authorization',
        code: 'MATERIAL_NOT_AUTHORIZED',
        retryable: false,
      });

      const notFound = buildSyncnotesProblemDetails({
        exception: new NotFoundException({
          code: 'MATERIAL_NOT_FOUND',
          message: 'Missing',
        }),
        instance: '/api/v1/syncnotes/materials/mat-404',
      });
      expect(notFound).toMatchObject({
        status: 404,
        category: 'not_found',
        code: 'MATERIAL_NOT_FOUND',
        retryable: false,
      });

      const conflict = buildSyncnotesProblemDetails({
        exception: new ConflictException({
          code: 'IDEMPOTENCY_KEY_CONFLICT',
          message: 'Key already used with different payload',
        }),
        instance: '/api/v1/syncnotes/materials/import',
      });
      expect(conflict).toMatchObject({
        type: 'urn:aura:syncnotes:problem:conflict',
        title: 'Idempotency Conflict',
        status: 409,
        category: 'conflict',
        code: 'IDEMPOTENCY_KEY_CONFLICT',
        retryable: false,
      });

      const prismaDown = buildSyncnotesProblemDetails({
        exception: new Prisma.PrismaClientInitializationError(
          'connect ECONNREFUSED 127.0.0.1:5432',
          '6.19.1',
        ),
        instance: '/api/v1/syncnotes/materials',
      });
      expect(prismaDown).toMatchObject({
        type: 'urn:aura:syncnotes:problem:dependency',
        title: 'Dependency Unavailable',
        status: 503,
        category: 'dependency',
        code: 'DEPENDENCY_UNAVAILABLE',
        retryable: true,
      });
      expect(prismaDown.detail).not.toContain('ECONNREFUSED');

      const timeout = buildSyncnotesProblemDetails({
        exception: new GatewayTimeoutException({
          code: 'PROCESSING_DEADLINE_EXCEEDED',
          message: 'Deadline exceeded',
        }),
        instance: '/api/v1/syncnotes/materials/import',
      });
      expect(timeout).toMatchObject({
        status: 504,
        category: 'timeout',
        retryable: true,
      });

      const internal = buildSyncnotesProblemDetails({
        exception: new Error('secret sql trace'),
        instance: '/api/v1/syncnotes/materials',
      });
      expect(internal).toMatchObject({
        status: 500,
        category: 'internal',
        code: 'INTERNAL_SERVER_ERROR',
        retryable: false,
      });
      expect(internal.detail).not.toContain('secret sql trace');

      expect(() =>
        rethrowSyncnotesDependencyError(
          new Prisma.PrismaClientKnownRequestError('Pool timeout', {
            code: 'P2024',
            clientVersion: '6.19.1',
          }),
        ),
      ).toThrow(ServiceUnavailableException);
    });
  });

  describe('worker processing timeout, concurrency limits, and cleanup lifecycle hook', () => {
      it(
        'should fail with PROCESSING_DEADLINE_EXCEEDED and set failed retention when import job times out',
        async () => {
      process.env.SYNCNOTES_PROCESSING_TIMEOUT_MS = '30';
      process.env.SYNCNOTES_FAILED_OPERATION_RETENTION_HOURS = '6';

      const clock = new MutableClock(new Date('2026-12-14T10:00:00.000Z'));
      const prismaMock = {
        processingOperation: {
          updateMany: vi.fn().mockResolvedValue({ count: 1 }),
          findUnique: vi.fn().mockResolvedValue({
            id: 'op-slow-1',
            materialId: 'mat-1',
            status: 'PROCESSING',
            material: {
              id: 'mat-1',
              ownerId: 'owner-1',
              subjectId: 'sub-1',
              periodId: 'per-1',
              status: 'ACTIVE',
              sources: [
                {
                  id: 'src-1',
                  reference: 'doc-1',
                  label: 'pdf',
                  metadata: {
                    purpose: 'study',
                    fileName: 'a.pdf',
                    fileSize: 2048,
                    format: 'pdf',
                  },
                },
              ],
            },
          }),
        },
      };

      const slowExecutor: SyncnotesImportJobExecutor = {
        execute: () =>
          new Promise<void>((resolve) => {
            const t = setTimeout(resolve, 250);
            t.unref?.();
          }),
      };

      const worker = new SyncnotesImportWorker(
        prismaMock as unknown as PrismaService,
        slowExecutor,
        clock,
      );

      await worker.processOperation('op-slow-1');
      expect(prismaMock.processingOperation.updateMany).toHaveBeenLastCalledWith(
        expect.objectContaining({
          data: expect.objectContaining({
            status: 'FAILED',
            errorCode: 'PROCESSING_DEADLINE_EXCEEDED',
            retentionUntil: new Date('2026-12-14T16:00:00.000Z'),
          }),
        }),
      );

      await worker.onModuleDestroy();
    });

    it('should cap concurrent worker execution when SYNCNOTES_MAX_CONCURRENT_OPERATIONS is set', async () => {
      process.env.SYNCNOTES_MAX_CONCURRENT_OPERATIONS = '1';

      let activeCount = 0;
      let peakActive = 0;

      const prismaMock = {
        processingOperation: {
          updateMany: vi.fn().mockResolvedValue({ count: 1 }),
          findUnique: vi.fn().mockImplementation(async ({ where }) => ({
            id: where.id,
            materialId: `mat-${where.id}`,
            status: 'PROCESSING',
            material: {
              id: `mat-${where.id}`,
              ownerId: 'owner-1',
              subjectId: 'sub-1',
              periodId: 'per-1',
              status: 'ACTIVE',
              sources: [
                {
                  id: `src-${where.id}`,
                  reference: `doc-${where.id}`,
                  label: 'pdf',
                  metadata: {
                    purpose: 'study',
                    fileName: 'a.pdf',
                    fileSize: 2048,
                    format: 'pdf',
                  },
                },
              ],
            },
          })),
        },
      };

      const trackedExecutor: SyncnotesImportJobExecutor = {
        execute: async () => {
          activeCount += 1;
          peakActive = Math.max(peakActive, activeCount);
          await new Promise<void>((resolve) => setTimeout(resolve, 20));
          activeCount -= 1;
        },
      };

      const worker = new SyncnotesImportWorker(
        prismaMock as unknown as PrismaService,
        trackedExecutor,
      );

      worker.enqueue('op-c-1');
      worker.enqueue('op-c-2');
      worker.enqueue('op-c-3');
      await worker.waitForIdle();

      expect(peakActive).toBe(1);
      await worker.onModuleDestroy();
    });

    it('should support dry-run cleanup and map DB outage to 503 when running retention cleanup', async () => {
      const clock = new MutableClock(new Date('2026-12-16T12:00:00.000Z'));
      const prismaMock = {
        processingOperation: {
          findMany: vi
            .fn()
            .mockResolvedValueOnce([
              { id: 'op-fail-1', status: OperationStatus.FAILED },
              { id: 'op-ok-1', status: OperationStatus.SUCCEEDED },
            ])
            .mockResolvedValueOnce([{ id: 'op-key-1' }]),
          deleteMany: vi.fn(),
          updateMany: vi.fn(),
        },
        materialVersion: {
          findMany: vi.fn().mockResolvedValueOnce([{ id: 'ver-fail-1' }]),
          deleteMany: vi.fn(),
        },
      };

      const cleanup = new SyncnotesRetentionCleanupService(
        prismaMock as unknown as PrismaService,
        clock,
      );
      cleanup.registerInMemoryPruner((_now, _dryRun) => 2);

      const dryReport = await cleanup.runCleanup({ dryRun: true });
      expect(dryReport).toMatchObject({
        executedAt: '2026-12-16T12:00:00.000Z',
        dryRun: true,
        expiredOperationsDeleted: 2,
        expiredFailedOperationsDeleted: 1,
        expiredSucceededOperationsDeleted: 1,
        expiredFailedVersionsDeleted: 1,
        expiredIdempotencyKeysReleased: 1,
        expiredInMemoryIdempotencyKeysPurged: 2,
        activeMaterialsDeleted: 0,
        externalOriginalsDeleted: false,
      });
      expect(prismaMock.processingOperation.deleteMany).not.toHaveBeenCalled();
      expect(prismaMock.processingOperation.updateMany).not.toHaveBeenCalled();
      expect(prismaMock.materialVersion.deleteMany).not.toHaveBeenCalled();

      // Dependency failure maps to 503 DEPENDENCY_UNAVAILABLE
      prismaMock.processingOperation.findMany.mockRejectedValueOnce(
        new Prisma.PrismaClientInitializationError('DB offline', '6.19.1'),
      );
      await expect(cleanup.runCleanup()).rejects.toBeInstanceOf(
        ServiceUnavailableException,
      );

      // Lifecycle hook starts/stops cleanly when SYNCNOTES_CLEANUP_INTERVAL_MS > 0
      process.env.SYNCNOTES_CLEANUP_INTERVAL_MS = '60000';
      cleanup.onModuleInit();
      cleanup.onModuleDestroy();
    });
  });
});

const databaseSuite = process.env.DATABASE_URL ? describe : describe.skip;

databaseSuite('SyncNotes SN-16 PostgreSQL integration', () => {
  let envSnapshot: Record<string, string | undefined>;
  let app: INestApplication;
  let prisma: PrismaService;
  let worker: SyncnotesImportWorker;
  let cleanupService: SyncnotesRetentionCleanupService;
  let clock: MutableClock;
  const createdOwnerIds: string[] = [];
  const createdMaterialIds: string[] = [];

  beforeAll(async () => {
    clock = new MutableClock(new Date('2026-12-14T12:00:00.000Z'));

    const moduleFixture = await Test.createTestingModule({
      imports: [SyncnotesModule],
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

    app = moduleFixture.createNestApplication();
    await app.init();

    prisma = moduleFixture.get(PrismaService);
    worker = moduleFixture.get(SyncnotesImportWorker);
    cleanupService = moduleFixture.get(SyncnotesRetentionCleanupService);
  });

  beforeEach(() => {
    envSnapshot = snapshotEnv();
    clock.set(new Date('2026-12-14T12:00:00.000Z'));
  });

  afterEach(async () => {
    await worker.waitForIdle();
    restoreEnv(envSnapshot);
  });

  afterAll(async () => {
    await worker.waitForIdle();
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
  });

  const createOwner = async (suffix: string) => {
    const owner = await prisma.owner.create({
      data: {
        externalId: `sn16-pg-${suffix}-${randomUUID()}`,
        displayName: `SN16 ${suffix}`,
      },
    });
    createdOwnerIds.push(owner.id);
    return owner;
  };

  it('should replay canonical imports, reject conflicts with 409, and expire idempotency keys when run on PostgreSQL', async () => {
    const ownerA = await createOwner('owner-a');
    const ownerB = await createOwner('owner-b');
    const server = app.getHttpServer() as App;
    const idemKey = `pg-sn16-import-${randomUUID()}`;
    const docId = `doc-sn16-${randomUUID()}`;

    const firstPayload = {
      documentId: docId,
      ownerId: ownerA.id,
      subjectId: 'subject-sistemas',
      periodId: 'period-2026-2',
      purpose: 'study',
      fileName: 'sistemas-distribuidos.pdf',
      fileSize: 8192,
      mediaType: 'application/pdf',
      extension: '.pdf',
      metadata: {
        title: 'Sistemas Distribuidos',
        pageCount: 15,
        tags: ['consenso', 'replicacion'],
      },
    };

    // 1. First import with Idempotency-Key
    const first = await request(server)
      .post('/api/v1/syncnotes/materials/import')
      .set('idempotency-key', idemKey)
      .send(firstPayload)
      .expect(202);
    createdMaterialIds.push(first.body.data.materialId);

    await worker.waitForOperation(first.body.data.operationId);

    // 2. Canonical equivalent replay (owner externalId + reordered metadata keys + uppercase extension/MIME)
    const replay = await request(server)
      .post('/api/v1/syncnotes/materials/import')
      .set('idempotency-key', idemKey)
      .send({
        ...firstPayload,
        ownerId: ownerA.externalId,
        mediaType: 'APPLICATION/PDF',
        extension: 'PDF',
        metadata: {
          tags: ['consenso', 'replicacion'],
          pageCount: 15,
          title: 'Sistemas Distribuidos',
        },
      })
      .expect(202);

    expect(replay.body.data).toEqual(first.body.data);

    // 3. Replay survives across a fresh SyncnotesService instance (process restart)
    const freshService = new SyncnotesService(
      prisma,
      worker,
      new MaterialAccessService(new MaterialAccessRepository(prisma)),
      clock,
    );
    const restartReplay = await freshService.importMaterial(firstPayload, {
      idempotencyKey: idemKey,
    });
    expect(restartReplay).toEqual(first.body.data);

    // Verify zero duplicates created in PostgreSQL
    const matchingMaterials = await prisma.studyMaterial.findMany({
      where: {
        ownerId: ownerA.id,
        sources: { some: { reference: docId } },
      },
      include: { operations: true },
    });
    expect(matchingMaterials).toHaveLength(1);
    expect(matchingMaterials[0]?.operations).toHaveLength(1);
    expect(matchingMaterials[0]?.operations[0]?.idempotencyKey).toBe(idemKey);

    // 4. Same Idempotency-Key with different payload -> 409 Problem Details
    await request(server)
      .post('/api/v1/syncnotes/materials/import')
      .set('idempotency-key', idemKey)
      .set('x-request-id', 'req-sn16-conflict-1')
      .send({
        ...firstPayload,
        fileSize: 16384,
      })
      .expect(409)
      .expect((res) => {
        expect(res.headers['content-type']).toContain(
          'application/problem+json',
        );
        expect(res.headers['x-request-id']).toBe('req-sn16-conflict-1');
        expect(res.body).toMatchObject({
          type: 'urn:aura:syncnotes:problem:conflict',
          title: 'Idempotency Conflict',
          status: 409,
          code: 'IDEMPOTENCY_KEY_CONFLICT',
          category: 'conflict',
          requestId: 'req-sn16-conflict-1',
          retryable: false,
        });
      });

    // 5. Different user reusing the same Idempotency-Key with their own document -> 409 without leaking ownerA's data
    await request(server)
      .post('/api/v1/syncnotes/materials/import')
      .set('idempotency-key', idemKey)
      .send({
        ...firstPayload,
        ownerId: ownerB.id,
        documentId: `doc-owner-b-${randomUUID()}`,
      })
      .expect(409)
      .expect((res) => {
        expect(res.body.code).toBe('IDEMPOTENCY_KEY_CONFLICT');
        expect(res.body.detail).not.toContain(docId);
        expect(res.body.detail).not.toContain(ownerA.id);
      });

    // 6. Retirement colliding with active import Idempotency-Key -> 409
    await request(server)
      .delete(`/api/v1/syncnotes/materials/${first.body.data.materialId}`)
      .query({ expectedVersion: 1 })
      .set('x-owner-id', ownerA.id)
      .set('x-confirmation-id', 'confirm-sn16-collision')
      .set('idempotency-key', idemKey)
      .expect(409)
      .expect((res) => {
        expect(res.body.code).toBe('IDEMPOTENCY_KEY_CONFLICT');
      });

    // 7. Configurable idempotency window expiry releases the key on terminal operation
    process.env.SYNCNOTES_IDEMPOTENCY_WINDOW_HOURS = '2';
    // Move existing operation's createdAt back by 3 hours relative to clock so PostgreSQL's NOW() default doesn't interfere
    const threeHoursEarlier = new Date(
      clock.now().getTime() - 3 * MILLISECONDS_PER_HOUR,
    );
    await prisma.processingOperation.update({
      where: { id: first.body.data.operationId },
      data: { createdAt: threeHoursEarlier },
    });

    const newDocAfterExpiry = `doc-after-expiry-${randomUUID()}`;
    const afterExpiry = await request(server)
      .post('/api/v1/syncnotes/materials/import')
      .set('idempotency-key', idemKey)
      .send({
        ...firstPayload,
        documentId: newDocAfterExpiry,
      })
      .expect(202);
    createdMaterialIds.push(afterExpiry.body.data.materialId);
    await worker.waitForOperation(afterExpiry.body.data.operationId);

    expect(afterExpiry.body.data.materialId).not.toBe(first.body.data.materialId);
    expect(afterExpiry.body.data.operationId).not.toBe(first.body.data.operationId);

    const oldOpAfterRelease = await prisma.processingOperation.findUnique({
      where: { id: first.body.data.operationId },
    });
    expect(oldOpAfterRelease).not.toBeNull();
    expect(oldOpAfterRelease?.idempotencyKey).toBeNull();
  });

  it('should allow reads without Idempotency-Key and enforce retirement key replay and 409 conflicts when strict mode is enabled', async () => {
    const owner = await createOwner('reads');
    const server = app.getHttpServer() as App;

    const material = await prisma.studyMaterial.create({
      data: {
        ownerId: owner.id,
        subjectId: 'subject-reads-sn16',
        periodId: 'period-2026-2',
        title: 'Apuntes de Redes',
        sources: {
          create: {
            sourceType: SourceType.EXTERNAL_REFERENCE,
            reference: `doc-reads-${randomUUID()}`,
            label: 'pdf',
            metadata: {
              purpose: 'study',
              fileName: 'redes.pdf',
              fileSize: 4096,
              format: 'pdf',
              mediaType: 'application/pdf',
              extension: '.pdf',
            },
          },
        },
        versions: {
          create: {
            versionNumber: 1,
            status: MaterialVersionStatus.READY,
            checksum: 'chk-reads-v1',
            blocks: {
              create: {
                ordinal: 0,
                blockType: ContentBlockType.TEXT,
                text: 'TCP proporciona entrega ordenada y confiable mediante confirmaciones acumulativas.',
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
        },
        operations: {
          create: {
            operationType: OperationType.INGEST,
            status: OperationStatus.SUCCEEDED,
            retentionUntil: new Date('2026-12-21T12:00:00.000Z'),
          },
        },
      },
      include: { operations: true },
    });
    createdMaterialIds.push(material.id);

    const secondMaterial = await prisma.studyMaterial.create({
      data: {
        ownerId: owner.id,
        subjectId: 'subject-reads-sn16',
        periodId: 'period-2026-2',
        title: 'Segundo Material',
      },
    });
    createdMaterialIds.push(secondMaterial.id);

    // Enable strict idempotency requirement for write endpoints
    process.env.SYNCNOTES_REQUIRE_IDEMPOTENCY_KEY = 'true';

    // Write without key -> 422 IDEMPOTENCY_KEY_REQUIRED
    await request(server)
      .post('/api/v1/syncnotes/materials/import')
      .send({
        documentId: `doc-no-key-${randomUUID()}`,
        ownerId: owner.id,
        subjectId: 'subject-reads-sn16',
        periodId: 'period-2026-2',
        purpose: 'study',
        fileName: 'sin-clave.pdf',
        fileSize: 2048,
        mediaType: 'application/pdf',
        extension: '.pdf',
      })
      .expect(422)
      .expect((res) => {
        expect(res.body.code).toBe('IDEMPOTENCY_KEY_REQUIRED');
        expect(res.body.category).toBe('validation');
      });

    // ALL read-only endpoints MUST succeed WITHOUT Idempotency-Key
    await request(server).get('/api/v1/syncnotes').expect(200);
    await request(server)
      .get('/api/v1/syncnotes/materials')
      .set('x-owner-id', owner.id)
      .expect(200);
    await request(server)
      .get(`/api/v1/syncnotes/materials/${material.id}`)
      .set('x-owner-id', owner.id)
      .expect(200);
    await request(server)
      .get(`/api/v1/syncnotes/materials/${material.id}/content`)
      .set('x-owner-id', owner.id)
      .expect(200);
    await request(server)
      .get(`/api/v1/syncnotes/operations/${material.operations[0]!.id}`)
      .set('x-owner-id', owner.id)
      .expect(200);
    await request(server)
      .post('/api/v1/syncnotes/consultas')
      .set('x-owner-id', owner.id)
      .send({
        question: '¿Qué proporciona TCP?',
        subjectId: 'subject-reads-sn16',
      })
      .expect(200)
      .expect((res) => {
        expect(res.body.data.answerStatus).toBe('answered');
      });

    // Retirement write with Idempotency-Key: first 200, same-key replay 200, different material 409, import reusing retirement key 409
    const retireKey = `pg-retire-sn16-${randomUUID()}`;
    const retireFirst = await request(server)
      .delete(`/api/v1/syncnotes/materials/${material.id}`)
      .query({ expectedVersion: 1 })
      .set('x-owner-id', owner.id)
      .set('x-confirmation-id', 'confirm-sn16-retire')
      .set('idempotency-key', retireKey)
      .expect(200);

    const retireReplay = await request(server)
      .delete(`/api/v1/syncnotes/materials/${material.id}`)
      .query({ expectedVersion: 1 })
      .set('x-owner-id', owner.id)
      .set('x-confirmation-id', 'confirm-sn16-retire')
      .set('idempotency-key', retireKey)
      .expect(200);
    expect(retireReplay.body.data.idempotentReplay).toBe(true);
    expect(retireReplay.body.data.retiredAt).toBe(retireFirst.body.data.retiredAt);

    await request(server)
      .delete(`/api/v1/syncnotes/materials/${secondMaterial.id}`)
      .query({ expectedVersion: 1 })
      .set('x-owner-id', owner.id)
      .set('x-confirmation-id', 'confirm-sn16-retire-2')
      .set('idempotency-key', retireKey)
      .expect(409)
      .expect((res) => {
        expect(res.body.code).toBe('IDEMPOTENCY_KEY_CONFLICT');
      });

    await request(server)
      .post('/api/v1/syncnotes/materials/import')
      .set('idempotency-key', retireKey)
      .send({
        documentId: `doc-collide-retire-${randomUUID()}`,
        ownerId: owner.id,
        subjectId: 'subject-reads-sn16',
        periodId: 'period-2026-2',
        purpose: 'study',
        fileName: 'colision.pdf',
        fileSize: 2048,
        mediaType: 'application/pdf',
        extension: '.pdf',
      })
      .expect(409)
      .expect((res) => {
        expect(res.body.code).toBe('IDEMPOTENCY_KEY_CONFLICT');
      });
  });

  it('should clean up expired failed artifacts without deleting active materials or READY versions when run on PostgreSQL', async () => {
    const owner = await createOwner('cleanup');
    const server = app.getHttpServer() as App;
    const t0 = new Date('2026-12-10T10:00:00.000Z');
    const cleanupTime = new Date('2026-12-11T12:00:00.000Z'); // T0 + 26h

    // Active material A with READY v1 + ContentBlock, expired FAILED v2, expired FAILED op, retained SUCCEEDED op (past 24h key window, within 7d retention), and in-flight QUEUED op
    const activeMatA = await prisma.studyMaterial.create({
      data: {
        ownerId: owner.id,
        subjectId: 'subject-cleanup-sn16',
        periodId: 'period-2026-2',
        title: 'Material Activo Protegido',
        status: MaterialStatus.ACTIVE,
        sources: {
          create: {
            sourceType: SourceType.EXTERNAL_REFERENCE,
            reference: `doc-active-orig-${randomUUID()}`,
            label: 'pdf',
            metadata: {
              purpose: 'study',
              fileName: 'activo.pdf',
              fileSize: 4096,
              format: 'pdf',
              mediaType: 'application/pdf',
              extension: '.pdf',
            },
          },
        },
        versions: {
          create: [
            {
              versionNumber: 1,
              status: MaterialVersionStatus.READY,
              checksum: 'chk-ready-v1',
              createdAt: t0,
              blocks: {
                create: {
                  ordinal: 0,
                  blockType: ContentBlockType.TEXT,
                  text: 'El teorema de CAP establece el compromiso entre consistencia, disponibilidad y tolerancia a particiones.',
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
            {
              versionNumber: 2,
              status: MaterialVersionStatus.FAILED,
              checksum: 'chk-failed-v2',
              createdAt: t0,
            },
          ],
        },
      },
      include: { versions: true, sources: true },
    });
    createdMaterialIds.push(activeMatA.id);

    const readyVersion = activeMatA.versions.find(
      (v) => v.status === MaterialVersionStatus.READY,
    )!;
    const failedVersion = activeMatA.versions.find(
      (v) => v.status === MaterialVersionStatus.FAILED,
    )!;
    const expiredIdemKey = `pg-sn16-expired-key-${randomUUID()}`;

    const expiredFailedOp = await prisma.processingOperation.create({
      data: {
        materialId: activeMatA.id,
        versionId: failedVersion.id,
        operationType: OperationType.EXTRACT,
        status: OperationStatus.FAILED,
        errorCode: 'PDF_PARSE_ERROR',
        errorMessage: 'Corrupted temp stream',
        createdAt: t0,
        completedAt: t0,
        retentionUntil: new Date(t0.getTime() + 24 * MILLISECONDS_PER_HOUR), // expired by cleanupTime
      },
    });

    const retainedSucceededOp = await prisma.processingOperation.create({
      data: {
        materialId: activeMatA.id,
        versionId: readyVersion.id,
        operationType: OperationType.INGEST,
        status: OperationStatus.SUCCEEDED,
        idempotencyKey: expiredIdemKey,
        createdAt: t0,
        completedAt: t0,
        retentionUntil: new Date(t0.getTime() + 7 * MILLISECONDS_PER_DAY), // NOT expired yet
      },
    });

    const inflightQueuedOp = await prisma.processingOperation.create({
      data: {
        materialId: activeMatA.id,
        operationType: OperationType.NORMALIZE,
        status: OperationStatus.QUEUED,
        idempotencyKey: `pg-sn16-inflight-key-${randomUUID()}`,
        createdAt: t0,
        retentionUntil: new Date(t0.getTime() + 12 * MILLISECONDS_PER_HOUR), // even with old retentionUntil, QUEUED must NOT be deleted
      },
    });

    const nonExpiredFailedOp = await prisma.processingOperation.create({
      data: {
        materialId: activeMatA.id,
        operationType: OperationType.EXTRACT,
        status: OperationStatus.FAILED,
        errorCode: 'TEMP_ERROR',
        errorMessage: 'Still within retention',
        createdAt: cleanupTime,
        completedAt: cleanupTime,
        retentionUntil: new Date(
          cleanupTime.getTime() + 24 * MILLISECONDS_PER_HOUR,
        ),
      },
    });

    const report = await cleanupService.runCleanup({ now: cleanupTime });

    expect(report.activeMaterialsDeleted).toBe(0);
    expect(report.externalOriginalsDeleted).toBe(false);
    expect(report.expiredFailedOperationsDeleted).toBeGreaterThanOrEqual(1);
    expect(report.expiredFailedVersionsDeleted).toBeGreaterThanOrEqual(1);
    expect(report.expiredIdempotencyKeysReleased).toBeGreaterThanOrEqual(1);

    // Expired FAILED op and expired FAILED version were deleted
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

    // Retained SUCCEEDED op still exists, and its expired 24h idempotencyKey was released
    const refreshedSucceeded = await prisma.processingOperation.findUnique({
      where: { id: retainedSucceededOp.id },
    });
    expect(refreshedSucceeded).not.toBeNull();
    expect(refreshedSucceeded?.idempotencyKey).toBeNull();

    // In-flight QUEUED op and non-expired FAILED op were preserved
    expect(
      await prisma.processingOperation.findUnique({
        where: { id: inflightQueuedOp.id },
      }),
    ).not.toBeNull();
    expect(
      await prisma.processingOperation.findUnique({
        where: { id: nonExpiredFailedOp.id },
      }),
    ).not.toBeNull();

    // Active material, READY version, ContentBlock, and external Source reference are 100% preserved
    const preservedMaterial = await prisma.studyMaterial.findUnique({
      where: { id: activeMatA.id },
      include: {
        sources: true,
        versions: { include: { blocks: true } },
      },
    });
    expect(preservedMaterial?.status).toBe(MaterialStatus.ACTIVE);
    expect(preservedMaterial?.sources).toHaveLength(1);
    expect(preservedMaterial?.sources[0]?.reference).toBe(
      activeMatA.sources[0]?.reference,
    );
    expect(preservedMaterial?.versions).toHaveLength(1);
    expect(preservedMaterial?.versions[0]?.id).toBe(readyVersion.id);
    expect(preservedMaterial?.versions[0]?.blocks).toHaveLength(1);

    // Active material remains fully queryable over HTTP after cleanup
    await request(server)
      .get(`/api/v1/syncnotes/materials/${activeMatA.id}/content`)
      .set('x-owner-id', owner.id)
      .expect(200)
      .expect((res) => {
        expect(res.body.data.blockCount).toBe(1);
      });
  });

  it('should return 422, 403, and 503 Problem Details when validation, auth, or DB dependency fails', async () => {
    const owner = await createOwner('errors');
    const server = app.getHttpServer() as App;

    // 422 Validation
    await request(server)
      .post('/api/v1/syncnotes/materials/import')
      .set('idempotency-key', '   ')
      .send({
        documentId: 'doc-err-1',
        ownerId: owner.id,
        subjectId: 'sub-1',
        periodId: 'per-1',
        purpose: 'study',
        fileName: 'a.pdf',
        fileSize: 2048,
        mediaType: 'application/pdf',
        extension: '.pdf',
      })
      .expect(422)
      .expect((res) => {
        expect(res.headers['content-type']).toContain(
          'application/problem+json',
        );
        expect(res.body).toMatchObject({
          status: 422,
          code: 'INVALID_IDEMPOTENCY_KEY',
          category: 'validation',
          retryable: false,
        });
      });

    // 403 Authorization
    await request(server)
      .post('/api/v1/syncnotes/materials/import')
      .send({
        documentId: 'doc-err-2',
        ownerId: 'unknown-owner-id',
        subjectId: 'sub-1',
        periodId: 'per-1',
        purpose: 'study',
        fileName: 'a.pdf',
        fileSize: 2048,
        mediaType: 'application/pdf',
        extension: '.pdf',
      })
      .expect(403)
      .expect((res) => {
        expect(res.headers['content-type']).toContain(
          'application/problem+json',
        );
        expect(res.body).toMatchObject({
          status: 403,
          code: 'DOCUMENT_NOT_AUTHORIZED',
          category: 'authorization',
          retryable: false,
        });
      });

    // 503 Dependency unavailable (simulated PostgreSQL init failure on import and list)
    const ownerSpy = vi
      .spyOn(prisma.owner, 'findUnique')
      .mockRejectedValueOnce(
        new Prisma.PrismaClientInitializationError('DB unreachable', '6.19.1'),
      );
    await request(server)
      .post('/api/v1/syncnotes/materials/import')
      .send({
        documentId: 'doc-err-3',
        ownerId: owner.externalId,
        subjectId: 'sub-1',
        periodId: 'per-1',
        purpose: 'study',
        fileName: 'a.pdf',
        fileSize: 2048,
        mediaType: 'application/pdf',
        extension: '.pdf',
      })
      .expect(503)
      .expect((res) => {
        expect(res.headers['content-type']).toContain(
          'application/problem+json',
        );
        expect(res.body).toMatchObject({
          type: 'urn:aura:syncnotes:problem:dependency',
          status: 503,
          code: 'DEPENDENCY_UNAVAILABLE',
          category: 'dependency',
          retryable: true,
        });
      });
    ownerSpy.mockRestore();

    const listSpy = vi
      .spyOn(prisma.studyMaterial, 'findMany')
      .mockRejectedValueOnce(
        new Prisma.PrismaClientKnownRequestError('Connection pool timeout', {
          code: 'P2024',
          clientVersion: '6.19.1',
        }),
      );
    await request(server)
      .get('/api/v1/syncnotes/materials')
      .set('x-owner-id', owner.id)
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
    listSpy.mockRestore();
  });
});
