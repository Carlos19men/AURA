import {
  computeReferenceRequestHash,
  isResourceExpired,
  isValidIsoDate,
  validateKnownExceptions,
  validateValidityRange,
  validateWeeklyWindows,
} from './resource-catalog.policy.js';
import { ResourceCatalogErrorDetail } from '../resource-catalog.constants.js';
import { ACADEMIC_TIMEZONE } from '../syncacademia.constants.js';

describe('resource-catalog.policy', () => {
  const referenceDate = new Date('2026-12-26T12:00:00.000Z');

  it('should accept valid weekly windows when day, time range, and time zone are valid', () => {
    const result = validateWeeklyWindows([
      {
        dayOfWeek: 1,
        startLocalTime: '08:00',
        endLocalTime: '16:00',
        timeZone: ACADEMIC_TIMEZONE,
      },
      {
        dayOfWeek: 3,
        startLocalTime: '14:00',
        endLocalTime: '18:00',
        timeZone: ACADEMIC_TIMEZONE,
      },
    ]);

    expect(result).toEqual({ valid: true });
  });

  it('should reject weekly windows when startLocalTime is not before endLocalTime', () => {
    const result = validateWeeklyWindows([
      {
        dayOfWeek: 2,
        startLocalTime: '16:00',
        endLocalTime: '16:00',
        timeZone: ACADEMIC_TIMEZONE,
      },
    ]);

    expect(result).toEqual({
      valid: false,
      detail: ResourceCatalogErrorDetail.INVALID_WEEKLY_WINDOW_TIME,
    });
  });

  it('should reject duplicate weekly windows when the same slot appears twice', () => {
    const slot = {
      dayOfWeek: 1,
      startLocalTime: '08:00',
      endLocalTime: '12:00',
      timeZone: ACADEMIC_TIMEZONE,
    };

    const result = validateWeeklyWindows([slot, slot]);

    expect(result).toEqual({
      valid: false,
      detail: ResourceCatalogErrorDetail.DUPLICATE_WEEKLY_WINDOW,
    });
  });

  it('should reject weekly windows when timeZone differs from America/Caracas', () => {
    const result = validateWeeklyWindows([
      {
        dayOfWeek: 1,
        startLocalTime: '08:00',
        endLocalTime: '12:00',
        timeZone: 'UTC',
      },
    ]);

    expect(result).toEqual({
      valid: false,
      detail: ResourceCatalogErrorDetail.INVALID_WEEKLY_WINDOW_TIME_ZONE,
    });
  });

  it('should reject invalid calendar dates when checking ISO date format', () => {
    expect(isValidIsoDate('2026-02-30')).toBe(false);
    expect(isValidIsoDate('2026-12-26')).toBe(true);
    expect(validateValidityRange('2026-12-31', '2026-12-01')).toEqual({
      valid: false,
      detail: ResourceCatalogErrorDetail.INVALID_VALIDITY_RANGE,
    });
    expect(validateValidityRange('2026-12-01', null)).toEqual({ valid: true });
  });

  it('should classify a resource as expired when validUntil precedes the reference date', () => {
    expect(isResourceExpired('2026-12-25', referenceDate)).toBe(true);
    expect(isResourceExpired('2026-12-26', referenceDate)).toBe(false);
    expect(isResourceExpired(null, referenceDate)).toBe(false);
  });

  it('should evaluate resource expiry using America/Caracas calendar date', () => {
    // 2026-12-27T02:00:00Z is 2026-12-26 22:00 in America/Caracas (UTC-4)
    const lateEveningCaracas = new Date('2026-12-27T02:00:00.000Z');
    // 2026-12-27T04:00:00Z is 2026-12-27 00:00 in America/Caracas (UTC-4)
    const midnightNextDayCaracas = new Date('2026-12-27T04:00:00.000Z');

    expect(isResourceExpired('2026-12-26', lateEveningCaracas)).toBe(false);
    expect(isResourceExpired('2026-12-26', midnightNextDayCaracas)).toBe(true);
  });

  it('should validate known exception intervals when startAt precedes endAt', () => {
    expect(
      validateKnownExceptions([
        {
          startAt: '2026-12-20T08:00:00-04:00',
          endAt: '2026-12-20T12:00:00-04:00',
          reason: 'Mantenimiento',
        },
      ]),
    ).toEqual({ valid: true });

    expect(
      validateKnownExceptions([
        {
          startAt: '2026-12-20T12:00:00-04:00',
          endAt: '2026-12-20T08:00:00-04:00',
          reason: 'Invertido',
        },
      ]),
    ).toEqual({
      valid: false,
      detail: ResourceCatalogErrorDetail.INVALID_EXCEPTION_RANGE,
    });
  });

  it('should produce identical SHA-256 hashes when object keys differ in order', () => {
    const hashA = computeReferenceRequestHash('lab-001', {
      b: 2,
      a: { y: true, x: 1 },
    });
    const hashB = computeReferenceRequestHash('lab-001', {
      a: { x: 1, y: true },
      b: 2,
    });

    expect(hashA).toBe(hashB);
  });
});
