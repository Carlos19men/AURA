import { describe, expect, it } from 'vitest';
import { GoogleCalendarDefaults } from '../google-calendar.constants.js';
import { buildPlanEvaluationGoogleEvent } from './google-calendar.policy.js';

describe('buildPlanEvaluationGoogleEvent', () => {
  it('should build a one-hour timed event when evaluation has a time', () => {
    const event = buildPlanEvaluationGoogleEvent({
      evaluationId: 'eval-timed-1',
      courseName: 'Algorithms',
      title: 'Midterm',
      date: '2027-03-10',
      time: '09:00',
      weight: 30,
    });

    expect(event.id.startsWith(GoogleCalendarDefaults.EVENT_ID_PREFIX_EVALUATION)).toBe(true);
    expect(event.summary).toBe('Midterm (Algorithms)');
    expect(event.start).toEqual({
      dateTime: new Date('2027-03-10T09:00:00-04:00').toISOString(),
      timeZone: GoogleCalendarDefaults.TIME_ZONE,
    });
    expect(event.end).toEqual({
      dateTime: new Date('2027-03-10T10:00:00-04:00').toISOString(),
      timeZone: GoogleCalendarDefaults.TIME_ZONE,
    });
  });

  it('should build an all-day event when evaluation time is null', () => {
    const event = buildPlanEvaluationGoogleEvent({
      evaluationId: 'eval-allday-1',
      courseName: 'Algorithms',
      title: 'Project Delivery',
      date: '2027-03-10',
      time: null,
      weight: null,
    });

    expect(event.id.startsWith(GoogleCalendarDefaults.EVENT_ID_PREFIX_EVALUATION)).toBe(true);
    expect(event.start).toEqual({ date: '2027-03-10' });
    expect(event.end).toEqual({ date: '2027-03-11' });
  });

  it('should produce identical deterministic ids for the same evaluationId', () => {
    const first = buildPlanEvaluationGoogleEvent({
      evaluationId: 'eval-same-1',
      courseName: 'OS',
      title: 'Exam',
      date: '2027-04-01',
      time: null,
      weight: 40,
    });
    const second = buildPlanEvaluationGoogleEvent({
      evaluationId: 'eval-same-1',
      courseName: 'OS',
      title: 'Exam Updated',
      date: '2027-04-02',
      time: '08:00',
      weight: 50,
    });

    expect(first.id).toBe(second.id);
  });
});
