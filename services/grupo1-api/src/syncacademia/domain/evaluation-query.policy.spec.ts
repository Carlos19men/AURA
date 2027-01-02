import { ResponseCompleteness } from '../../common/constants/http.constants.js';
import {
  EvaluationMissingField,
  EvaluationWarning,
} from '../evaluation-query.constants.js';
import {
  hasAdminEvaluationAccess,
  mapPersistedEvaluationToEnvelope,
} from './evaluation-query.policy.js';
import type { PersistedAcademicEvaluation } from './evaluation-query.types.js';
import {
  AcademicEvaluationState,
  ResourceValidationScope,
  SyncacademiaScope,
} from './syncacademia.enums.js';

function makeEvaluation(
  overrides: Partial<PersistedAcademicEvaluation> = {},
): PersistedAcademicEvaluation {
  return {
    externalId: 'eval-sa12-001',
    subjectId: 'subj-101',
    courseOfferingId: 'off-101-a',
    periodId: '2026-2',
    title: 'Parcial 1',
    dueAt: new Date('2026-11-15T14:00:00.000Z'),
    kind: 'exam',
    weightPercent: 25,
    state: AcademicEvaluationState.SCHEDULED,
    version: 2,
    sourceExternalId: 'src-eval-01',
    sourceTitle: 'Plan de evaluación oficial',
    sourceDocumentId: 'doc-eval-01',
    sourceVersion: 1,
    validationScope: ResourceValidationScope.INSTITUTIONAL_DOCUMENT,
    reviewedAt: new Date('2026-10-01T12:00:00.000Z'),
    validFrom: new Date('2026-09-01T00:00:00.000Z'),
    validUntil: new Date('2027-02-28T00:00:00.000Z'),
    ...overrides,
  };
}

describe('evaluation-query.policy', () => {
  it('grants unrestricted access only to syncacademia:admin scope', () => {
    expect(hasAdminEvaluationAccess([SyncacademiaScope.ADMIN])).toBe(true);
    expect(
      hasAdminEvaluationAccess([
        SyncacademiaScope.READ,
        SyncacademiaScope.ADMIN,
      ]),
    ).toBe(true);
    expect(hasAdminEvaluationAccess([SyncacademiaScope.READ])).toBe(false);
    expect(hasAdminEvaluationAccess([])).toBe(false);
  });

  it('maps a complete certified evaluation without warnings or missingFields', () => {
    const envelope = mapPersistedEvaluationToEnvelope(
      makeEvaluation(),
      'req-sa12-01',
      new Date('2026-12-01T12:00:00.000Z'),
    );

    expect(envelope.data).toMatchObject({
      evaluationId: 'eval-sa12-001',
      subjectId: 'subj-101',
      courseOfferingId: 'off-101-a',
      periodId: '2026-2',
      version: 2,
      weightPercent: 25,
      dueAt: '2026-11-15T14:00:00.000Z',
      source: {
        sourceId: 'src-eval-01',
        documentId: 'doc-eval-01',
        validationScope: ResourceValidationScope.INSTITUTIONAL_DOCUMENT,
        validFrom: '2026-09-01',
        validUntil: '2027-02-28',
      },
    });
    expect(envelope.meta.completeness).toBe(ResponseCompleteness.COMPLETE);
    expect(envelope.meta.missingFields).toEqual([]);
    expect(envelope.meta.warnings).toEqual([]);
  });

  it('marks partial evaluations with missingFields and uncertified/expired warnings', () => {
    const envelope = mapPersistedEvaluationToEnvelope(
      makeEvaluation({
        weightPercent: null,
        sourceDocumentId: null,
        validUntil: new Date('2026-10-01T00:00:00.000Z'),
        validationScope: ResourceValidationScope.PROJECT_REVIEW,
      }),
      'req-sa12-02',
      new Date('2026-12-01T12:00:00.000Z'),
    );

    expect(envelope.meta.completeness).toBe(ResponseCompleteness.PARTIAL);
    expect(envelope.meta.missingFields).toEqual([
      EvaluationMissingField.WEIGHT_PERCENT,
      EvaluationMissingField.SOURCE_DOCUMENT_ID,
    ]);
    expect(envelope.meta.warnings).toContain(
      EvaluationWarning.UNVERIFIED_MANUAL_SOURCE,
    );
    expect(envelope.meta.warnings).toContain(
      EvaluationWarning.EXPIRED_REFERENCE_REGISTERED,
    );
  });

  it('never presents an evaluation without a valid dueAt as confirmed/complete', () => {
    const envelope = mapPersistedEvaluationToEnvelope(
      makeEvaluation({ dueAt: null }),
      'req-sa12-03',
      new Date('2026-12-01T12:00:00.000Z'),
    );

    expect(envelope.data.dueAt).toBeNull();
    expect(envelope.meta.completeness).toBe(ResponseCompleteness.PARTIAL);
    expect(envelope.meta.missingFields).toContain(EvaluationMissingField.DUE_AT);
    expect(envelope.meta.warnings).toContain(
      EvaluationWarning.EVALUATION_DATE_MISSING,
    );
  });
});
