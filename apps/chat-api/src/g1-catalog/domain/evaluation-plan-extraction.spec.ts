import { describe, expect, it } from 'vitest';
import {
  EVALUATION_PLAN_MAX_ITEMS,
  EVALUATION_PLAN_MAX_TEXT_LENGTH,
  EvaluationPlanIssue,
  EvaluationPlanItemIssue,
} from '../g1-catalog.constants.js';
import { normalizeExtractedEvaluationPlan } from './evaluation-plan-extraction.js';

describe('normalizeExtractedEvaluationPlan', () => {
  it('should flag missing dates, out-of-range dates, and non-100 weight totals', () => {
    const raw = JSON.stringify({
      courseName: '  Algorithms  ',
      evaluations: [
        { title: 'Quiz 1', date: '2026-03-01', time: '08:30', weight: 20 },
        { title: 'Quiz 2', date: '2026-03-15', time: null, weight: 20 },
        { title: 'Old date', date: '2024-01-01', time: 'bad', weight: 20 },
        { title: 'Undated', date: null, time: null, weight: 10 },
      ],
    });

    const result = normalizeExtractedEvaluationPlan(raw, 'doc-1');

    expect(result.documentId).toBe('doc-1');
    expect(result.courseName).toBe('Algorithms');
    expect(result.issues).toEqual([EvaluationPlanIssue.WEIGHT_TOTAL_NOT_100]);
    expect(result.evaluations[0].issues).toEqual([]);
    expect(result.evaluations[2].time).toBeNull();
    expect(result.evaluations[2].issues).toEqual([EvaluationPlanItemIssue.DATE_OUT_OF_RANGE]);
    expect(result.evaluations[3].date).toBeNull();
    expect(result.evaluations[3].issues).toEqual([EvaluationPlanItemIssue.MISSING_DATE]);
  });

  it('should clamp text length, weight range, and item count to contract limits', () => {
    const longText = 'A'.repeat(EVALUATION_PLAN_MAX_TEXT_LENGTH + 50);
    const items = Array.from({ length: EVALUATION_PLAN_MAX_ITEMS + 5 }, (_, index) => ({
      title: `Eval ${index + 1}`,
      date: '2026-05-01',
      time: null,
      weight: index === 0 ? 150 : index === 1 ? -10 : 0,
    }));

    const result = normalizeExtractedEvaluationPlan(
      JSON.stringify({ courseName: longText, evaluations: items }),
      'doc-2',
    );

    expect(result.courseName.length).toBe(EVALUATION_PLAN_MAX_TEXT_LENGTH);
    expect(result.evaluations.length).toBe(EVALUATION_PLAN_MAX_ITEMS);
    expect(result.evaluations[0].weight).toBe(100);
    expect(result.evaluations[1].weight).toBe(0);
    expect(result.issues).toEqual([]);
  });

  it('should return NO_EVALUATIONS_FOUND when JSON is invalid or empty', () => {
    const invalidResult = normalizeExtractedEvaluationPlan('not-json', 'doc-3');
    expect(invalidResult.evaluations).toEqual([]);
    expect(invalidResult.issues).toEqual([EvaluationPlanIssue.NO_EVALUATIONS_FOUND]);
  });
});
