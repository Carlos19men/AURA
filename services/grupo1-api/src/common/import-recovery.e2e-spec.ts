import { randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import {
  AcademicImportOperationStatus,
  AcademicImportOperationType,
  AcademicPeriodStatus,
  AcademicSourceType,
  ContentBlockType,
  MaterialStatus,
  MaterialVersionStatus,
  MaterialVisibility,
  OperationStatus,
  OperationType,
  PrismaClient,
  SourceType,
} from '@prisma/client';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { AppModule } from '../app.module.js';
import { ImportOperationRunnerService } from '../syncacademia/application/import-operation-runner.service.js';
import { SyncacademiaModule } from '../syncacademia/syncacademia.module.js';
import {
  SYNCNOTES_PDF_DOCUMENT_READER,
  type PdfDocumentReader,
} from '../syncnotes/domain/pdf-extraction.types.js';
import { SyncnotesImportWorker } from '../syncnotes/infrastructure/import-worker.service.js';
import { SyncnotesErrorCode } from '../syncnotes/syncnotes.constants.js';
import { SyncnotesModule } from '../syncnotes/syncnotes.module.js';
import { buildSn19PdfFixture } from '../syncnotes/testing/sn19-fixtures.js';

const TERMINAL_SYNCNOTES_STATUSES: OperationStatus[] = [
  OperationStatus.SUCCEEDED,
  OperationStatus.FAILED,
];

const TERMINAL_SYNCACADEMIA_STATUSES: AcademicImportOperationStatus[] = [
  AcademicImportOperationStatus.SUCCEEDED,
  AcademicImportOperationStatus.NEEDS_INPUT,
  AcademicImportOperationStatus.FAILED,
];

describe('SA-21 interrupted import recovery (e2e against real PostgreSQL)', () => {
  const prisma = new PrismaClient();
  const createdSyncnotesOwnerIds: string[] = [];
  const createdAcademicOwnerIds: string[] = [];
  const createdAcademicPeriodIds: string[] = [];
  const createdAcademicSourceIds: string[] = [];
  let app: INestApplication | null = null;

  beforeAll(async () => {
    await prisma.$connect();
  });

  afterEach(async () => {
    if (app) {
      await app.close();
      app = null;
    }

    if (createdAcademicOwnerIds.length > 0) {
      await prisma.importOperation.deleteMany({
        where: { ownerId: { in: createdAcademicOwnerIds } },
      });
    }
    if (createdAcademicSourceIds.length > 0) {
      await prisma.importOperation.deleteMany({
        where: { sourceId: { in: createdAcademicSourceIds } },
      });
      await prisma.academicSource.deleteMany({
        where: { id: { in: createdAcademicSourceIds } },
      });
    }
    if (createdAcademicOwnerIds.length > 0) {
      await prisma.academicOwner.deleteMany({
        where: { id: { in: createdAcademicOwnerIds } },
      });
    }
    if (createdAcademicPeriodIds.length > 0) {
      await prisma.academicPeriod.deleteMany({
        where: { id: { in: createdAcademicPeriodIds } },
      });
    }
    if (createdSyncnotesOwnerIds.length > 0) {
      await prisma.studyMaterial.deleteMany({
        where: { ownerId: { in: createdSyncnotesOwnerIds } },
      });
      await prisma.owner.deleteMany({
        where: { id: { in: createdSyncnotesOwnerIds } },
      });
    }

    createdSyncnotesOwnerIds.length = 0;
    createdAcademicOwnerIds.length = 0;
    createdAcademicPeriodIds.length = 0;
    createdAcademicSourceIds.length = 0;
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  async function seedSyncnotesImport(params: {
    status: OperationStatus;
    documentId: string;
    operationType?: OperationType;
    errorCode?: string | null;
    errorMessage?: string | null;
    startedAt?: Date | null;
    completedAt?: Date | null;
  }) {
    const owner = await prisma.owner.create({
      data: {
        externalId: `sa21-sn-owner-${randomUUID()}`,
        displayName: 'SA-21 SyncNotes Student',
      },
    });
    createdSyncnotesOwnerIds.push(owner.id);

    const material = await prisma.studyMaterial.create({
      data: {
        ownerId: owner.id,
        subjectId: 'subject-sa21-calculo',
        periodId: 'period-2026-1',
        title: `SA-21 Material ${params.documentId}`,
        visibility: MaterialVisibility.PRIVATE,
        status: MaterialStatus.ACTIVE,
      },
    });

    await prisma.source.create({
      data: {
        materialId: material.id,
        sourceType: SourceType.UPLOAD,
        reference: params.documentId,
        label: 'pdf',
        metadata: {
          format: 'pdf',
          fileName: `${params.documentId}.pdf`,
          fileSize: 4096,
          purpose: 'study',
          mediaType: 'application/pdf',
          extension: '.pdf',
        },
      },
    });

    const operation = await prisma.processingOperation.create({
      data: {
        materialId: material.id,
        operationType: params.operationType ?? OperationType.INGEST,
        status: params.status,
        errorCode: params.errorCode ?? null,
        errorMessage: params.errorMessage ?? null,
        startedAt: params.startedAt ?? null,
        completedAt: params.completedAt ?? null,
      },
    });

    return { owner, material, operation };
  }

  async function seedAcademicFixture() {
    const owner = await prisma.academicOwner.create({
      data: {
        externalId: `sa21-ac-owner-${randomUUID()}`,
        displayName: 'SA-21 SyncAcademia Student',
      },
    });
    createdAcademicOwnerIds.push(owner.id);

    const period = await prisma.academicPeriod.create({
      data: {
        externalId: `sa21-period-${randomUUID()}`,
        name: 'SA-21 2026-1',
        startsAt: new Date('2026-01-15T00:00:00.000Z'),
        endsAt: new Date('2026-05-30T00:00:00.000Z'),
        status: AcademicPeriodStatus.ACTIVE,
      },
    });
    createdAcademicPeriodIds.push(period.id);

    return { owner, period };
  }

  async function seedAcademicOperation(params: {
    ownerId: string;
    periodId: string;
    status: AcademicImportOperationStatus;
    documentId?: string;
    errorCode?: string | null;
    errorMessage?: string | null;
    startedAt?: Date | null;
    completedAt?: Date | null;
    metadata?: Record<string, unknown>;
  }) {
    const source = await prisma.academicSource.create({
      data: {
        sourceType: AcademicSourceType.PDF,
        documentId: params.documentId ?? 'doc-horario-2026-01',
        uploadedBy: `sa21-uploader-${randomUUID()}`,
        checksum: `sha256-${randomUUID()}`,
        metadata: { origin: 'sa21-test' },
      },
    });
    createdAcademicSourceIds.push(source.id);

    const operation = await prisma.importOperation.create({
      data: {
        sourceId: source.id,
        ownerId: params.ownerId,
        periodId: params.periodId,
        operationType: AcademicImportOperationType.SCHEDULE_IMPORT,
        status: params.status,
        purpose: 'academic_schedule_import',
        declaredFormat: 'application/pdf',
        requestId: `req-sa21-${randomUUID()}`,
        metadata: {
          channel: 'pdf_schedule',
          sourceVersion: 1,
          confirmed:
            params.status === AcademicImportOperationStatus.SUCCEEDED,
          warnings: [],
          resultRefs: [],
          ...params.metadata,
        },
        errorCode: params.errorCode ?? null,
        errorMessage: params.errorMessage ?? null,
        startedAt: params.startedAt ?? null,
        completedAt: params.completedAt ?? null,
      },
    });

    return { source, operation };
  }

  function createPdfReader(documentIds: string[]): PdfDocumentReader {
    const fixtures = new Map<string, Buffer>();
    for (const documentId of documentIds) {
      fixtures.set(
        documentId,
        buildSn19PdfFixture('sa21-owner', { documentId }).buffer,
      );
    }

    return {
      async readPdf({ documentId }) {
        const content = fixtures.get(documentId);
        if (!content) {
          throw new Error(`Missing test PDF fixture for ${documentId}`);
        }
        return { content };
      },
    };
  }

  async function runSyncnotesUntilIdle(documentId: string): Promise<void> {
    const moduleRef = await Test.createTestingModule({
      imports: [SyncnotesModule],
    })
      .overrideProvider(SYNCNOTES_PDF_DOCUMENT_READER)
      .useValue(createPdfReader([documentId]))
      .compile();

    app = moduleRef.createNestApplication();
    await app.init();
    await moduleRef.get(SyncnotesImportWorker).waitForIdle();
    await app.close();
    app = null;
  }

  /** Runs a real import so interruption points can be rebuilt from its rows. */
  async function completeSyncnotesImport() {
    const documentId = `sa21-sn-cut-${randomUUID()}`;
    const { material, operation: ingest } = await seedSyncnotesImport({
      status: OperationStatus.QUEUED,
      documentId,
    });
    await runSyncnotesUntilIdle(documentId);

    const extract = await prisma.processingOperation.findFirstOrThrow({
      where: { materialId: material.id, operationType: OperationType.EXTRACT },
    });
    const normalize = await prisma.processingOperation.findFirstOrThrow({
      where: { materialId: material.id, operationType: OperationType.NORMALIZE },
    });
    return { documentId, materialId: material.id, ingest, extract, normalize };
  }

  async function rewindToProcessing(operationIds: string[]): Promise<void> {
    await prisma.processingOperation.updateMany({
      where: { id: { in: operationIds } },
      data: { status: OperationStatus.PROCESSING, completedAt: null },
    });
  }

  it('should resume the import when the restart interrupted normalization', async () => {
    const { documentId, materialId, ingest, extract, normalize } =
      await completeSyncnotesImport();
    await rewindToProcessing([ingest.id, normalize.id]);
    await prisma.contentBlock.deleteMany({
      where: { versionId: normalize.versionId! },
    });
    await prisma.materialVersion.update({
      where: { id: normalize.versionId! },
      data: { status: MaterialVersionStatus.PROCESSING },
    });

    await runSyncnotesUntilIdle(documentId);

    const operations = await prisma.processingOperation.findMany({
      where: { materialId },
    });
    const readyVersions = await prisma.materialVersion.findMany({
      where: { materialId, status: MaterialVersionStatus.READY },
      include: { _count: { select: { blocks: true } } },
    });
    const findById = (id: string) => operations.find((op) => op.id === id);
    expect(findById(ingest.id)?.status).toBe(OperationStatus.SUCCEEDED);
    expect(findById(extract.id)?.status).toBe(OperationStatus.SUCCEEDED);
    expect(findById(normalize.id)).toMatchObject({
      status: OperationStatus.FAILED,
      errorCode: SyncnotesErrorCode.IMPORT_INTERRUPTED_BY_RESTART,
      idempotencyKey: null,
    });
    expect(
      operations.filter((op) => op.operationType === OperationType.EXTRACT),
    ).toHaveLength(1);
    expect(readyVersions).toHaveLength(2);
    expect(readyVersions.every((version) => version._count.blocks > 0)).toBe(
      true,
    );
  });

  it('should not extract again when fragments were saved before the restart', async () => {
    const { documentId, materialId, ingest, extract, normalize } =
      await completeSyncnotesImport();
    await prisma.materialVersion.delete({
      where: { id: normalize.versionId! },
    });
    await prisma.processingOperation.delete({ where: { id: normalize.id } });
    await rewindToProcessing([ingest.id, extract.id]);

    await runSyncnotesUntilIdle(documentId);

    const extractOperations = await prisma.processingOperation.findMany({
      where: { materialId, operationType: OperationType.EXTRACT },
    });
    const resumed = await prisma.processingOperation.findUnique({
      where: { id: ingest.id },
    });
    expect(resumed?.status).toBe(OperationStatus.SUCCEEDED);
    expect(extractOperations).toHaveLength(1);
    expect(extractOperations[0]).toMatchObject({
      id: extract.id,
      status: OperationStatus.SUCCEEDED,
    });
    expect(await prisma.materialVersion.count({ where: { materialId } })).toBe(
      2,
    );
  });

  it('Criterio 1: SyncNotes QUEUED and PROCESSING operations reach a terminal state after module startup', async () => {
    const queuedDocId = `sa21-sn-queued-${randomUUID()}`;
    const processingDocId = `sa21-sn-proc-${randomUUID()}`;

    const queued = await seedSyncnotesImport({
      status: OperationStatus.QUEUED,
      documentId: queuedDocId,
    });
    const processing = await seedSyncnotesImport({
      status: OperationStatus.PROCESSING,
      documentId: processingDocId,
      startedAt: new Date('2026-12-30T09:00:00.000Z'),
    });

    const moduleRef = await Test.createTestingModule({
      imports: [SyncnotesModule],
    })
      .overrideProvider(SYNCNOTES_PDF_DOCUMENT_READER)
      .useValue(createPdfReader([queuedDocId, processingDocId]))
      .compile();

    app = moduleRef.createNestApplication();
    await app.init();

    const worker = moduleRef.get(SyncnotesImportWorker);
    await worker.waitForIdle();

    const afterQueued = await prisma.processingOperation.findUnique({
      where: { id: queued.operation.id },
    });
    const afterProcessing = await prisma.processingOperation.findUnique({
      where: { id: processing.operation.id },
    });

    expect(TERMINAL_SYNCNOTES_STATUSES).toContain(afterQueued?.status);
    expect(afterQueued?.status).toBe(OperationStatus.SUCCEEDED);
    expect(afterQueued?.completedAt).not.toBeNull();

    expect(TERMINAL_SYNCNOTES_STATUSES).toContain(afterProcessing?.status);
    expect(afterProcessing?.status).toBe(OperationStatus.SUCCEEDED);
    expect(afterProcessing?.completedAt).not.toBeNull();
  });

  it('Criterio 2: SyncAcademia QUEUED and PROCESSING schedule imports reach a terminal state after module startup', async () => {
    const { owner, period } = await seedAcademicFixture();
    const queued = await seedAcademicOperation({
      ownerId: owner.id,
      periodId: period.id,
      status: AcademicImportOperationStatus.QUEUED,
    });
    const processing = await seedAcademicOperation({
      ownerId: owner.id,
      periodId: period.id,
      status: AcademicImportOperationStatus.PROCESSING,
      startedAt: new Date('2026-12-30T09:05:00.000Z'),
    });

    const moduleRef = await Test.createTestingModule({
      imports: [SyncacademiaModule],
    }).compile();

    app = moduleRef.createNestApplication();
    await app.init();

    const runner = moduleRef.get(ImportOperationRunnerService);
    await runner.flushPendingJobs();

    const afterQueued = await prisma.importOperation.findUnique({
      where: { id: queued.operation.id },
    });
    const afterProcessing = await prisma.importOperation.findUnique({
      where: { id: processing.operation.id },
    });

    expect(TERMINAL_SYNCACADEMIA_STATUSES).toContain(afterQueued?.status);
    expect(afterQueued?.status).toBe(AcademicImportOperationStatus.NEEDS_INPUT);
    expect(afterQueued?.completedAt).not.toBeNull();
    expect((afterQueued?.metadata as Record<string, unknown>)?.draft).toBeDefined();

    expect(TERMINAL_SYNCACADEMIA_STATUSES).toContain(afterProcessing?.status);
    expect(afterProcessing?.status).toBe(
      AcademicImportOperationStatus.NEEDS_INPUT,
    );
    expect(afterProcessing?.completedAt).not.toBeNull();
    expect(
      (afterProcessing?.metadata as Record<string, unknown>)?.draft,
    ).toBeDefined();
  });

  it('Criterio 3: Resumed SyncNotes and SyncAcademia documents produce a single material/version chain and a single draft without duplicates', async () => {
    // Part A: SyncNotes with an existing READY extracted version -> must not duplicate extraction
    const extractedDocId = `sa21-sn-extracted-${randomUUID()}`;
    const withExtracted = await seedSyncnotesImport({
      status: OperationStatus.PROCESSING,
      documentId: extractedDocId,
      startedAt: new Date('2026-12-30T09:10:00.000Z'),
    });
    const extractedVersion = await prisma.materialVersion.create({
      data: {
        materialId: withExtracted.material.id,
        versionNumber: 1,
        status: MaterialVersionStatus.READY,
        checksum: 'sa21-extract-checksum',
      },
    });
    await prisma.contentBlock.create({
      data: {
        versionId: extractedVersion.id,
        ordinal: 1,
        blockType: ContentBlockType.TEXT,
        text: 'Contenido extraido previamente para SA-21 sin duplicar fragmentos.',
        sourceLocator: {
          format: 'pdf',
          page: 1,
          materialId: withExtracted.material.id,
          versionNumber: 1,
        },
      },
    });
    await prisma.processingOperation.create({
      data: {
        materialId: withExtracted.material.id,
        versionId: extractedVersion.id,
        operationType: OperationType.EXTRACT,
        status: OperationStatus.SUCCEEDED,
        completedAt: new Date('2026-12-30T09:11:00.000Z'),
      },
    });

    // Part B: SyncNotes with an existing READY normalized version -> must create 0 new versions
    const normalizedDocId = `sa21-sn-normalized-${randomUUID()}`;
    const withNormalized = await seedSyncnotesImport({
      status: OperationStatus.PROCESSING,
      documentId: normalizedDocId,
      startedAt: new Date('2026-12-30T09:12:00.000Z'),
    });
    const existingNormVersion = await prisma.materialVersion.create({
      data: {
        materialId: withNormalized.material.id,
        versionNumber: 1,
        status: MaterialVersionStatus.READY,
        checksum: 'sa21-norm-checksum',
      },
    });
    await prisma.processingOperation.create({
      data: {
        materialId: withNormalized.material.id,
        versionId: existingNormVersion.id,
        operationType: OperationType.NORMALIZE,
        status: OperationStatus.SUCCEEDED,
        completedAt: new Date('2026-12-30T09:13:00.000Z'),
      },
    });

    // Part C: SyncAcademia schedule import interrupted in PROCESSING -> 1 operation, 1 draft
    const { owner, period } = await seedAcademicFixture();
    const acProcessing = await seedAcademicOperation({
      ownerId: owner.id,
      periodId: period.id,
      status: AcademicImportOperationStatus.PROCESSING,
      startedAt: new Date('2026-12-30T09:14:00.000Z'),
    });

    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(SYNCNOTES_PDF_DOCUMENT_READER)
      .useValue(createPdfReader([extractedDocId, normalizedDocId]))
      .compile();

    app = moduleRef.createNestApplication();
    await app.init();

    await moduleRef.get(SyncnotesImportWorker).waitForIdle();
    await moduleRef.get(ImportOperationRunnerService).flushPendingJobs();

    // Verify SyncNotes Part A (1 material, 1 EXTRACT op, 1 NORMALIZE op, 2 versions total)
    expect(
      await prisma.studyMaterial.count({
        where: { ownerId: withExtracted.owner.id },
      }),
    ).toBe(1);
    expect(
      await prisma.processingOperation.count({
        where: {
          materialId: withExtracted.material.id,
          operationType: OperationType.EXTRACT,
        },
      }),
    ).toBe(1);
    expect(
      await prisma.processingOperation.count({
        where: {
          materialId: withExtracted.material.id,
          operationType: OperationType.NORMALIZE,
        },
      }),
    ).toBe(1);
    expect(
      await prisma.materialVersion.count({
        where: { materialId: withExtracted.material.id },
      }),
    ).toBe(2);

    // Verify SyncNotes Part B (0 additional versions created)
    expect(
      await prisma.materialVersion.count({
        where: { materialId: withNormalized.material.id },
      }),
    ).toBe(1);

    // Verify SyncAcademia Part C (1 operation, 1 draft)
    const acOps = await prisma.importOperation.findMany({
      where: { ownerId: owner.id },
    });
    expect(acOps).toHaveLength(1);
    expect(acOps[0]?.id).toBe(acProcessing.operation.id);
    expect(acOps[0]?.status).toBe(AcademicImportOperationStatus.NEEDS_INPUT);
    expect(
      (acOps[0]?.metadata as Record<string, unknown>)?.draft,
    ).toBeDefined();
  });

  it('Criterio 4: Already terminated operations in both modules remain unchanged after startup', async () => {
    const fixedCompletedAt = new Date('2026-12-20T12:00:00.000Z');
    const fixedStartedAt = new Date('2026-12-20T11:55:00.000Z');

    const snSucceeded = await seedSyncnotesImport({
      status: OperationStatus.SUCCEEDED,
      documentId: `sa21-sn-done-ok-${randomUUID()}`,
      startedAt: fixedStartedAt,
      completedAt: fixedCompletedAt,
    });
    const snFailed = await seedSyncnotesImport({
      status: OperationStatus.FAILED,
      documentId: `sa21-sn-done-fail-${randomUUID()}`,
      errorCode: 'PREVIOUS_ERROR',
      errorMessage: 'Keep me untouched',
      startedAt: fixedStartedAt,
      completedAt: fixedCompletedAt,
    });

    const { owner, period } = await seedAcademicFixture();
    const acSucceeded = await seedAcademicOperation({
      ownerId: owner.id,
      periodId: period.id,
      status: AcademicImportOperationStatus.SUCCEEDED,
      startedAt: fixedStartedAt,
      completedAt: fixedCompletedAt,
      metadata: { sentinel: 'keep-succeeded' },
    });
    const acNeedsInput = await seedAcademicOperation({
      ownerId: owner.id,
      periodId: period.id,
      status: AcademicImportOperationStatus.NEEDS_INPUT,
      startedAt: fixedStartedAt,
      completedAt: fixedCompletedAt,
      metadata: { sentinel: 'keep-needs-input' },
    });
    const acFailed = await seedAcademicOperation({
      ownerId: owner.id,
      periodId: period.id,
      status: AcademicImportOperationStatus.FAILED,
      errorCode: 'PREVIOUS_AC_ERROR',
      errorMessage: 'Do not overwrite',
      startedAt: fixedStartedAt,
      completedAt: fixedCompletedAt,
      metadata: { sentinel: 'keep-failed' },
    });

    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleRef.createNestApplication();
    await app.init();

    await moduleRef.get(SyncnotesImportWorker).waitForIdle();
    await moduleRef.get(ImportOperationRunnerService).flushPendingJobs();

    expect(
      await prisma.processingOperation.findUnique({
        where: { id: snSucceeded.operation.id },
      }),
    ).toMatchObject({
      status: OperationStatus.SUCCEEDED,
      startedAt: fixedStartedAt,
      completedAt: fixedCompletedAt,
      errorCode: null,
      errorMessage: null,
    });
    expect(
      await prisma.processingOperation.findUnique({
        where: { id: snFailed.operation.id },
      }),
    ).toMatchObject({
      status: OperationStatus.FAILED,
      startedAt: fixedStartedAt,
      completedAt: fixedCompletedAt,
      errorCode: 'PREVIOUS_ERROR',
      errorMessage: 'Keep me untouched',
    });

    expect(
      await prisma.importOperation.findUnique({
        where: { id: acSucceeded.operation.id },
      }),
    ).toMatchObject({
      status: AcademicImportOperationStatus.SUCCEEDED,
      startedAt: fixedStartedAt,
      completedAt: fixedCompletedAt,
      metadata: expect.objectContaining({ sentinel: 'keep-succeeded' }),
    });
    expect(
      await prisma.importOperation.findUnique({
        where: { id: acNeedsInput.operation.id },
      }),
    ).toMatchObject({
      status: AcademicImportOperationStatus.NEEDS_INPUT,
      startedAt: fixedStartedAt,
      completedAt: fixedCompletedAt,
      metadata: expect.objectContaining({ sentinel: 'keep-needs-input' }),
    });
    expect(
      await prisma.importOperation.findUnique({
        where: { id: acFailed.operation.id },
      }),
    ).toMatchObject({
      status: AcademicImportOperationStatus.FAILED,
      startedAt: fixedStartedAt,
      completedAt: fixedCompletedAt,
      errorCode: 'PREVIOUS_AC_ERROR',
      errorMessage: 'Do not overwrite',
      metadata: expect.objectContaining({ sentinel: 'keep-failed' }),
    });
  });
});
