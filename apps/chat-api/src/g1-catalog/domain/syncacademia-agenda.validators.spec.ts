import { describe, expect, it } from 'vitest';
import {
  validateSyncacademiaAgendaInput,
  validateSyncacademiaAgendaOutput,
} from './syncacademia-agenda.validators.js';

const BASE_SOURCE = {
  sourceId: 'src-001',
  title: 'Horario confirmado 2026-1',
  documentId: 'doc-001',
  version: 1,
  reviewedAt: '2026-12-06T10:00:00-04:00',
  validFrom: '2026-12-01',
  validUntil: '2027-03-01',
  validationScope: 'project_review',
};

const VALID_CLASS = {
  classId: 'class-001',
  subjectId: 'subject-calculo-1',
  courseOfferingId: 'offering-001',
  title: 'Cálculo I',
  startAt: '2026-12-08T10:00:00-04:00',
  endAt: '2026-12-08T12:00:00-04:00',
  room: 'A-204',
  teacher: null,
  modality: 'in_person',
  source: BASE_SOURCE,
};

const VALID_EVALUATION = {
  evaluationId: 'eval-001',
  subjectId: 'subject-calculo-1',
  courseOfferingId: 'offering-001',
  periodId: 'period-2026-1',
  title: 'Taller 1',
  dueAt: '2026-12-11T16:00:00-04:00',
  kind: 'workshop',
  weightPercent: null,
  state: 'scheduled',
  version: 1,
  source: BASE_SOURCE,
};

const VALID_ACADEMIC_DATE = {
  academicDateId: 'date-001',
  title: 'Inicio de clases',
  startAt: '2026-12-07T00:00:00-04:00',
  endAt: '2026-12-07T23:59:59-04:00',
  campus: 'Guayana',
  nonTeaching: false,
  source: BASE_SOURCE,
};

describe('syncacademia-agenda.validators', () => {
  describe('validateSyncacademiaAgendaInput', () => {
    it('should accept valid periodId, from, and to query parameters', () => {
      const result = validateSyncacademiaAgendaInput({
        query: {
          periodId: 'period-2026-1',
          from: '2026-12-07T00:00:00-04:00',
          to: '2026-12-13T23:59:59-04:00',
        },
      });

      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value.query).toEqual({
          periodId: 'period-2026-1',
          from: '2026-12-07T00:00:00-04:00',
          to: '2026-12-13T23:59:59-04:00',
        });
      }
    });

    it('should reject forbidden client identity keys like userId and studentId', () => {
      const result = validateSyncacademiaAgendaInput({
        query: {
          periodId: 'period-2026-1',
          from: '2026-12-07T00:00:00-04:00',
          to: '2026-12-13T23:59:59-04:00',
          userId: 'user-spoofed',
          studentId: 'student-spoofed',
        },
      });

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.errors.some((err) => err.includes('query.userId'))).toBe(true);
        expect(result.errors.some((err) => err.includes('query.studentId'))).toBe(true);
      }
    });

    it('should reject date ranges exceeding 31 days', () => {
      const result = validateSyncacademiaAgendaInput({
        query: {
          periodId: 'period-2026-1',
          from: '2026-12-01T00:00:00-04:00',
          to: '2027-01-05T00:00:00-04:00',
        },
      });

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.errors.some((err) => err.includes('31 days'))).toBe(true);
      }
    });

    it('should reject when from is after to', () => {
      const result = validateSyncacademiaAgendaInput({
        query: {
          periodId: 'period-2026-1',
          from: '2026-12-13T00:00:00-04:00',
          to: '2026-12-07T00:00:00-04:00',
        },
      });

      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.errors.some((err) => err.includes('less than or equal'))).toBe(true);
      }
    });

    it('should reject unsafe periodId values', () => {
      const result = validateSyncacademiaAgendaInput({
        query: {
          periodId: 'https://evil.example/period',
          from: '2026-12-07T00:00:00-04:00',
          to: '2026-12-13T23:59:59-04:00',
        },
      });

      expect(result.ok).toBe(false);
    });
  });

  describe('validateSyncacademiaAgendaOutput', () => {
    it('should accept a complete agenda payload with classes, evaluations, and dates', () => {
      const payload = {
        data: {
          periodId: 'period-2026-1',
          classes: [VALID_CLASS],
          evaluations: [VALID_EVALUATION],
          academicDates: [VALID_ACADEMIC_DATE],
        },
        meta: {
          requestId: 'req-001',
          generatedAt: '2026-12-06T10:00:00-04:00',
          completeness: 'complete',
          warnings: [],
          missingFields: [],
        },
      };

      const result = validateSyncacademiaAgendaOutput(payload);
      expect(result.ok).toBe(true);
      if (result.ok) {
        expect(result.value).toEqual(payload);
      }
    });

    it('should preserve partial completeness and warnings when no schedule is confirmed', () => {
      const payload = {
        data: {
          periodId: 'period-2026-1',
          classes: [],
          evaluations: [],
          academicDates: [],
        },
        meta: {
          requestId: 'req-002',
          generatedAt: '2026-12-06T10:00:00-04:00',
          completeness: 'partial',
          warnings: ['No confirmed academic schedule found for this period.'],
          missingFields: ['classes'],
        },
      };

      const result = validateSyncacademiaAgendaOutput(payload);
      expect(result.ok).toBe(true);
      if (result.ok) {
        expect((result.value.meta as Record<string, unknown>).completeness).toBe('partial');
        expect((result.value.meta as Record<string, unknown>).warnings).toEqual([
          'No confirmed academic schedule found for this period.',
        ]);
      }
    });

    it('should reject invalid modality in class occurrences', () => {
      const payload = {
        data: {
          periodId: 'period-2026-1',
          classes: [{ ...VALID_CLASS, modality: 'teleport' }],
          evaluations: [],
          academicDates: [],
        },
        meta: {
          requestId: 'req-003',
          generatedAt: '2026-12-06T10:00:00-04:00',
          completeness: 'complete',
          warnings: [],
          missingFields: [],
        },
      };

      const result = validateSyncacademiaAgendaOutput(payload);
      expect(result.ok).toBe(false);
    });

    it('should accept valid freeWindows and reject malformed freeWindows', () => {
      const validPayload = {
        data: {
          periodId: 'period-2026-1',
          classes: [],
          evaluations: [],
          academicDates: [],
          freeWindows: [{ date: '2026-12-08', start: '07:00', end: '10:00' }],
        },
        meta: {
          requestId: 'req-004',
          generatedAt: '2026-12-06T10:00:00-04:00',
          completeness: 'complete',
          warnings: [],
          missingFields: [],
        },
      };
      const invalidPayload = {
        ...validPayload,
        data: {
          ...validPayload.data,
          freeWindows: [{ date: 'bad-date', start: '7:00', end: '10:00' }],
        },
      };

      expect(validateSyncacademiaAgendaOutput(validPayload).ok).toBe(true);
      expect(validateSyncacademiaAgendaOutput(invalidPayload).ok).toBe(false);
    });
  });
});
