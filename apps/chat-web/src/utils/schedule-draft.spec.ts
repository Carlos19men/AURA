import { ChatApiError, ChatApiErrorKind } from '../api/chat-api-client';
import { ClassModality, type ScheduleDraftClass } from '../api/chat-api.types';
import {
  canConfirmScheduleClasses,
  resolveScheduleErrorMessage,
  SCHEDULE_ERROR_MESSAGES,
  validateScheduleDraftClass,
} from './schedule-draft';

const VALID_CLASS: ScheduleDraftClass = {
  subjectId: 'CALC-101',
  courseOfferingId: 'SEC-A',
  title: 'Cálculo I',
  dayOfWeek: 1,
  startLocalTime: '08:00',
  endLocalTime: '10:00',
  timeZone: 'America/Caracas',
  startsOn: '2026-01-12',
  endsOn: '2026-06-30',
  room: 'A-101',
  teacher: 'Prof. Pérez',
  modality: ClassModality.IN_PERSON,
};

describe('schedule-draft utils', () => {
  it('blocks confirmation when mandatory fields are missing or time order is invalid', () => {
    expect(validateScheduleDraftClass(VALID_CLASS).isValid).toBe(true);
    expect(canConfirmScheduleClasses([VALID_CLASS])).toBe(true);

    expect(
      validateScheduleDraftClass({ ...VALID_CLASS, subjectId: null }).missingFields,
    ).toContain('subjectId');
    expect(
      validateScheduleDraftClass({
        ...VALID_CLASS,
        startLocalTime: '12:00',
        endLocalTime: '10:00',
      }).missingFields,
    ).toContain('timeRange');
    expect(canConfirmScheduleClasses([{ ...VALID_CLASS, subjectId: '' }])).toBe(false);
    expect(canConfirmScheduleClasses([])).toBe(false);
  });

  it('maps 401, 409, and G1 outages to distinct messages', () => {
    const expired = resolveScheduleErrorMessage(
      new ChatApiError({ kind: ChatApiErrorKind.UNAUTHORIZED, message: 'Expired', status: 401 }),
    );
    const conflict = resolveScheduleErrorMessage(
      new ChatApiError({ kind: ChatApiErrorKind.SERVER, message: 'Conflict', status: 409 }),
    );
    const g1Down = resolveScheduleErrorMessage(
      new ChatApiError({ kind: ChatApiErrorKind.SERVER, message: 'Down', status: 503 }),
    );

    expect(expired).toBe(SCHEDULE_ERROR_MESSAGES.SESSION_EXPIRED);
    expect(conflict).toBe(SCHEDULE_ERROR_MESSAGES.VERSION_CONFLICT);
    expect(g1Down).toBe(SCHEDULE_ERROR_MESSAGES.G1_UNAVAILABLE);
    expect(new Set([expired, conflict, g1Down]).size).toBe(3);
  });
});
