import {
  ScheduleConfirmationErrorDetail,
  UNKNOWN_DOCUMENT_ID,
} from '../schedule-confirmation.constants.js';
import { ACADEMIC_TIMEZONE } from '../syncacademia.constants.js';
import type { ImportDraft } from './import-draft.types.js';
import {
  computeScheduleConfirmationRequestHash,
  isImportDraftExpired,
  mapStoredDraftToContractDraft,
  normalizeConfirmedClasses,
  validateConfirmedClasses,
  type ConfirmedClassInput,
  type PeriodDateBounds,
} from './schedule-confirmation.policy.js';
import {
  DraftBlockingReason,
  ExtractedFieldStatus,
  ExtractionIssueSeverity,
  ImportDraftLifecycle,
  PdfDocumentKind,
  ScheduleClassModality,
} from './syncacademia.enums.js';

const PERIOD_BOUNDS: PeriodDateBounds = {
  startsOn: '2026-01-12',
  endsOn: '2026-06-30',
};

function buildValidClass(
  overrides: Partial<ConfirmedClassInput> = {},
): ConfirmedClassInput {
  return {
    subjectId: 'subject-calculo-1',
    courseOfferingId: 'offering-calculo-1-a',
    title: 'Cálculo I',
    dayOfWeek: 2,
    startLocalTime: '10:00',
    endLocalTime: '12:00',
    timeZone: ACADEMIC_TIMEZONE,
    startsOn: '2026-01-12',
    endsOn: '2026-06-30',
    room: 'Aula 201',
    teacher: null,
    modality: ScheduleClassModality.IN_PERSON,
    ...overrides,
  };
}

describe('schedule-confirmation.policy', () => {
  it('should accept valid corrected classes when all invariants hold', () => {
    const classes = [
      buildValidClass(),
      buildValidClass({
        subjectId: 'subject-algebra',
        title: 'Álgebra Lineal',
        dayOfWeek: 4,
        startLocalTime: '08:00',
        endLocalTime: '10:00',
        modality: ScheduleClassModality.ONLINE,
      }),
    ];

    const result = validateConfirmedClasses(classes, PERIOD_BOUNDS);

    expect(result).toEqual({ valid: true });
  });

  it('should reject empty class list and empty mandatory fields when confirming', () => {
    expect(validateConfirmedClasses([], PERIOD_BOUNDS)).toEqual({
      valid: false,
      detail: ScheduleConfirmationErrorDetail.EMPTY_CLASSES,
    });
    expect(
      validateConfirmedClasses([buildValidClass({ subjectId: '   ' })], PERIOD_BOUNDS),
    ).toEqual({
      valid: false,
      detail: ScheduleConfirmationErrorDetail.MISSING_REQUIRED_CLASS_FIELD,
    });
    expect(
      validateConfirmedClasses([buildValidClass({ title: '' })], PERIOD_BOUNDS),
    ).toEqual({
      valid: false,
      detail: ScheduleConfirmationErrorDetail.MISSING_REQUIRED_CLASS_FIELD,
    });
    expect(
      validateConfirmedClasses(
        [buildValidClass({ courseOfferingId: '  ' })],
        PERIOD_BOUNDS,
      ),
    ).toEqual({
      valid: false,
      detail: ScheduleConfirmationErrorDetail.MISSING_REQUIRED_CLASS_FIELD,
    });
  });

  it('should reject invalid day, time ordering, timezone, and period dates when out of bounds', () => {
    expect(
      validateConfirmedClasses([buildValidClass({ dayOfWeek: 0 })], PERIOD_BOUNDS),
    ).toEqual({
      valid: false,
      detail: ScheduleConfirmationErrorDetail.INVALID_DAY_OF_WEEK,
    });
    expect(
      validateConfirmedClasses([buildValidClass({ dayOfWeek: 8 })], PERIOD_BOUNDS),
    ).toEqual({
      valid: false,
      detail: ScheduleConfirmationErrorDetail.INVALID_DAY_OF_WEEK,
    });
    expect(
      validateConfirmedClasses(
        [buildValidClass({ startLocalTime: '12:00', endLocalTime: '10:00' })],
        PERIOD_BOUNDS,
      ),
    ).toEqual({
      valid: false,
      detail: ScheduleConfirmationErrorDetail.INVALID_LOCAL_TIME,
    });
    expect(
      validateConfirmedClasses(
        [buildValidClass({ startLocalTime: '10:00', endLocalTime: '10:00' })],
        PERIOD_BOUNDS,
      ),
    ).toEqual({
      valid: false,
      detail: ScheduleConfirmationErrorDetail.INVALID_LOCAL_TIME,
    });
    expect(
      validateConfirmedClasses(
        [buildValidClass({ timeZone: 'UTC' })],
        PERIOD_BOUNDS,
      ),
    ).toEqual({
      valid: false,
      detail: ScheduleConfirmationErrorDetail.INVALID_TIME_ZONE,
    });
    expect(
      validateConfirmedClasses(
        [buildValidClass({ startsOn: '2026-06-30', endsOn: '2026-01-12' })],
        PERIOD_BOUNDS,
      ),
    ).toEqual({
      valid: false,
      detail: ScheduleConfirmationErrorDetail.INVALID_DATE_RANGE,
    });
    expect(
      validateConfirmedClasses(
        [buildValidClass({ startsOn: '2026-01-01', endsOn: '2026-06-30' })],
        PERIOD_BOUNDS,
      ),
    ).toEqual({
      valid: false,
      detail: ScheduleConfirmationErrorDetail.CLASS_DATE_OUTSIDE_PERIOD,
    });
    expect(
      validateConfirmedClasses(
        [buildValidClass({ startsOn: '2026-02-30' })],
        PERIOD_BOUNDS,
      ),
    ).toEqual({
      valid: false,
      detail: ScheduleConfirmationErrorDetail.INVALID_DATE_FORMAT,
    });
  });

  it('should reject duplicate classes and normalize ordering when valid', () => {
    const duplicate = [buildValidClass(), buildValidClass()];
    expect(validateConfirmedClasses(duplicate, PERIOD_BOUNDS)).toEqual({
      valid: false,
      detail: ScheduleConfirmationErrorDetail.DUPLICATE_CONFIRMED_CLASS,
    });

    const normalized = normalizeConfirmedClasses([
      buildValidClass({
        subjectId: ' subject-b ',
        title: ' Física ',
        dayOfWeek: 4,
        room: '  ',
      }),
      buildValidClass({
        subjectId: ' subject-a ',
        title: ' Cálculo ',
        dayOfWeek: 1,
        teacher: ' Prof. Díaz ',
      }),
    ]);

    expect(normalized[0]?.subjectId).toBe('subject-a');
    expect(normalized[0]?.teacher).toBe('Prof. Díaz');
    expect(normalized[1]?.subjectId).toBe('subject-b');
    expect(normalized[1]?.room).toBeNull();
  });

  it('should detect expired drafts using explicitExpiresAt or the 24-hour window', () => {
    const now = new Date('2026-12-30T12:00:00.000Z');
    const fresh = new Date('2026-12-29T18:00:00.000Z');
    const stale = new Date('2026-12-29T11:59:59.000Z');

    expect(isImportDraftExpired({ referenceDate: fresh, now })).toBe(false);
    expect(isImportDraftExpired({ referenceDate: stale, now })).toBe(true);
    expect(
      isImportDraftExpired({
        explicitExpiresAt: '2026-12-30T11:00:00.000Z',
        referenceDate: fresh,
        now,
      }),
    ).toBe(true);
    expect(
      isImportDraftExpired({
        explicitExpiresAt: '2026-12-30T13:00:00.000Z',
        referenceDate: stale,
        now,
      }),
    ).toBe(false);
  });

  it('should compute identical request hashes regardless of property ordering', () => {
    const first = computeScheduleConfirmationRequestHash('import-1', {
      expectedVersion: 1,
      classes: [buildValidClass()],
    });
    const reordered = computeScheduleConfirmationRequestHash('import-1', {
      classes: [
        {
          modality: ScheduleClassModality.IN_PERSON,
          teacher: null,
          room: 'Aula 201',
          endsOn: '2026-06-30',
          startsOn: '2026-01-12',
          timeZone: ACADEMIC_TIMEZONE,
          endLocalTime: '12:00',
          startLocalTime: '10:00',
          dayOfWeek: 2,
          title: 'Cálculo I',
          courseOfferingId: 'offering-calculo-1-a',
          subjectId: 'subject-calculo-1',
        },
      ],
      expectedVersion: 1,
    });

    expect(first).toBe(reordered);
  });

  it('should map stored draft items and issues into contract ImportDraft shape', () => {
    const storedDraft: ImportDraft = {
      draftId: 'draft-doc-1-v1',
      lifecycle: ImportDraftLifecycle.NEEDS_INPUT,
      source: {
        documentId: 'doc-1',
        version: 1,
        certified: false,
        pdfKind: PdfDocumentKind.DIGITAL,
      },
      timezone: ACADEMIC_TIMEZONE,
      confirmed: false,
      canConfirm: false,
      requiresReview: true,
      items: [
        {
          draftItemId: 'draft-item-1',
          subjectId: null,
          courseOfferingId: null,
          blockingReasons: [DraftBlockingReason.MISSING_SUBJECT_ID],
          canConfirm: false,
          fields: {
            subject: {
              value: 'Historia',
              status: ExtractedFieldStatus.EXTRACTED,
              confidence: 0.9,
              locator: null,
            },
            course: {
              value: null,
              status: ExtractedFieldStatus.MISSING,
              confidence: 0,
              locator: null,
            },
            section: {
              value: null,
              status: ExtractedFieldStatus.MISSING,
              confidence: 0,
              locator: null,
            },
            dayOfWeekIso: {
              value: 4,
              status: ExtractedFieldStatus.EXTRACTED,
              confidence: 0.95,
              locator: null,
            },
            startTime: {
              value: '14:00',
              status: ExtractedFieldStatus.EXTRACTED,
              confidence: 0.95,
              locator: null,
            },
            endTime: {
              value: '16:00',
              status: ExtractedFieldStatus.EXTRACTED,
              confidence: 0.95,
              locator: null,
            },
            period: {
              value: '2026-1',
              status: ExtractedFieldStatus.EXTRACTED,
              confidence: 0.95,
              locator: null,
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
          },
        },
      ],
      issues: [
        {
          code: DraftBlockingReason.MISSING_SUBJECT_ID,
          severity: ExtractionIssueSeverity.ERROR,
          blocking: true,
          field: 'subjectId',
          draftItemId: 'draft-item-1',
          message: 'subjectId could not be resolved explicitly and blocks confirmation.',
          locator: null,
        },
      ],
      conflicts: [],
      missingFields: ['subjectId'],
      warnings: [],
    };

    const mapped = mapStoredDraftToContractDraft({
      importId: 'import-001',
      version: 2,
      periodExternalId: 'period-2026-1',
      documentId: null,
      periodStartsAt: new Date('2026-01-12T00:00:00.000Z'),
      periodEndsAt: new Date('2026-06-30T23:59:59.000Z'),
      draft: storedDraft,
    });

    expect(mapped).toEqual({
      importId: 'import-001',
      version: 2,
      periodId: 'period-2026-1',
      documentId: UNKNOWN_DOCUMENT_ID,
      classes: [
        {
          subjectId: null,
          courseOfferingId: null,
          title: 'Historia',
          dayOfWeek: 4,
          startLocalTime: '14:00',
          endLocalTime: '16:00',
          timeZone: ACADEMIC_TIMEZONE,
          startsOn: '2026-01-12',
          endsOn: '2026-06-30',
          room: null,
          teacher: null,
          modality: ScheduleClassModality.UNKNOWN,
        },
      ],
      issues: [
        {
          path: 'classes[0].subjectId',
          message:
            'subjectId could not be resolved explicitly and blocks confirmation.',
        },
      ],
    });
  });
});
