import { ACADEMIC_TIMEZONE } from '../syncacademia.constants.js';
import type {
  DigitalPdfExtractionDraft,
  ExtractedClassDraft,
} from './digital-pdf-extraction.types.js';
import { buildImportDraft } from './import-draft.builder.js';
import {
  DraftBlockingReason,
  DraftConflictType,
  ExtractedFieldStatus,
  ImportDraftLifecycle,
  PdfDocumentKind,
} from './syncacademia.enums.js';

function makeClass(overrides: Partial<ExtractedClassDraft> = {}): ExtractedClassDraft {
  return {
    subject: {
      value: 'Calculo I',
      status: ExtractedFieldStatus.EXTRACTED,
      confidence: 0.95,
      locator: { page: 1, line: 2, offset: 10, length: 18 },
    },
    course: {
      value: 'MAT-101',
      status: ExtractedFieldStatus.EXTRACTED,
      confidence: 0.95,
      locator: { page: 1, line: 2, offset: 30, length: 14 },
    },
    section: {
      value: null,
      status: ExtractedFieldStatus.MISSING,
      confidence: 0,
      locator: null,
    },
    dayOfWeekIso: {
      value: 1,
      status: ExtractedFieldStatus.EXTRACTED,
      confidence: 0.95,
      locator: { page: 1, line: 2, offset: 45, length: 10 },
    },
    startTime: {
      value: '08:00',
      status: ExtractedFieldStatus.EXTRACTED,
      confidence: 0.95,
      locator: { page: 1, line: 2, offset: 56, length: 18 },
    },
    endTime: {
      value: '10:00',
      status: ExtractedFieldStatus.EXTRACTED,
      confidence: 0.95,
      locator: { page: 1, line: 2, offset: 56, length: 18 },
    },
    period: {
      value: '2026-1',
      status: ExtractedFieldStatus.EXTRACTED,
      confidence: 0.95,
      locator: { page: 1, line: 1, offset: 0, length: 15 },
    },
    classroom: {
      value: null,
      status: ExtractedFieldStatus.MISSING,
      confidence: 0,
      locator: null,
    },
    instructor: {
      value: null,
      status: ExtractedFieldStatus.MISSING,
      confidence: 0,
      locator: null,
    },
    timezone: ACADEMIC_TIMEZONE,
    crossesMidnight: false,
    ...overrides,
  };
}

function makeExtraction(
  classes: ExtractedClassDraft[],
): DigitalPdfExtractionDraft {
  return {
    source: {
      documentId: 'doc-sa08-01',
      version: 1,
      certified: false,
      pdfKind: PdfDocumentKind.DIGITAL,
    },
    timezone: ACADEMIC_TIMEZONE,
    requiresOcr: false,
    confirmed: false,
    classes,
    issues: [],
    warnings: [],
  };
}

describe('import-draft.builder', () => {
  it('should block confirmation when subjectId cannot be resolved', () => {
    const draft = buildImportDraft(makeExtraction([makeClass()]));

    expect(draft.lifecycle).toBe(ImportDraftLifecycle.NEEDS_INPUT);
    expect(draft.confirmed).toBe(false);
    expect(draft.canConfirm).toBe(false);
    expect(draft.requiresReview).toBe(true);
    expect(draft.items[0]?.subjectId).toBeNull();
    expect(draft.items[0]?.blockingReasons).toContain(
      DraftBlockingReason.MISSING_SUBJECT_ID,
    );
    expect(draft.missingFields).toContain('subjectId');
  });

  it('should allow null courseOfferingId when subjectId is resolved', () => {
    const draft = buildImportDraft(makeExtraction([makeClass()]), {
      subjectIdByKey: { 'mat-101': 'subj-uuid-001' },
    });

    expect(draft.lifecycle).toBe(ImportDraftLifecycle.DRAFT_READY);
    expect(draft.confirmed).toBe(false);
    expect(draft.canConfirm).toBe(true);
    expect(draft.requiresReview).toBe(false);
    expect(draft.items[0]?.subjectId).toBe('subj-uuid-001');
    expect(draft.items[0]?.courseOfferingId).toBeNull();
  });

  it('should detect time overlap and duplicate class conflicts without resolving them', () => {
    const overlapClass = makeClass({
      subject: {
        value: 'Fisica I',
        status: ExtractedFieldStatus.EXTRACTED,
        confidence: 0.95,
        locator: null,
      },
      course: {
        value: 'FIS-101',
        status: ExtractedFieldStatus.EXTRACTED,
        confidence: 0.95,
        locator: null,
      },
      startTime: {
        value: '09:00',
        status: ExtractedFieldStatus.EXTRACTED,
        confidence: 0.95,
        locator: null,
      },
      endTime: {
        value: '11:00',
        status: ExtractedFieldStatus.EXTRACTED,
        confidence: 0.95,
        locator: null,
      },
    });
    const duplicateClass = makeClass();

    const draft = buildImportDraft(
      makeExtraction([makeClass(), overlapClass, duplicateClass]),
      {
        subjectIdByKey: {
          'mat-101': 'subj-uuid-001',
          'fis-101': 'subj-uuid-002',
        },
      },
    );

    expect(draft.canConfirm).toBe(false);
    expect(draft.lifecycle).toBe(ImportDraftLifecycle.NEEDS_INPUT);
    expect(draft.conflicts.map((conflict) => conflict.type)).toEqual([
      DraftConflictType.TIME_OVERLAP,
      DraftConflictType.DUPLICATE_CLASS,
      DraftConflictType.TIME_OVERLAP,
    ]);
  });

  it('should block confirmation when extracted field confidence is below review threshold', () => {
    const uncertain = makeClass({
      period: {
        value: '2026-1',
        status: ExtractedFieldStatus.EXTRACTED,
        confidence: 0.5,
        locator: null,
      },
    });

    const draft = buildImportDraft(makeExtraction([uncertain]), {
      subjectIdByKey: { 'mat-101': 'subj-uuid-001' },
    });

    expect(draft.canConfirm).toBe(false);
    expect(draft.items[0]?.blockingReasons).toContain(
      DraftBlockingReason.AMBIGUOUS_VALUE,
    );
  });
});
