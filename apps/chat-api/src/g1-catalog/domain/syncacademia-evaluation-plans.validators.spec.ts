import { describe, expect, it } from 'vitest';
import {
  validateConfirmEvaluationPlanInput,
  validateDeleteEvaluationPlanInput,
  validateDeleteEvaluationPlanOutput,
  validateEvaluationPlanOutput,
  validateListEvaluationPlansInput,
  validateListEvaluationPlansOutput,
} from './syncacademia-evaluation-plans.validators.js';

describe('syncacademia evaluation plans validators', () => {
  it('should accept valid confirm input when fields are within contract limits', () => {
    const result = validateConfirmEvaluationPlanInput({
      body: {
        documentId: 'doc-123',
        courseName: 'Cloud Computing',
        evaluations: [
          { title: 'Midterm', date: '2026-05-10', time: '09:00', weight: 40 },
          { title: 'Project', date: '2026-06-20', time: null, weight: 60 },
        ],
      },
    });

    expect(result.ok).toBe(true);
  });

  it('should reject confirm input when evaluations are empty or forbidden keys are present', () => {
    const emptyResult = validateConfirmEvaluationPlanInput({
      body: { documentId: 'doc-123', courseName: 'Cloud Computing', evaluations: [] },
    });
    expect(emptyResult.ok).toBe(false);

    const forbiddenResult = validateConfirmEvaluationPlanInput({
      body: {
        documentId: 'doc-123',
        courseName: 'Cloud Computing',
        ownerId: 'attacker',
        evaluations: [{ title: 'Midterm', date: '2026-05-10', time: null, weight: 100 }],
      },
    });
    expect(forbiddenResult.ok).toBe(false);
  });

  it('should validate list input and delete path params', () => {
    expect(validateListEvaluationPlansInput({}).ok).toBe(true);
    expect(validateListEvaluationPlansInput({ query: { ownerId: 'x' } }).ok).toBe(false);
    expect(validateDeleteEvaluationPlanInput({ pathParams: { planId: 'plan-1' } }).ok).toBe(true);
    expect(validateDeleteEvaluationPlanInput({ pathParams: { planId: '../bad' } }).ok).toBe(false);
  });

  it('should validate plan, list, and delete output envelopes', () => {
    const plan = {
      planId: 'plan-1',
      documentId: 'doc-1',
      courseName: 'Cloud Computing',
      confirmedAt: '2026-05-01T12:00:00.000Z',
      evaluations: [
        { evaluationId: 'ev-1', title: 'Exam', date: '2026-05-10', time: '14:00', weight: 100 },
      ],
    };

    expect(validateEvaluationPlanOutput({ data: plan, meta: {} }).ok).toBe(true);
    expect(validateListEvaluationPlansOutput({ data: { items: [plan] }, meta: {} }).ok).toBe(true);
    expect(
      validateDeleteEvaluationPlanOutput({ data: { planId: 'plan-1', deleted: true }, meta: {} })
        .ok,
    ).toBe(true);
    expect(
      validateDeleteEvaluationPlanOutput({ data: { planId: 'plan-1', deleted: false }, meta: {} })
        .ok,
    ).toBe(false);
  });
});
