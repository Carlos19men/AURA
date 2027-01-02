import { computeAgendaFreeWindows } from './agenda-free-windows.policy.js';
import { validateAgendaInterval } from './agenda-projection.policy.js';
import type { AgendaClassOccurrence } from './agenda.types.js';
import {
  ResourceValidationScope,
  ScheduleClassModality,
} from './syncacademia.enums.js';

function buildOccurrence(
  startAt: string,
  endAt: string,
): AgendaClassOccurrence {
  return {
    classId: `cls-${startAt}`,
    subjectId: 'subject-calc',
    courseOfferingId: null,
    title: 'Cálculo I',
    startAt,
    endAt,
    room: null,
    teacher: null,
    modality: ScheduleClassModality.IN_PERSON,
    source: {
      sourceId: 'src-1',
      title: 'Horario personal confirmado',
      documentId: null,
      version: 1,
      reviewedAt: '2026-01-10T14:00:00.000Z',
      validFrom: '2026-01-12',
      validUntil: '2026-06-30',
      validationScope: ResourceValidationScope.PROJECT_REVIEW,
    },
  };
}

describe('agenda-free-windows.policy', () => {
  it('should return full 07:00-21:00 windows when there are no classes on a date', () => {
    const interval = validateAgendaInterval(
      '2026-01-12T00:00:00-04:00',
      '2026-01-14T00:00:00-04:00',
    );
    expect(interval.valid).toBe(true);
    if (!interval.valid) {
      return;
    }

    const result = computeAgendaFreeWindows(interval.interval, []);

    expect(result).toEqual([
      { date: '2026-01-12', start: '07:00', end: '21:00' },
      { date: '2026-01-13', start: '07:00', end: '21:00' },
    ]);
  });

  it('should split the day around classes and ignore gaps shorter than 30 minutes', () => {
    const interval = validateAgendaInterval(
      '2026-01-12T00:00:00-04:00',
      '2026-01-13T00:00:00-04:00',
    );
    expect(interval.valid).toBe(true);
    if (!interval.valid) {
      return;
    }

    const occurrences = [
      buildOccurrence('2026-01-12T07:15:00-04:00', '2026-01-12T09:00:00-04:00'),
      buildOccurrence('2026-01-12T09:20:00-04:00', '2026-01-12T11:00:00-04:00'),
      buildOccurrence('2026-01-12T11:30:00-04:00', '2026-01-12T13:00:00-04:00'),
    ];

    const result = computeAgendaFreeWindows(interval.interval, occurrences);

    expect(result).toEqual([
      { date: '2026-01-12', start: '11:00', end: '11:30' },
      { date: '2026-01-12', start: '13:00', end: '21:00' },
    ]);
  });

  it('should merge overlapping classes and clip classes outside 07:00-21:00', () => {
    const interval = validateAgendaInterval(
      '2026-01-12T00:00:00-04:00',
      '2026-01-13T00:00:00-04:00',
    );
    expect(interval.valid).toBe(true);
    if (!interval.valid) {
      return;
    }

    const occurrences = [
      buildOccurrence('2026-01-12T06:00:00-04:00', '2026-01-12T08:00:00-04:00'),
      buildOccurrence('2026-01-12T07:30:00-04:00', '2026-01-12T10:00:00-04:00'),
      buildOccurrence('2026-01-12T20:00:00-04:00', '2026-01-12T22:00:00-04:00'),
    ];

    const result = computeAgendaFreeWindows(interval.interval, occurrences);

    expect(result).toEqual([
      { date: '2026-01-12', start: '10:00', end: '20:00' },
    ]);
  });
});
