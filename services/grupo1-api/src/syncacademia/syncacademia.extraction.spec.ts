import { readFileSync } from 'node:fs';
import { Logger } from '@nestjs/common';
import { Test, type TestingModule } from '@nestjs/testing';
import { PrismaService } from '../prisma/prisma.service.js';
import { DigitalPdfExtractionService } from './application/digital-pdf-extraction.service.js';
import { ImportDraftService } from './application/import-draft.service.js';
import {
  ExtractedFieldStatus,
  ExtractionIssueCode,
  ImportDraftLifecycle,
  PdfDocumentKind,
  ScheduleOperationResponseStatus,
} from './domain/syncacademia.enums.js';
import {
  ACADEMIC_TIMEZONE,
  ExtractionLogEvent,
  SCANNED_PDF_OCR_WARNING,
  UNVERIFIED_SOURCE_WARNING,
} from './syncacademia.constants.js';
import { SyncacademiaModule } from './syncacademia.module.js';

function buildCorpusDigitalPdf(params: {
  page1Lines: string[];
  page2Lines?: string[];
}): Buffer {
  const p1Stream = params.page1Lines.map((line) => `BT (${line}) Tj ET`).join('\n');
  const p2Lines = params.page2Lines ?? [];
  const p2Stream = p2Lines.map((line) => `BT (${line}) Tj ET`).join('\n');

  const parts = [
    '%PDF-1.4',
    '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj',
    `2 0 obj\n<< /Type /Pages /Count ${p2Lines.length > 0 ? 2 : 1} >>\nendobj`,
    '3 0 obj\n<< /Type /Page /Contents 5 0 R >>\nendobj',
    p2Lines.length > 0
      ? '4 0 obj\n<< /Type /Page /Contents 6 0 R >>\nendobj'
      : '',
    `5 0 obj\n<< /Length ${p1Stream.length} >>\nstream\n${p1Stream}\nendstream\nendobj`,
    p2Lines.length > 0
      ? `6 0 obj\n<< /Length ${p2Stream.length} >>\nstream\n${p2Stream}\nendstream\nendobj`
      : '',
    '%%EOF',
  ].filter(Boolean);

  return Buffer.from(parts.join('\n'), 'latin1');
}

function buildScannedPdf(): Buffer {
  return Buffer.from(
    [
      '%PDF-1.4',
      '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj',
      '2 0 obj\n<< /Type /Pages /Count 1 >>\nendobj',
      '3 0 obj\n<< /Type /Page >>\nendobj',
      '4 0 obj\n<< /Type /XObject /Subtype /Image /Width 100 /Height 100 >>\nendobj',
      '%%EOF',
    ].join('\n'),
    'latin1',
  );
}

describe('DigitalPdfExtractionService Corpus (SA-07)', () => {
  let service: DigitalPdfExtractionService;

  beforeEach(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [SyncacademiaModule],
    })
      .overrideProvider(PrismaService)
      .useValue({})
      .compile();

    service = moduleFixture.get(DigitalPdfExtractionService);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('should match expected draft and issue report for a synthetic corpus', () => {
    const logSpy = vi
      .spyOn(Logger.prototype, 'log')
      .mockImplementation(() => undefined);

    const corpusBuffer = buildCorpusDigitalPdf({
      page1Lines: [
        'PERIODO: 2026-1',
        'Materia: Bases de Datos | Curso: INF-302 | Seccion: 02 | ' +
          'Dia: Miercoles | Hora: 14:00 - 16:00 | Aula: Lab-3 | Docente: Maria Perez',
        'Materia: Sistemas Operativos | Dia: Viernes | Hora: 22:30 - 00:30',
      ],
      page2Lines: [
        '###\u0001\u0002\u0003\u0004corrupted',
        'Texto ambiguo sin etiquetas claras',
      ],
    });

    const draft = service.extractDraft({
      documentId: 'doc-corpus-sa07-01',
      buffer: corpusBuffer,
      sourceVersion: 2,
      requestId: 'req-sa07-corpus',
    });

    expect(draft.source).toEqual({
      documentId: 'doc-corpus-sa07-01',
      version: 2,
      certified: false,
      pdfKind: PdfDocumentKind.DIGITAL,
    });
    expect(draft.timezone).toBe(ACADEMIC_TIMEZONE);
    expect(draft.requiresOcr).toBe(false);
    expect(draft.confirmed).toBe(false);
    expect(draft.warnings).toEqual([UNVERIFIED_SOURCE_WARNING]);

    expect(draft.classes).toHaveLength(2);
    expect(draft.classes[0]).toMatchObject({
      timezone: ACADEMIC_TIMEZONE,
      crossesMidnight: false,
      subject: {
        value: 'Bases de Datos',
        status: ExtractedFieldStatus.EXTRACTED,
      },
      course: { value: 'INF-302', status: ExtractedFieldStatus.EXTRACTED },
      section: { value: '02', status: ExtractedFieldStatus.EXTRACTED },
      dayOfWeekIso: { value: 3, status: ExtractedFieldStatus.EXTRACTED },
      startTime: { value: '14:00', status: ExtractedFieldStatus.EXTRACTED },
      endTime: { value: '16:00', status: ExtractedFieldStatus.EXTRACTED },
      period: { value: '2026-1', status: ExtractedFieldStatus.EXTRACTED },
      classroom: { value: 'Lab-3', status: ExtractedFieldStatus.EXTRACTED },
      instructor: {
        value: 'Maria Perez',
        status: ExtractedFieldStatus.EXTRACTED,
      },
    });
    expect(draft.classes[0]?.subject.locator).toMatchObject({
      page: 1,
      line: 2,
    });

    expect(draft.classes[1]).toMatchObject({
      crossesMidnight: true,
      subject: {
        value: 'Sistemas Operativos',
        status: ExtractedFieldStatus.EXTRACTED,
      },
      section: { value: null, status: ExtractedFieldStatus.MISSING },
      classroom: { value: null, status: ExtractedFieldStatus.MISSING },
      instructor: { value: null, status: ExtractedFieldStatus.MISSING },
      period: { value: '2026-1', status: ExtractedFieldStatus.EXTRACTED },
    });

    expect(draft.issues.map((item) => item.code)).toEqual([
      ExtractionIssueCode.CROSSES_MIDNIGHT,
      ExtractionIssueCode.ILLEGIBLE_TEXT_LINE,
      ExtractionIssueCode.AMBIGUOUS_SCHEDULE_LINE,
    ]);
    expect(draft.issues[1]?.locator).toMatchObject({ page: 2, line: 1 });

    expect(logSpy).toHaveBeenCalledWith(
      JSON.stringify({
        event: ExtractionLogEvent.COMPLETED,
        documentId: 'doc-corpus-sa07-01',
        requestId: 'req-sa07-corpus',
        pdfKind: PdfDocumentKind.DIGITAL,
        classCount: 2,
        issueCount: 3,
      }),
    );
    const logged = logSpy.mock.calls.flat().join(' ');
    expect(logged).not.toContain('Maria Perez');
    expect(logged).not.toContain('Bases de Datos');
  });

  it('should leave period missing and emit an issue when no period exists', () => {
    const buffer = buildCorpusDigitalPdf({
      page1Lines: ['Materia: Redes | Dia: Martes | Hora: 10:00 - 12:00'],
    });

    const draft = service.extractDraft({
      documentId: 'doc-no-period',
      buffer,
    });

    expect(draft.classes).toHaveLength(1);
    expect(draft.classes[0]?.period).toEqual({
      value: null,
      status: ExtractedFieldStatus.MISSING,
      confidence: 0,
      locator: null,
    });
    expect(draft.issues.map((issue) => issue.code)).toContain(
      ExtractionIssueCode.MISSING_PERIOD_CONTEXT,
    );
  });

  it('should skip OCR and return empty draft for scanned PDFs', () => {
    const draft = service.extractDraft({
      documentId: 'doc-scanned-sa07',
      buffer: buildScannedPdf(),
      requestId: 'req-sa07-scanned',
    });

    expect(draft.requiresOcr).toBe(true);
    expect(draft.confirmed).toBe(false);
    expect(draft.classes).toEqual([]);
    expect(draft.source.pdfKind).toBe(PdfDocumentKind.SCANNED);
    expect(draft.issues.map((issue) => issue.code)).toEqual([
      ExtractionIssueCode.OCR_REQUIRED_NOT_EXECUTED,
    ]);
    expect(draft.warnings).toEqual([
      UNVERIFIED_SOURCE_WARNING,
      SCANNED_PDF_OCR_WARNING,
    ]);
  });

  it('should extract the three classes from Juan_Perez_horario_2026_1.pdf into a needs_input draft', () => {
    const fixtureBuffer = readFileSync(
      new URL(
        '../../../../docs/fixtures/juan-perez/Juan_Perez_horario_2026_1.pdf',
        import.meta.url,
      ),
    );
    const extraction = service.extractDraft({
      documentId: 'fixture-juan-perez',
      buffer: fixtureBuffer,
      sourceVersion: 1,
    });
    const draftService = new ImportDraftService();
    const review = draftService.buildReviewDraft(extraction);

    expect(extraction.requiresOcr).toBe(false);
    expect(extraction.confirmed).toBe(false);
    expect(extraction.classes).toHaveLength(3);
    expect(extraction.classes[0]).toMatchObject({
      subject: { value: 'Calculo I', status: ExtractedFieldStatus.EXTRACTED },
      dayOfWeekIso: { value: 1, status: ExtractedFieldStatus.EXTRACTED },
      startTime: { value: '08:00', status: ExtractedFieldStatus.EXTRACTED },
      endTime: { value: '10:00', status: ExtractedFieldStatus.EXTRACTED },
      period: { value: 'period-2026-1', status: ExtractedFieldStatus.EXTRACTED },
      classroom: { value: 'A-101', status: ExtractedFieldStatus.EXTRACTED },
    });
    expect(extraction.classes[1]).toMatchObject({
      subject: { value: 'Calculo I', status: ExtractedFieldStatus.EXTRACTED },
      dayOfWeekIso: { value: 3, status: ExtractedFieldStatus.EXTRACTED },
      startTime: { value: '08:00', status: ExtractedFieldStatus.EXTRACTED },
      endTime: { value: '10:00', status: ExtractedFieldStatus.EXTRACTED },
      period: { value: 'period-2026-1', status: ExtractedFieldStatus.EXTRACTED },
      classroom: { value: 'A-101', status: ExtractedFieldStatus.EXTRACTED },
    });
    expect(extraction.classes[2]).toMatchObject({
      subject: {
        value: 'Computacion en la Nube',
        status: ExtractedFieldStatus.EXTRACTED,
      },
      dayOfWeekIso: { value: 2, status: ExtractedFieldStatus.EXTRACTED },
      startTime: { value: '10:00', status: ExtractedFieldStatus.EXTRACTED },
      endTime: { value: '12:00', status: ExtractedFieldStatus.EXTRACTED },
      period: { value: 'period-2026-1', status: ExtractedFieldStatus.EXTRACTED },
      classroom: { value: 'B-204', status: ExtractedFieldStatus.EXTRACTED },
    });

    expect(review.recommendedOperationStatus).toBe(
      ScheduleOperationResponseStatus.NEEDS_INPUT,
    );
    expect(review.draft.lifecycle).toBe(ImportDraftLifecycle.NEEDS_INPUT);
    expect(review.draft.confirmed).toBe(false);
    expect(review.draft.items).toHaveLength(3);
  });
});
