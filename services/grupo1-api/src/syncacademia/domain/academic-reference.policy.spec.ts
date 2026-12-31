import { ResponseCompleteness } from '../../common/constants/http.constants.js';
import {
  AcademicReferenceErrorDetail,
  AcademicReferenceWarning,
  ReferenceMissingField,
} from '../academic-reference.constants.js';
import {
  buildAcademicReferenceWarnings,
  collectReferenceMissingFields,
  isInstitutionallyCertifiedSource,
  validateAcademicDateRecord,
  validateEvaluationRecord,
  type AcademicDateRecordInput,
  type EvaluationRecordInput,
  type ReferenceSourceInput,
} from './academic-reference.policy.js';
import {
  AcademicEvaluationState,
  AuthContextMode,
  ResourceValidationScope,
} from './syncacademia.enums.js';

function makeSource(
  overrides: Partial<ReferenceSourceInput> = {},
): ReferenceSourceInput {
  return {
    sourceId: 'src-sa11-001',
    title: 'Plan de evaluación',
    documentId: 'doc-sa11-001',
    version: 1,
    reviewedAt: '2026-12-30T10:00:00.000Z',
    validFrom: '2026-09-01',
    validUntil: '2027-02-28',
    validationScope: ResourceValidationScope.INSTITUTIONAL_DOCUMENT,
    ...overrides,
  };
}

function makeEvaluation(
  overrides: Partial<EvaluationRecordInput> = {},
): EvaluationRecordInput {
  return {
    evaluationId: 'eval-sa11-001',
    subjectId: 'subj-101',
    courseOfferingId: 'off-101-a',
    periodId: '2026-2',
    title: 'Parcial 1',
    dueAt: '2026-11-15T14:00:00.000Z',
    kind: 'exam',
    weightPercent: 25,
    state: AcademicEvaluationState.SCHEDULED,
    version: 1,
    source: makeSource(),
    ...overrides,
  };
}

function makeAcademicDate(
  overrides: Partial<AcademicDateRecordInput> = {},
): AcademicDateRecordInput {
  return {
    academicDateId: 'date-sa11-001',
    title: 'Asueto académico',
    startAt: '2026-12-24T00:00:00.000Z',
    endAt: '2026-12-25T23:59:59.000Z',
    campus: 'Guayana',
    nonTeaching: true,
    source: makeSource(),
    ...overrides,
  };
}

describe('academic-reference.policy', () => {
  it('accepts a valid evaluation matching referenceId and expectedVersion + 1', () => {
    expect(validateEvaluationRecord('eval-sa11-001', 0, makeEvaluation())).toEqual({
      valid: true,
    });
    expect(
      validateEvaluationRecord(
        'eval-sa11-001',
        1,
        makeEvaluation({ version: 2, weightPercent: null }),
      ),
    ).toEqual({ valid: true });
  });

  it('rejects evaluation id mismatch, version mismatch, and out-of-range weights', () => {
    expect(
      validateEvaluationRecord('other-id', 0, makeEvaluation()),
    ).toEqual({
      valid: false,
      detail: AcademicReferenceErrorDetail.EVALUATION_ID_MISMATCH,
    });

    expect(
      validateEvaluationRecord('eval-sa11-001', 1, makeEvaluation({ version: 1 })),
    ).toEqual({
      valid: false,
      detail: AcademicReferenceErrorDetail.EVALUATION_VERSION_MISMATCH,
    });

    expect(
      validateEvaluationRecord('eval-sa11-001', 0, makeEvaluation({ weightPercent: 101 })),
    ).toEqual({
      valid: false,
      detail: AcademicReferenceErrorDetail.INVALID_WEIGHT_PERCENT,
    });
  });

  it('rejects institutional_document scope without documentId', () => {
    const result = validateEvaluationRecord(
      'eval-sa11-001',
      0,
      makeEvaluation({
        source: makeSource({
          validationScope: ResourceValidationScope.INSTITUTIONAL_DOCUMENT,
          documentId: null,
        }),
      }),
    );

    expect(result).toEqual({
      valid: false,
      detail: AcademicReferenceErrorDetail.INSTITUTIONAL_DOCUMENT_REQUIRED,
    });
  });

  it('validates academic date intervals and id match', () => {
    expect(validateAcademicDateRecord('date-sa11-001', makeAcademicDate())).toEqual({
      valid: true,
    });

    expect(
      validateAcademicDateRecord(
        'date-sa11-001',
        makeAcademicDate({
          startAt: '2026-12-26T00:00:00.000Z',
          endAt: '2026-12-25T00:00:00.000Z',
        }),
      ),
    ).toEqual({
      valid: false,
      detail: AcademicReferenceErrorDetail.INVALID_DATE_RANGE,
    });
  });

  it('reports missing fields and marks completeness as partial', () => {
    const full = collectReferenceMissingFields(makeSource(), { weightPercent: 30 });
    expect(full).toEqual({
      completeness: ResponseCompleteness.COMPLETE,
      missingFields: [],
    });

    const partial = collectReferenceMissingFields(
      makeSource({
        documentId: null,
        validUntil: null,
        validationScope: ResourceValidationScope.PROJECT_REVIEW,
      }),
      { weightPercent: null },
    );
    expect(partial).toEqual({
      completeness: ResponseCompleteness.PARTIAL,
      missingFields: [
        ReferenceMissingField.WEIGHT_PERCENT,
        ReferenceMissingField.SOURCE_DOCUMENT_ID,
        ReferenceMissingField.SOURCE_VALID_UNTIL,
      ],
    });
  });

  it('marks manual sources without backing as uncertified and warns on expiry', () => {
    const manualSource = makeSource({
      documentId: null,
      validationScope: ResourceValidationScope.PROJECT_REVIEW,
      validUntil: '2026-10-01',
    });

    expect(isInstitutionallyCertifiedSource(manualSource)).toBe(false);
    expect(isInstitutionallyCertifiedSource(makeSource())).toBe(true);

    const warnings = buildAcademicReferenceWarnings(
      manualSource,
      AuthContextMode.PLATFORM_AUTH,
      new Date('2026-12-30T12:00:00.000Z'),
    );
    expect(warnings).toContain(AcademicReferenceWarning.UNVERIFIED_MANUAL_SOURCE);
    expect(warnings).toContain(AcademicReferenceWarning.EXPIRED_REFERENCE_REGISTERED);
    expect(warnings).not.toContain(AcademicReferenceWarning.LOCAL_CONFIRMATION_DOUBLE);
  });
});
