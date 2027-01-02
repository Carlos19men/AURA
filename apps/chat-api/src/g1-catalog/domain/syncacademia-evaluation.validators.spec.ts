import {
  validateSyncacademiaGetEvaluationInput,
  validateSyncacademiaGetEvaluationOutput,
} from './syncacademia-evaluation.validators.js';

const VALID_ENVELOPE = {
  data: {
    evaluationId: 'eval-sa12-001',
    subjectId: 'subj-101',
    courseOfferingId: 'off-101-a',
    periodId: '2026-2',
    title: 'Parcial 1',
    dueAt: '2026-11-15T14:00:00.000Z',
    kind: 'exam',
    weightPercent: 25,
    state: 'scheduled',
    version: 1,
    source: {
      sourceId: 'src-eval-01',
      title: 'Plan oficial',
      documentId: 'doc-eval-01',
      version: 1,
      reviewedAt: '2026-10-01T12:00:00.000Z',
      validFrom: '2026-09-01',
      validUntil: '2027-02-28',
      validationScope: 'institutional_document',
    },
  },
  meta: {
    requestId: 'req-sa12-001',
    generatedAt: '2026-12-01T12:00:00.000Z',
    completeness: 'complete',
    warnings: [],
    missingFields: [],
  },
};

describe('syncacademia-evaluation.validators', () => {
  it('accepts a valid safe evaluationId and rejects body, query, and forbidden keys', () => {
    expect(
      validateSyncacademiaGetEvaluationInput({
        pathParams: { evaluationId: 'eval-sa12-001' },
      }),
    ).toEqual({
      ok: true,
      value: { pathParams: { evaluationId: 'eval-sa12-001' }, query: {} },
    });

    expect(
      validateSyncacademiaGetEvaluationInput({
        pathParams: { evaluationId: '../escape' },
      }).ok,
    ).toBe(false);

    expect(
      validateSyncacademiaGetEvaluationInput({
        pathParams: { evaluationId: 'eval-sa12-001' },
        query: { ownerId: 'other-user' },
      }).ok,
    ).toBe(false);

    expect(
      validateSyncacademiaGetEvaluationInput({
        pathParams: { evaluationId: 'eval-sa12-001' },
        body: { extra: true },
      }).ok,
    ).toBe(false);
  });

  it('validates complete and partial evaluation envelopes including null dueAt', () => {
    expect(validateSyncacademiaGetEvaluationOutput(VALID_ENVELOPE).ok).toBe(true);

    expect(
      validateSyncacademiaGetEvaluationOutput({
        data: { ...VALID_ENVELOPE.data, dueAt: null, weightPercent: null },
        meta: {
          ...VALID_ENVELOPE.meta,
          completeness: 'partial',
          missingFields: ['dueAt', 'weightPercent'],
          warnings: ['EVALUATION_DATE_MISSING'],
        },
      }).ok,
    ).toBe(true);

    expect(
      validateSyncacademiaGetEvaluationOutput({
        data: { ...VALID_ENVELOPE.data, version: 0 },
        meta: VALID_ENVELOPE.meta,
      }).ok,
    ).toBe(false);
  });
});
