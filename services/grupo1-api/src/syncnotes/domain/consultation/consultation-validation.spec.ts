import { describe, expect, it } from 'vitest';
import { validateConsultationInput } from './consultation-validation.js';

describe('validateConsultationInput classification filters', () => {
  it('should accept optional classification and date filters when valid', () => {
    const result = validateConsultationInput({
      question: 'What did professor X cover in September?',
      nrc: 'NRC-101',
      teacherName: 'Professor X',
      termCut: 2,
      topic: 'Serverless',
      createdFrom: '2026-09-01T00:00:00.000Z',
      createdTo: '2026-09-30T23:59:59.999Z',
    });

    expect(result.nrc).toBe('NRC-101');
    expect(result.teacherName).toBe('Professor X');
    expect(result.termCut).toBe(2);
    expect(result.topic).toBe('Serverless');
    expect(result.createdFrom).toBe('2026-09-01T00:00:00.000Z');
    expect(result.createdTo).toBe('2026-09-30T23:59:59.999Z');
  });

  it('should reject termCut outside 1 to 4 when provided', () => {
    expect(() =>
      validateConsultationInput({
        question: 'Test question',
        termCut: 5,
      }),
    ).toThrow();
  });

  it('should reject invalid ISO date strings when provided', () => {
    expect(() =>
      validateConsultationInput({
        question: 'Test question',
        createdFrom: 'not-a-date',
      }),
    ).toThrow();
  });
});
