import {
  AgendaErrorDetail,
  AgendaSourceDefaults,
  CARACAS_UTC_OFFSET,
} from '../agenda.constants.js';
import { ACADEMIC_TIMEZONE } from '../syncacademia.constants.js';
import {
  projectConfirmedClassesToOccurrences,
  validateAgendaInterval,
} from './agenda-projection.policy.js';
import type {
  PersistedActiveAcademicLoad,
  PersistedAgendaClass,
  PersistedAgendaPeriod,
} from './agenda.types.js';
import {
  ResourceValidationScope,
  ScheduleClassModality,
} from './syncacademia.enums.js';

const PERIOD_FIXTURE: PersistedAgendaPeriod = {
  id: '00000000-0000-4000-8000-000000000010',
  externalId: 'period-2026-1',
  startsAt: new Date('2026-01-12T00:00:00.000Z'),
  endsAt: new Date('2026-02-15T23:59:59.000Z'),
};

function buildClassFixture(
  overrides: Partial<PersistedAgendaClass> = {},
): PersistedAgendaClass {
  return {
    id: '00000000-0000-4000-8000-000000000401',
    subjectId: 'subject-calculo-1',
    courseOfferingId: 'offering-calculo-1-a',
    title: 'Cálculo I',
    dayOfWeek: 1,
    startLocalTime: '08:00',
    endLocalTime: '10:00',
    timeZone: ACADEMIC_TIMEZONE,
    startsOn: new Date('2026-01-12T00:00:00.000Z'),
    endsOn: new Date('2026-02-15T00:00:00.000Z'),
    room: 'Aula 201',
    teacher: 'Prof. García',
    modality: ScheduleClassModality.IN_PERSON,
    ...overrides,
  };
}

function buildLoadFixture(
  classes: readonly PersistedAgendaClass[],
  overrides: Partial<PersistedActiveAcademicLoad> = {},
): PersistedActiveAcademicLoad {
  return {
    loadId: '00000000-0000-4000-8000-000000000301',
    version: 2,
    confirmedAt: new Date('2026-01-10T14:00:00.000Z'),
    sourceId: '00000000-0000-4000-8000-000000000101',
    sourceDocumentId: 'doc-horario-2026-01',
    classes,
    ...overrides,
  };
}

describe('agenda-projection.policy', () => {
  describe('validateAgendaInterval', () => {
    it('should accept valid ISO date-time intervals with explicit offsets up to 31 days', () => {
      // Arrange
      const caracasFrom = '2026-01-12T00:00:00-04:00';
      const caracasTo = '2026-02-12T00:00:00-04:00';

      // Act
      const caracasResult = validateAgendaInterval(caracasFrom, caracasTo);
      const utcResult = validateAgendaInterval(
        '2026-01-12T04:00:00Z',
        '2026-01-19T06:00:00+02:00',
      );

      // Assert
      expect(caracasResult.valid).toBe(true);
      expect(utcResult.valid).toBe(true);
      if (caracasResult.valid) {
        expect(caracasResult.interval.toMs - caracasResult.interval.fromMs).toBe(
          31 * 86_400_000,
        );
      }
    });

    it('should reject reversed or zero-length intervals', () => {
      // Arrange / Act
      const reversed = validateAgendaInterval(
        '2026-01-19T00:00:00-04:00',
        '2026-01-12T00:00:00-04:00',
      );
      const equal = validateAgendaInterval(
        '2026-01-12T00:00:00-04:00',
        '2026-01-12T00:00:00-04:00',
      );

      // Assert
      expect(reversed).toEqual({
        valid: false,
        detail: AgendaErrorDetail.INVALID_INTERVAL_ORDER,
      });
      expect(equal).toEqual({
        valid: false,
        detail: AgendaErrorDetail.INVALID_INTERVAL_ORDER,
      });
    });

    it('should reject date-time values missing an explicit timezone offset', () => {
      // Arrange / Act
      const missingFrom = validateAgendaInterval(
        '2026-01-12T00:00:00',
        '2026-01-19T00:00:00-04:00',
      );
      const missingTo = validateAgendaInterval(
        '2026-01-12T00:00:00Z',
        '2026-01-19T00:00:00',
      );

      // Assert
      expect(missingFrom).toEqual({
        valid: false,
        detail: AgendaErrorDetail.MISSING_TIMEZONE_OFFSET,
      });
      expect(missingTo).toEqual({
        valid: false,
        detail: AgendaErrorDetail.MISSING_TIMEZONE_OFFSET,
      });
    });

    it('should reject invalid calendar dates and malformed date-time strings', () => {
      // Arrange / Act
      const impossibleDate = validateAgendaInterval(
        '2026-02-30T00:00:00-04:00',
        '2026-03-05T00:00:00-04:00',
      );
      const malformed = validateAgendaInterval(
        '2026-01-12',
        '2026-01-19T00:00:00-04:00',
      );

      // Assert
      expect(impossibleDate).toEqual({
        valid: false,
        detail: AgendaErrorDetail.INVALID_DATE_TIME,
      });
      expect(malformed).toEqual({
        valid: false,
        detail: AgendaErrorDetail.INVALID_DATE_TIME,
      });
    });

    it('should reject intervals exceeding 31 days without silently clamping them', () => {
      // Arrange / Act
      const result = validateAgendaInterval(
        '2026-01-12T00:00:00-04:00',
        '2026-02-12T00:00:01-04:00',
      );

      // Assert
      expect(result).toEqual({
        valid: false,
        detail: AgendaErrorDetail.INTERVAL_TOO_WIDE,
      });
    });
  });

  describe('projectConfirmedClassesToOccurrences', () => {
    it('should expand three weekly classes ordered by startAt with source traceability', () => {
      // Arrange
      const interval = validateAgendaInterval(
        '2026-01-12T00:00:00-04:00',
        '2026-01-19T00:00:00-04:00',
      );
      expect(interval.valid).toBe(true);
      if (!interval.valid) {
        return;
      }

      const load = buildLoadFixture([
        buildClassFixture({
          id: '00000000-0000-4000-8000-000000000403',
          subjectId: 'subject-alg',
          title: 'Álgebra',
          dayOfWeek: 5,
          startLocalTime: '14:00',
          endLocalTime: '16:00',
        }),
        buildClassFixture({
          id: '00000000-0000-4000-8000-000000000401',
          subjectId: 'subject-calc',
          title: 'Cálculo I',
          dayOfWeek: 1,
          startLocalTime: '08:00',
          endLocalTime: '10:00',
        }),
        buildClassFixture({
          id: '00000000-0000-4000-8000-000000000402',
          subjectId: 'subject-prog',
          title: 'Programación I',
          dayOfWeek: 3,
          startLocalTime: '10:00',
          endLocalTime: '12:00',
        }),
      ]);

      // Act
      const result = projectConfirmedClassesToOccurrences({
        period: PERIOD_FIXTURE,
        load,
        interval: interval.interval,
      });

      // Assert
      expect(result.ok).toBe(true);
      if (!result.ok) {
        return;
      }
      expect(result.occurrences).toHaveLength(3);
      expect(result.occurrences.map((item) => item.startAt)).toEqual([
        `2026-01-12T08:00:00${CARACAS_UTC_OFFSET}`,
        `2026-01-14T10:00:00${CARACAS_UTC_OFFSET}`,
        `2026-01-16T14:00:00${CARACAS_UTC_OFFSET}`,
      ]);
      expect(result.occurrences[0]?.source).toEqual({
        sourceId: load.sourceId,
        title: AgendaSourceDefaults.PERSONAL_SCHEDULE_SOURCE_TITLE,
        documentId: 'doc-horario-2026-01',
        version: 2,
        reviewedAt: load.confirmedAt.toISOString(),
        validFrom: '2026-01-12',
        validUntil: '2026-02-15',
        validationScope: ResourceValidationScope.PROJECT_REVIEW,
      });
    });

    it('should keep late-evening Caracas classes on their local day and enforce half-open bounds', () => {
      // Arrange
      const load = buildLoadFixture([
        buildClassFixture({
          id: '00000000-0000-4000-8000-000000000410',
          dayOfWeek: 1,
          startLocalTime: '21:00',
          endLocalTime: '23:00',
        }),
        buildClassFixture({
          id: '00000000-0000-4000-8000-000000000411',
          dayOfWeek: 2,
          startLocalTime: '00:00',
          endLocalTime: '02:00',
        }),
      ]);
      const mondayCaracas = validateAgendaInterval(
        '2026-01-12T00:00:00-04:00',
        '2026-01-13T00:00:00-04:00',
      );
      const tuesdayUtcEquivalent = validateAgendaInterval(
        '2026-01-13T04:00:00Z',
        '2026-01-14T04:00:00Z',
      );
      expect(mondayCaracas.valid && tuesdayUtcEquivalent.valid).toBe(true);
      if (!mondayCaracas.valid || !tuesdayUtcEquivalent.valid) {
        return;
      }

      // Act
      const mondayResult = projectConfirmedClassesToOccurrences({
        period: PERIOD_FIXTURE,
        load,
        interval: mondayCaracas.interval,
      });
      const tuesdayResult = projectConfirmedClassesToOccurrences({
        period: PERIOD_FIXTURE,
        load,
        interval: tuesdayUtcEquivalent.interval,
      });

      // Assert
      expect(mondayResult.ok && tuesdayResult.ok).toBe(true);
      if (!mondayResult.ok || !tuesdayResult.ok) {
        return;
      }
      expect(mondayResult.occurrences.map((item) => item.startAt)).toEqual([
        '2026-01-12T21:00:00-04:00',
      ]);
      expect(tuesdayResult.occurrences.map((item) => item.startAt)).toEqual([
        '2026-01-13T00:00:00-04:00',
      ]);
    });

    it('should include classes on period start and end dates while excluding outside dates', () => {
      // Arrange
      const load = buildLoadFixture([
        buildClassFixture({
          id: '00000000-0000-4000-8000-000000000420',
          dayOfWeek: 1,
          startLocalTime: '08:00',
          endLocalTime: '10:00',
        }),
        buildClassFixture({
          id: '00000000-0000-4000-8000-000000000421',
          dayOfWeek: 7,
          startLocalTime: '21:00',
          endLocalTime: '23:00',
        }),
      ]);
      const startWindow = validateAgendaInterval(
        '2026-01-01T00:00:00-04:00',
        '2026-01-15T00:00:00-04:00',
      );
      const endWindow = validateAgendaInterval(
        '2026-02-10T00:00:00-04:00',
        '2026-02-28T00:00:00-04:00',
      );
      expect(startWindow.valid && endWindow.valid).toBe(true);
      if (!startWindow.valid || !endWindow.valid) {
        return;
      }

      // Act
      const startResult = projectConfirmedClassesToOccurrences({
        period: PERIOD_FIXTURE,
        load,
        interval: startWindow.interval,
      });
      const endResult = projectConfirmedClassesToOccurrences({
        period: PERIOD_FIXTURE,
        load,
        interval: endWindow.interval,
      });

      // Assert
      expect(startResult.ok && endResult.ok).toBe(true);
      if (!startResult.ok || !endResult.ok) {
        return;
      }
      expect(startResult.occurrences.map((item) => item.startAt)).toEqual([
        '2026-01-12T08:00:00-04:00',
      ]);
      expect(endResult.occurrences.map((item) => item.startAt)).toEqual([
        '2026-02-15T21:00:00-04:00',
      ]);
    });

    it('should fail cleanly when projected occurrences exceed the 1000-item cap', () => {
      // Arrange
      const manyClasses = Array.from({ length: 250 }, (_, index) =>
        buildClassFixture({
          id: `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`,
          dayOfWeek: 1,
          startLocalTime: '08:00',
          endLocalTime: '09:00',
          endsOn: new Date('2026-02-28T00:00:00.000Z'),
        }),
      );
      const longPeriod: PersistedAgendaPeriod = {
        ...PERIOD_FIXTURE,
        endsAt: new Date('2026-02-28T23:59:59.000Z'),
      };
      const interval = validateAgendaInterval(
        '2026-01-12T00:00:00-04:00',
        '2026-02-12T00:00:00-04:00',
      );
      expect(interval.valid).toBe(true);
      if (!interval.valid) {
        return;
      }

      // Act
      const result = projectConfirmedClassesToOccurrences({
        period: longPeriod,
        load: buildLoadFixture(manyClasses),
        interval: interval.interval,
      });

      // Assert
      expect(result).toEqual({
        ok: false,
        detail: AgendaErrorDetail.PROJECTION_LIMIT_EXCEEDED,
      });
    });
  });
});
