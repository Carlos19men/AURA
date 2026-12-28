import { INestApplication, Logger } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import {
  AcademicImportOperationStatus,
  AcademicImportOperationType,
  AcademicSourceType,
} from '@prisma/client';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { ResponseCompleteness } from '../common/constants/http.constants.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { ImportOperationRunnerService } from './application/import-operation-runner.service.js';
import {
  ImportExecutionOutcome,
  ImportJobChannel,
  ScheduleOperationResponseStatus,
} from './domain/syncacademia.enums.js';
import { LocalActorContextAdapter } from './infrastructure/adapters/local-actor-context.adapter.js';
import {
  LocalImportJobExecutorAdapter,
} from './infrastructure/adapters/local-import-job-executor.adapter.js';
import {
  ErrorCode,
  IMPORT_EXECUTION_ERROR_CODE,
  IMPORT_NEEDS_INPUT_WARNING,
  IMPORT_RESULT_KIND_CANVAS,
  IMPORT_RESULT_KIND_SCHEDULE,
  ImportProgress,
  SCANNED_PDF_OCR_WARNING,
  UNVERIFIED_SOURCE_WARNING,
} from './syncacademia.constants.js';
import { SyncacademiaModule } from './syncacademia.module.js';
import { LocalDocumentStorageAdapter } from './infrastructure/adapters/local-document-storage.adapter.js';

interface StoredOperation {
  id: string;
  sourceId: string;
  ownerId: string;
  periodId: string;
  operationType: AcademicImportOperationType;
  status: AcademicImportOperationStatus;
  purpose: string | null;
  declaredFormat: string | null;
  idempotencyKey: string | null;
  requestId: string | null;
  metadata: Record<string, unknown> | null;
  errorCode: string | null;
  errorMessage: string | null;
  createdAt: Date;
  startedAt: Date | null;
  completedAt: Date | null;
}

interface SharedStore {
  sources: Map<
    string,
    {
      id: string;
      sourceType: AcademicSourceType;
      documentId: string | null;
      metadata: Record<string, unknown> | null;
    }
  >;
  owners: Map<
    string,
    { id: string; externalId: string; displayName: string | null }
  >;
  operations: Map<string, StoredOperation>;
  seq: number;
}

function createSharedStore(): SharedStore {
  return {
    sources: new Map(),
    owners: new Map(),
    operations: new Map(),
    seq: 1,
  };
}

function createPrismaMock(store: SharedStore) {
  const period = {
    id: '00000000-0000-4000-8000-000000000501',
    externalId: 'period-2026-1',
    name: '2026-1',
    status: 'ACTIVE',
    startsAt: new Date('2026-01-15T00:00:00.000Z'),
    endsAt: new Date('2026-05-30T00:00:00.000Z'),
  };

  const attachRelations = (op: StoredOperation) => ({
    ...op,
    source: store.sources.get(op.sourceId)!,
    owner: [...store.owners.values()].find((o) => o.id === op.ownerId) ?? null,
    period,
  });

  const importOperationDelegate = {
    findUnique: vi.fn(
      async ({
        where,
        select,
      }: {
        where: { id?: string; idempotencyKey?: string };
        select?: { metadata?: boolean };
      }) => {
        const found = where.id
          ? store.operations.get(where.id)
          : [...store.operations.values()].find(
              (item) => item.idempotencyKey === where.idempotencyKey,
            );
        if (!found) {
          return null;
        }
        if (select?.metadata) {
          return { metadata: found.metadata };
        }
        return attachRelations(found);
      },
    ),
    update: vi.fn(
      async ({
        where,
        data,
      }: {
        where: { id: string };
        data: Partial<StoredOperation>;
      }) => {
        const current = store.operations.get(where.id)!;
        const updated: StoredOperation = {
          ...current,
          ...data,
        };
        store.operations.set(where.id, updated);
        return attachRelations(updated);
      },
    ),
  };

  return {
    academicPeriod: {
      findFirst: vi.fn(async () => period),
    },
    importOperation: importOperationDelegate,
    $transaction: vi.fn(
      async <T>(callback: (tx: Record<string, unknown>) => Promise<T>) => {
        const tx = {
          academicOwner: {
            upsert: vi.fn(
              async ({
                where,
                create,
              }: {
                where: { externalId: string };
                create: { externalId: string; displayName: string | null };
              }) => {
                const existing = store.owners.get(where.externalId);
                if (existing) {
                  return existing;
                }
                const created = {
                  id: `00000000-0000-4000-8000-${String(store.seq++).padStart(12, '0')}`,
                  externalId: create.externalId,
                  displayName: create.displayName,
                };
                store.owners.set(where.externalId, created);
                return created;
              },
            ),
          },
          academicSource: {
            create: vi.fn(
              async ({
                data,
              }: {
                data: {
                  sourceType: AcademicSourceType;
                  documentId: string | null;
                  metadata: Record<string, unknown> | null;
                };
              }) => {
                const created = {
                  id: `00000000-0000-4000-8000-${String(store.seq++).padStart(12, '0')}`,
                  sourceType: data.sourceType,
                  documentId: data.documentId,
                  metadata: data.metadata,
                };
                store.sources.set(created.id, created);
                return created;
              },
            ),
          },
          importOperation: {
            ...importOperationDelegate,
            create: vi.fn(
              async ({
                data,
              }: {
                data: {
                  sourceId: string;
                  ownerId: string;
                  periodId: string;
                  operationType: AcademicImportOperationType;
                  status: AcademicImportOperationStatus;
                  purpose: string | null;
                  declaredFormat: string | null;
                  idempotencyKey: string | null;
                  requestId: string | null;
                  metadata: Record<string, unknown> | null;
                };
              }) => {
                const created: StoredOperation = {
                  id: `00000000-0000-4000-8000-${String(store.seq++).padStart(12, '0')}`,
                  sourceId: data.sourceId,
                  ownerId: data.ownerId,
                  periodId: data.periodId,
                  operationType: data.operationType,
                  status: data.status,
                  purpose: data.purpose,
                  declaredFormat: data.declaredFormat,
                  idempotencyKey: data.idempotencyKey,
                  requestId: data.requestId,
                  metadata: data.metadata,
                  errorCode: null,
                  errorMessage: null,
                  createdAt: new Date(),
                  startedAt: null,
                  completedAt: null,
                };
                store.operations.set(created.id, created);
                return created;
              },
            ),
          },
        };
        return callback(tx);
      },
    ),
  };
}

async function createTestApp(store: SharedStore) {
  const moduleFixture: TestingModule = await Test.createTestingModule({
    imports: [SyncacademiaModule],
  })
    .overrideProvider(PrismaService)
    .useValue(createPrismaMock(store))
    .compile();

  const app = moduleFixture.createNestApplication();
  await app.init();

  return {
    app,
    runner: moduleFixture.get(ImportOperationRunnerService),
    executor: moduleFixture.get(LocalImportJobExecutorAdapter),
    storage: moduleFixture.get(LocalDocumentStorageAdapter),
  };
}

describe('SyncAcademia Async Import Operations (SA-06)', () => {
  let store: SharedStore;
  let app: INestApplication<App>;
  let runner: ImportOperationRunnerService;
  let executor: LocalImportJobExecutorAdapter;
  let storage: LocalDocumentStorageAdapter;

  beforeEach(async () => {
    store = createSharedStore();
    const ctx = await createTestApp(store);
    app = ctx.app;
    runner = ctx.runner;
    executor = ctx.executor;
    storage = ctx.storage;
    executor.reset();
  });

  afterEach(async () => {
    executor.reset();
    vi.restoreAllMocks();
    await app.close();
  });

  it('should return 202 queued without confirming data and finish in succeeded', async () => {
    let releaseExecution!: () => void;
    const gate = new Promise<void>((resolve) => {
      releaseExecution = resolve;
    });
    executor.setHandler(async (input) => {
      await gate;
      return {
        outcome: ImportExecutionOutcome.SUCCEEDED,
        resultRefs: [
          {
            kind: IMPORT_RESULT_KIND_SCHEDULE,
            id: `res-academia-${input.operationId}`,
            version: input.sourceVersion,
          },
        ],
        warnings: [],
        missingFields: [],
      };
    });

    const accepted = await request(app.getHttpServer())
      .post('/api/v1/syncacademia/importaciones/horario')
      .set('Authorization', 'Bearer local-student-001')
      .set('X-Request-Id', 'req-sa06-ok')
      .set('X-Correlation-Id', 'corr-sa06-ok')
      .send({
        documentId: 'doc-horario-2026-01',
        periodId: '2026-1',
        purpose: 'academic_schedule_import',
        declaredFormat: 'application/pdf',
      })
      .expect(202);

    const { operationId, statusUrl } = accepted.body.data;
    expect(accepted.body.data.status).toBe(
      ScheduleOperationResponseStatus.QUEUED,
    );

    const beforeCompletion = await request(app.getHttpServer())
      .get(statusUrl)
      .set('Authorization', 'Bearer local-student-001')
      .expect(200);

    expect([
      ScheduleOperationResponseStatus.QUEUED,
      ScheduleOperationResponseStatus.PROCESSING,
    ]).toContain(beforeCompletion.body.data.status);
    expect(beforeCompletion.body.data).toMatchObject({
      operationId,
      confirmed: false,
      resultRefs: [],
      correlationId: 'corr-sa06-ok',
    });

    releaseExecution();
    await runner.flushPendingJobs();

    const afterCompletion = await request(app.getHttpServer())
      .get(statusUrl)
      .set('Authorization', 'Bearer local-student-001')
      .expect(200);

    expect(afterCompletion.body.data).toMatchObject({
      operationId,
      status: ScheduleOperationResponseStatus.SUCCEEDED,
      channel: ImportJobChannel.PDF_SCHEDULE,
      progress: ImportProgress.COMPLETED,
      correlationId: 'corr-sa06-ok',
      confirmed: true,
      resultRefs: [
        {
          kind: IMPORT_RESULT_KIND_SCHEDULE,
          version: 1,
        },
      ],
      source: {
        sourceType: AcademicSourceType.PDF,
        documentId: 'doc-horario-2026-01',
        version: 1,
        certified: false,
      },
    });
  });

  it('should persist needs_input without confirming data when input is ambiguous', async () => {
    executor.setHandler(() =>
      LocalImportJobExecutorAdapter.buildNeedsInputResult(['section']),
    );

    const accepted = await request(app.getHttpServer())
      .post('/api/v1/syncacademia/importaciones/horario')
      .set('Authorization', 'Bearer local-student-001')
      .send({
        documentId: 'doc-horario-2026-01',
        periodId: '2026-1',
        purpose: 'academic_schedule_import',
        declaredFormat: 'application/pdf',
      })
      .expect(202);

    await runner.flushPendingJobs();

    const polled = await request(app.getHttpServer())
      .get(accepted.body.data.statusUrl)
      .set('Authorization', 'Bearer local-student-001')
      .expect(200);

    expect(polled.body.data).toMatchObject({
      status: ScheduleOperationResponseStatus.NEEDS_INPUT,
      confirmed: false,
      resultRefs: [],
      progress: ImportProgress.COMPLETED,
    });
    expect(polled.body.meta.completeness).toBe(ResponseCompleteness.PARTIAL);
    expect(polled.body.meta.missingFields).toEqual(['section']);
    expect(polled.body.meta.warnings).toContain(IMPORT_NEEDS_INPUT_WARNING);
  });

  it('should persist failed when executor throws unexpectedly', async () => {
    const logSpy = vi
      .spyOn(Logger.prototype, 'log')
      .mockImplementation(() => undefined);
    const warnSpy = vi
      .spyOn(Logger.prototype, 'warn')
      .mockImplementation(() => undefined);

    executor.setHandler(() => {
      throw new Error('Sensitive raw PDF content must not leak');
    });

    const accepted = await request(app.getHttpServer())
      .post('/api/v1/syncacademia/importaciones/horario')
      .set('Authorization', 'Bearer local-student-001')
      .send({
        documentId: 'doc-horario-2026-01',
        periodId: '2026-1',
        purpose: 'academic_schedule_import',
        declaredFormat: 'application/pdf',
      })
      .expect(202);

    await runner.flushPendingJobs();

    const polled = await request(app.getHttpServer())
      .get(accepted.body.data.statusUrl)
      .set('Authorization', 'Bearer local-student-001')
      .expect(200);

    expect(polled.body.data).toMatchObject({
      status: ScheduleOperationResponseStatus.FAILED,
      confirmed: false,
      resultRefs: [],
      errorCode: IMPORT_EXECUTION_ERROR_CODE,
    });

    const loggedText = [...logSpy.mock.calls, ...warnSpy.mock.calls]
      .flat()
      .join(' ');
    expect(loggedText).not.toContain('Sensitive raw PDF content');
  });

  it('should recover terminal state after restarting the Nest application', async () => {
    const accepted = await request(app.getHttpServer())
      .post('/api/v1/syncacademia/importaciones/horario')
      .set('Authorization', 'Bearer local-student-001')
      .set('X-Correlation-Id', 'corr-sa06-restart')
      .send({
        documentId: 'doc-horario-2026-01',
        periodId: '2026-1',
        purpose: 'academic_schedule_import',
        declaredFormat: 'application/pdf',
      })
      .expect(202);

    await runner.flushPendingJobs();
    await app.close();

    const restarted = await createTestApp(store);
    app = restarted.app;
    runner = restarted.runner;
    executor = restarted.executor;

    const recovered = await request(app.getHttpServer())
      .get(accepted.body.data.statusUrl)
      .set('Authorization', 'Bearer local-student-001')
      .expect(200);

    expect(recovered.body.data).toMatchObject({
      operationId: accepted.body.data.operationId,
      status: ScheduleOperationResponseStatus.NEEDS_INPUT,
      correlationId: 'corr-sa06-restart',
      confirmed: false,
      resultRefs: [],
      draftSummary: { requiresReview: true, canConfirm: false },
      draft: { confirmed: false, requiresReview: true },
    });
  });

  it('should persist an ambiguous PDF draft from the HTTP import and request review without confirming an agenda', async () => {
    const base = await storage.getDocumentDescriptor('doc-horario-2026-01');
    if (!base) throw new Error('Missing local schedule fixture');
    const stream = 'BT (PERIODO: 2026-1) Tj ET\nBT (Materia: Historia | Dia: Jueves | Hora: 14:00 - 16:00) Tj ET';
    const pdf = Buffer.from([
      '%PDF-1.4',
      '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj',
      '2 0 obj\n<< /Type /Pages /Count 1 >>\nendobj',
      '3 0 obj\n<< /Type /Page /Contents 4 0 R >>\nendobj',
      `4 0 obj\n<< /Length ${stream.length} >>\nstream\n${stream}\nendstream\nendobj`,
      ' '.repeat(1200),
      '%%EOF',
    ].join('\n'), 'latin1');
    storage.registerDocument({
      ...base,
      documentId: 'doc-sa08-ambiguous',
      fileName: 'sa08-ambiguous.pdf',
      sizeBytes: pdf.length,
      checksumSha256: 'synthetic-sa08-ambiguous',
    }, pdf);

    const accepted = await request(app.getHttpServer())
      .post('/api/v1/syncacademia/importaciones/horario')
      .set('Authorization', 'Bearer local-student-001')
      .send({
        documentId: 'doc-sa08-ambiguous',
        periodId: '2026-1',
        purpose: 'academic_schedule_import',
        declaredFormat: 'application/pdf',
      })
      .expect(202);
    await runner.flushPendingJobs();

    const response = await request(app.getHttpServer())
      .get(accepted.body.data.statusUrl)
      .set('Authorization', 'Bearer local-student-001')
      .expect(200);
    expect(response.body.data).toMatchObject({
      status: ScheduleOperationResponseStatus.NEEDS_INPUT,
      confirmed: false,
      resultRefs: [],
      draftSummary: { requiresReview: true, canConfirm: false },
      draft: { confirmed: false, requiresReview: true },
    });
    expect(response.body.data.draft.items[0].subjectId).toBeNull();
    expect(response.body.data.draft.issues.length).toBeGreaterThan(0);
    expect(store.operations.get(accepted.body.data.operationId)?.metadata?.draft).toBeDefined();

    await request(app.getHttpServer())
      .get(accepted.body.data.statusUrl)
      .set('Authorization', 'Bearer local-student-002')
      .expect(403);
  });

  it('should support canvas_sync jobs through the same async operation runner', async () => {
    const owner = {
      id: '00000000-0000-4000-8000-000000000901',
      externalId: 'fixture-student-001',
      displayName: 'Fixture Student',
    };
    const source = {
      id: '00000000-0000-4000-8000-000000000902',
      sourceType: AcademicSourceType.EXTERNAL,
      documentId: 'canvas-course-sync-01',
      metadata: { origin: ImportJobChannel.CANVAS_SYNC, certified: false },
    };
    const opId = '00000000-0000-4000-8000-000000000903';
    store.owners.set(owner.externalId, owner);
    store.sources.set(source.id, source);
    store.operations.set(opId, {
      id: opId,
      sourceId: source.id,
      ownerId: owner.id,
      periodId: '00000000-0000-4000-8000-000000000501',
      operationType: AcademicImportOperationType.ACADEMIC_DATA_IMPORT,
      status: AcademicImportOperationStatus.QUEUED,
      purpose: ImportJobChannel.CANVAS_SYNC,
      declaredFormat: null,
      idempotencyKey: null,
      requestId: 'req-canvas-01',
      metadata: {
        channel: ImportJobChannel.CANVAS_SYNC,
        correlationId: 'corr-canvas-01',
        progress: ImportProgress.QUEUED,
        confirmed: false,
        resultRefs: [],
        sourceVersion: 1,
      },
      errorCode: null,
      errorMessage: null,
      createdAt: new Date(),
      startedAt: null,
      completedAt: null,
    });

    await runner.processOperation({
      operationId: opId,
      channel: ImportJobChannel.CANVAS_SYNC,
      correlationId: 'corr-canvas-01',
      requestId: 'req-canvas-01',
      documentId: source.documentId,
      periodId: 'period-2026-1',
      sourceVersion: 1,
    });

    const response = await request(app.getHttpServer())
      .get(`/api/v1/syncacademia/operaciones/${opId}`)
      .set('Authorization', 'Bearer local-student-001')
      .expect(200);

    expect(response.body.data).toMatchObject({
      operationId: opId,
      status: ScheduleOperationResponseStatus.SUCCEEDED,
      channel: ImportJobChannel.CANVAS_SYNC,
      confirmed: true,
      resultRefs: [{ kind: IMPORT_RESULT_KIND_CANVAS, version: 1 }],
    });
  });

  it('should enforce 400, 401, 403, and 404 when querying operation status', async () => {
    const accepted = await request(app.getHttpServer())
      .post('/api/v1/syncacademia/importaciones/horario')
      .set('Authorization', 'Bearer local-student-001')
      .send({
        documentId: 'doc-horario-2026-01',
        periodId: '2026-1',
        purpose: 'academic_schedule_import',
        declaredFormat: 'application/pdf',
      })
      .expect(202);

    await request(app.getHttpServer())
      .get(accepted.body.data.statusUrl)
      .expect(401);

    await request(app.getHttpServer())
      .get(accepted.body.data.statusUrl)
      .set('Authorization', 'Bearer local-student-002')
      .expect(403);

    await request(app.getHttpServer())
      .get('/api/v1/syncacademia/operaciones/00000000-0000-4000-8000-999999999999')
      .set('Authorization', 'Bearer local-student-001')
      .expect(404);

    const invalidIdResponse = await request(app.getHttpServer())
      .get('/api/v1/syncacademia/operaciones/not-a-uuid')
      .set('Authorization', 'Bearer local-student-001')
      .expect(400);

    expect(invalidIdResponse.body).toMatchObject({
      status: 400,
      code: ErrorCode.BAD_REQUEST,
    });
  });

  it('should preserve OCR and unverified warnings after completion', async () => {
    const accepted = await request(app.getHttpServer())
      .post('/api/v1/syncacademia/importaciones/horario')
      .set('Authorization', 'Bearer local-student-001')
      .send({
        documentId: 'doc-horario-escaneado-2026-01',
        periodId: '2026-1',
        purpose: 'academic_schedule_import',
        declaredFormat: 'application/pdf',
      })
      .expect(202);

    await runner.flushPendingJobs();

    const completed = await request(app.getHttpServer())
      .get(accepted.body.data.statusUrl)
      .set('Authorization', 'Bearer local-student-001')
      .expect(200);

    expect(completed.body.meta.warnings).toContain(UNVERIFIED_SOURCE_WARNING);
    expect(completed.body.meta.warnings).toContain(SCANNED_PDF_OCR_WARNING);
  });

  it('should not re-execute an operation already in processing state', async () => {
    const executeSpy = vi.spyOn(executor, 'execute');
    const owner = {
      id: '00000000-0000-4000-8000-000000000911',
      externalId: 'fixture-student-001',
      displayName: 'Fixture Student',
    };
    const source = {
      id: '00000000-0000-4000-8000-000000000912',
      sourceType: AcademicSourceType.PDF,
      documentId: 'doc-horario-2026-01',
      metadata: { certified: false },
    };
    const opId = '00000000-0000-4000-8000-000000000913';
    store.owners.set(owner.externalId, owner);
    store.sources.set(source.id, source);
    store.operations.set(opId, {
      id: opId,
      sourceId: source.id,
      ownerId: owner.id,
      periodId: '00000000-0000-4000-8000-000000000501',
      operationType: AcademicImportOperationType.SCHEDULE_IMPORT,
      status: AcademicImportOperationStatus.PROCESSING,
      purpose: 'academic_schedule_import',
      declaredFormat: 'application/pdf',
      idempotencyKey: null,
      requestId: 'req-already-processing',
      metadata: {
        channel: ImportJobChannel.PDF_SCHEDULE,
        progress: ImportProgress.PROCESSING,
        confirmed: false,
        resultRefs: [],
        sourceVersion: 1,
      },
      errorCode: null,
      errorMessage: null,
      createdAt: new Date(),
      startedAt: new Date(),
      completedAt: null,
    });

    await runner.processOperation({
      operationId: opId,
      channel: ImportJobChannel.PDF_SCHEDULE,
      correlationId: 'corr-already-processing',
      requestId: 'req-already-processing',
      documentId: source.documentId,
      periodId: 'period-2026-1',
      sourceVersion: 1,
    });

    expect(executeSpy).not.toHaveBeenCalled();
  });

  it('should persist failed canvas_sync jobs with fallback errorCode', async () => {
    executor.setHandler(() => ({
      outcome: ImportExecutionOutcome.FAILED,
      resultRefs: [],
      warnings: [],
      missingFields: [],
    }));
    const owner = {
      id: '00000000-0000-4000-8000-000000000921',
      externalId: 'fixture-student-001',
      displayName: 'Fixture Student',
    };
    const source = {
      id: '00000000-0000-4000-8000-000000000922',
      sourceType: AcademicSourceType.EXTERNAL,
      documentId: 'canvas-course-sync-fail',
      metadata: { origin: ImportJobChannel.CANVAS_SYNC, certified: false },
    };
    const opId = '00000000-0000-4000-8000-000000000923';
    store.owners.set(owner.externalId, owner);
    store.sources.set(source.id, source);
    store.operations.set(opId, {
      id: opId,
      sourceId: source.id,
      ownerId: owner.id,
      periodId: '00000000-0000-4000-8000-000000000501',
      operationType: AcademicImportOperationType.ACADEMIC_DATA_IMPORT,
      status: AcademicImportOperationStatus.QUEUED,
      purpose: ImportJobChannel.CANVAS_SYNC,
      declaredFormat: null,
      idempotencyKey: null,
      requestId: 'req-canvas-fail',
      metadata: {
        channel: ImportJobChannel.CANVAS_SYNC,
        correlationId: 'corr-canvas-fail',
        progress: ImportProgress.QUEUED,
        confirmed: false,
        resultRefs: [],
        sourceVersion: 1,
      },
      errorCode: null,
      errorMessage: null,
      createdAt: new Date(),
      startedAt: null,
      completedAt: null,
    });

    await runner.processOperation({
      operationId: opId,
      channel: ImportJobChannel.CANVAS_SYNC,
      correlationId: 'corr-canvas-fail',
      requestId: 'req-canvas-fail',
      documentId: source.documentId,
      periodId: 'period-2026-1',
      sourceVersion: 1,
    });

    const response = await request(app.getHttpServer())
      .get(`/api/v1/syncacademia/operaciones/${opId}`)
      .set('Authorization', 'Bearer local-student-001')
      .expect(200);

    expect(response.body.data).toMatchObject({
      operationId: opId,
      status: ScheduleOperationResponseStatus.FAILED,
      channel: ImportJobChannel.CANVAS_SYNC,
      confirmed: false,
      resultRefs: [],
      errorCode: IMPORT_EXECUTION_ERROR_CODE,
    });
  });

  it('should reject polling with 403 when actor lacks read scope', async () => {
    const accepted = await request(app.getHttpServer())
      .post('/api/v1/syncacademia/importaciones/horario')
      .set('Authorization', 'Bearer local-student-001')
      .send({
        documentId: 'doc-horario-2026-01',
        periodId: '2026-1',
        purpose: 'academic_schedule_import',
        declaredFormat: 'application/pdf',
      })
      .expect(202);

    vi.spyOn(
      LocalActorContextAdapter.prototype,
      'resolveFromBearerToken',
    ).mockResolvedValueOnce({
      actorId: 'fixture-student-001',
      scopes: ['syncacademia:write'],
      serviceId: 'platform-local-double',
      authMode: 'local_double',
      correlationId: 'corr-write-only',
    });

    await request(app.getHttpServer())
      .get(accepted.body.data.statusUrl)
      .set('Authorization', 'Bearer write-only-token')
      .expect(403);
  });
});
