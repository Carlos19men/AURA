import { describe, expect, it } from 'vitest';
import {
  isValidIsoCalendarDate,
  isWithinInterval,
  toCaracasDueDate,
  validateEvaluationPlanInput,
} from './evaluation-plan.policy.js';
import {
  EvaluationPlanErrorDetail,
  EvaluationPlanLimits,
} from '../evaluation-plan.constants.js';

function makeIsoDate(offsetDays: number): string {
  const base = new Date();
  base.setUTCHours(12, 0, 0, 0);
  base.setUTCDate(base.getUTCDate() + offsetDays);
  return base.toISOString().slice(0, 10);
}

describe('evaluation-plan.policy', () => {
  it('should accept a valid calendar date when formatted as YYYY-MM-DD', () => {
    const date = makeIsoDate(7);
    expect(isValidIsoCalendarDate(date)).toBe(true);
  });

  it('should reject an impossible calendar date when month or day overflows', () => {
    expect(isValidIsoCalendarDate('2026-02-30')).toBe(false);
    expect(isValidIsoCalendarDate('2026-13-01')).toBe(false);
  });

  it('should convert untimed date to end of day in America/Caracas', () => {
    const date = makeIsoDate(10);
    const due = toCaracasDueDate(date, null);
    expect(due.toISOString()).toBe(new Date(`${date}T23:59:59-04:00`).toISOString());
  });

  it('should convert timed date to exact America/Caracas timestamp', () => {
    const date = makeIsoDate(10);
    const due = toCaracasDueDate(date, '14:30');
    expect(due.toISOString()).toBe(new Date(`${date}T14:30:00-04:00`).toISOString());
  });

  it('should check interval boundaries as half-open [from, to)', () => {
    const from = new Date('2027-01-01T00:00:00.000Z');
    const to = new Date('2027-01-08T00:00:00.000Z');
    expect(isWithinInterval(from, from, to)).toBe(true);
    expect(isWithinInterval(to, from, to)).toBe(false);
  });

  it('should validate a well-formed plan payload', () => {
    const result = validateEvaluationPlanInput({
      documentId: 'doc-plan-01',
      courseName: 'Calculus I',
      evaluations: [
        {
          title: 'Midterm 1',
          date: makeIsoDate(14),
          time: '09:00',
          weight: 25,
        },
        {
          title: 'Homework',
          date: makeIsoDate(21),
          time: null,
          weight: null,
        },
      ],
    });
    expect(result).toEqual({ valid: true });
  });

  it('should reject empty evaluations array when below minimum count', () => {
    const result = validateEvaluationPlanInput({
      documentId: 'doc-plan-01',
      courseName: 'Calculus I',
      evaluations: [],
    });
    expect(result).toEqual({
      valid: false,
      detail: EvaluationPlanErrorDetail.INVALID_EVALUATIONS_COUNT,
    });
  });

  it('should reject evaluations array when exceeding maximum count', () => {
    const evaluations = Array.from(
      { length: EvaluationPlanLimits.MAX_EVALUATIONS + 1 },
      (_, idx) => ({
        title: `Eval ${idx + 1}`,
        date: makeIsoDate(idx + 1),
        time: null,
        weight: null,
      }),
    );
    const result = validateEvaluationPlanInput({
      documentId: 'doc-plan-01',
      courseName: 'Calculus I',
      evaluations,
    });
    expect(result).toEqual({
      valid: false,
      detail: EvaluationPlanErrorDetail.INVALID_EVALUATIONS_COUNT,
    });
  });

  it('should reject invalid weight when outside 0..100', () => {
    const result = validateEvaluationPlanInput({
      documentId: 'doc-plan-01',
      courseName: 'Calculus I',
      evaluations: [
        {
          title: 'Final',
          date: makeIsoDate(30),
          time: null,
          weight: 105,
        },
      ],
    });
    expect(result).toEqual({
      valid: false,
      detail: EvaluationPlanErrorDetail.INVALID_EVALUATION_WEIGHT,
    });
  });

  it('should reject unsafe documentId when containing path traversal', () => {
    const result = validateEvaluationPlanInput({
      documentId: '../etc/passwd',
      courseName: 'Calculus I',
      evaluations: [
        {
          title: 'Quiz 1',
          date: makeIsoDate(5),
          time: '10:00',
          weight: 10,
        },
      ],
    });
    expect(result).toEqual({
      valid: false,
      detail: EvaluationPlanErrorDetail.INVALID_DOCUMENT_ID,
    });
  });
});
