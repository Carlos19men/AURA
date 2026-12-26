import { type INestApplication, Logger } from '@nestjs/common';
import { Test, type TestingModule } from '@nestjs/testing';
import {
  AcademicImportOperationStatus,
  AcademicImportOperationType,
  AcademicSourceType,
} from '@prisma/client';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { DigitalPdfExtractionService } from './application/digital-pdf-extraction.service.js';
import { ImportDraftService } from './application/import-draft.service.js';
import {
  DraftBlockingReason,
  DraftConflictType,
  ImportDraftLifecycle,
  ImportJobChannel,
  ScheduleOperationResponseStatus,
} from './domain/syncacademia.enums.js';
import {
  DraftFieldName,
  DraftLogEvent,
  IMPORT_NEEDS_INPUT_WARNING,
  ImportProgress,
} from './syncacademia.constants.js';
import { SyncacademiaModule } from './syncacademia.module.js';

function buildPdfFromLines(lines: string[]): Buffer {
  const stream = lines.map((line) => `BT (${line}) Tj ET`).join('\n');
  return Buffer.from(
    [
      '%PDF-1.4',
      '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj',
      '2 0 obj\n<< /Type /Pages /Count 1 >>\nendobj',
      '3 0 obj\n<< /Type /Page /Contents 4 0 R >>\nendobj',
      `4 0 obj\n<< /Length ${stream.length} >>\nstream\n${stream}\nendstream\nendobj`,
      '%%EOF',
    ].join('\n'),
    'latin1',
  );
}

describe('SyncAcademia Ambiguous Draft & Review (SA-08)', () => {
  let app: INestApplication<App>;
  let extractionService: DigitalPdfExtractionService;
  let draftService: ImportDraftService;
  const operations = new Map<string, Record<string, unknown>>();

  beforeEach(async () => {
    operations.clear();
    const prismaMock = {
      importOperation: {
        findUnique: vi.fn(async ({ where }: { where: { id: string } }) => {
          return operations.get(where.id) ?? null;
        }),
      },
    };

    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [SyncacademiaModule],
    })
      .overrideProvider(PrismaService)
      .useValue(prismaMock)
      .compile();

    app = moduleFixture.createNestApplication();
    await app.init();
    extractionService = moduleFixture.get(DigitalPdfExtractionService);
    draftService = moduleFixture.get(ImportDraftService);
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await app.close();
  });

  it('should flag ambiguous PDF as needs_input without publishing confirmed schedule', () => {
    const logSpy = vi
      .spyOn(Logger.prototype, 'log')
      .mockImplementation(() => undefined);

    const ambiguousPdf = buildPdfFromLines([
      'PERIODO: 2026-1',
      'Materia: Quimica General | Curso: QUI-101 | Dia: Lunes | Hora: 08:00 - 10:00',
      'Materia: Lab Quimica | Curso: QUI-102 | Dia: Lunes | ' +
        'Hora: 09:00 - 11:00 | Docente: Luis Gomez',
      '###\u0001\u0002\u0003\u0004corrupted',
    ]);

    const extraction = extractionService.extractDraft({
      documentId: 'doc-ambiguous-sa08',
      buffer: ambiguousPdf,
      sourceVersion: 1,
    });
    const review = draftService.buildReviewDraft(extraction);

    expect(review.canPublishConfirmed).toBe(false);
    expect(review.recommendedOperationStatus).toBe(
      ScheduleOperationResponseStatus.NEEDS_INPUT,
    );
    expect(review.draft.lifecycle).toBe(ImportDraftLifecycle.NEEDS_INPUT);
    expect(review.draft.confirmed).toBe(false);
    expect(review.draft.canConfirm).toBe(false);
    expect(review.draft.requiresReview).toBe(true);
    expect(review.draft.missingFields).toContain(DraftFieldName.SUBJECT_ID);
    expect(review.draft.warnings).toContain(IMPORT_NEEDS_INPUT_WARNING);
    expect(review.draft.conflicts.map((c) => c.type)).toEqual([
      DraftConflictType.TIME_OVERLAP,
    ]);
    expect(review.draft.items[0]?.subjectId).toBeNull();
    expect(review.draft.items[0]?.courseOfferingId).toBeNull();
    expect(review.draft.items[0]?.blockingReasons).toContain(
      DraftBlockingReason.MISSING_SUBJECT_ID,
    );
    expect(review.draft.items[0]?.blockingReasons).toContain(
      DraftBlockingReason.TIME_CONFLICT,
    );

    const draftLogs = logSpy.mock.calls
      .flat()
      .filter((entry) => String(entry).includes(DraftLogEvent.BUILT));
    expect(draftLogs).toHaveLength(1);
    expect(draftLogs.join(' ')).not.toContain('Luis Gomez');
    expect(draftLogs.join(' ')).not.toContain('Quimica General');
  });

  it('should treat courseOfferingId null as non-blocking when subjectId is resolved', () => {
    const cleanPdf = buildPdfFromLines([
      'PERIODO: 2026-1',
      'Materia: Algebra | Curso: MAT-201 | Dia: Martes | Hora: 10:00 - 12:00',
    ]);

    const extraction = extractionService.extractDraft({
      documentId: 'doc-ready-sa08',
      buffer: cleanPdf,
      sourceVersion: 1,
    });
    const review = draftService.buildReviewDraft(extraction, {
      subjectIdByKey: { 'mat-201': 'subj-mat-201' },
    });

    expect(review.draft.lifecycle).toBe(ImportDraftLifecycle.DRAFT_READY);
    expect(review.draft.canConfirm).toBe(true);
    expect(review.draft.requiresReview).toBe(false);
    expect(review.draft.confirmed).toBe(false);
    expect(review.canPublishConfirmed).toBe(false);
    expect(review.recommendedOperationStatus).toBeNull();
    expect(review.draft.items[0]?.subjectId).toBe('subj-mat-201');
    expect(review.draft.items[0]?.courseOfferingId).toBeNull();
  });

  it('should expose draftSummary in GET /operaciones/:operationId for needs_input', async () => {
    const pdf = buildPdfFromLines([
      'PERIODO: 2026-1',
      'Materia: Historia | Dia: Jueves | Hora: 14:00 - 16:00',
    ]);
    const extraction = extractionService.extractDraft({
      documentId: 'doc-sa08-status',
      buffer: pdf,
    });
    const review = draftService.buildReviewDraft(extraction);
    const opId = '00000000-0000-4000-8000-000000000801';

    operations.set(opId, {
      id: opId,
      status: AcademicImportOperationStatus.NEEDS_INPUT,
      operationType: AcademicImportOperationType.SCHEDULE_IMPORT,
      purpose: 'academic_schedule_import',
      declaredFormat: 'application/pdf',
      requestId: 'req-sa08-status',
      owner: { externalId: 'fixture-student-001' },
      period: {
        externalId: 'period-2026-1',
        name: '2026-1',
        startsAt: new Date('2026-01-15T00:00:00.000Z'),
        endsAt: new Date('2026-05-30T00:00:00.000Z'),
      },
      source: {
        sourceType: AcademicSourceType.PDF,
        documentId: 'doc-sa08-status',
        metadata: { certified: false },
      },
      metadata: {
        channel: ImportJobChannel.PDF_SCHEDULE,
        progress: ImportProgress.COMPLETED,
        correlationId: 'corr-sa08-status',
        sourceVersion: 1,
        confirmed: false,
        resultRefs: [],
        warnings: review.draft.warnings,
        missingFields: review.draft.missingFields,
        draftSummary: review.summary,
      },
      errorCode: null,
      errorMessage: null,
      createdAt: new Date(),
      startedAt: new Date(),
      completedAt: new Date(),
    });

    const response = await request(app.getHttpServer())
      .get(`/api/v1/syncacademia/operaciones/${opId}`)
      .set('Authorization', 'Bearer local-student-001')
      .expect(200);

    expect(response.body.data).toMatchObject({
      operationId: opId,
      status: ScheduleOperationResponseStatus.NEEDS_INPUT,
      confirmed: false,
      resultRefs: [],
      draftSummary: {
        draftId: review.summary.draftId,
        lifecycle: ImportDraftLifecycle.NEEDS_INPUT,
        canConfirm: false,
        requiresReview: true,
        itemCount: 1,
        blockingCount: 1,
        conflictCount: 0,
        missingFields: [DraftFieldName.SUBJECT_ID],
      },
    });
  });
});
