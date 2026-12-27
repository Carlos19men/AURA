import {
  buildResourceListWarnings,
  computeReferenceRequestHash,
  isResourceCurrentlyValid,
  isResourceExpired,
  isResourceNotYetValid,
  isReviewStale,
  isValidIsoDate,
  validateKnownExceptions,
  validateValidityRange,
  validateWeeklyWindows,
} from './resource-catalog.policy.js';
import {
  CARACAS_TIME_ZONE,
  MS_PER_DAY,
  ResourceCatalogErrorDetail,
  ResourceCatalogWarning,
  STALE_REVIEW_THRESHOLD_DAYS,
} from '../resource-catalog.constants.js';

describe('resource-catalog.policy', () => {
  const referenceDate = new Date('2026-12-26T12:00:00.000Z');

  it('should accept valid weekly windows when day, time range, and time zone are valid', () => {
    const result = validateWeeklyWindows([
      {
        dayOfWeek: 1,
        startLocalTime: '08:00',
        endLocalTime: '16:00',
        timeZone: CARACAS_TIME_ZONE,
      },
      {
        dayOfWeek: 3,
        startLocalTime: '14:00',
        endLocalTime: '18:00',
        timeZone: CARACAS_TIME_ZONE,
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
        timeZone: CARACAS_TIME_ZONE,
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
      timeZone: CARACAS_TIME_ZONE,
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

  it('should classify expired, future, and current validity periods correctly', () => {
    expect(isResourceExpired('2026-12-25', referenceDate)).toBe(true);
    expect(isResourceExpired('2026-12-26', referenceDate)).toBe(false);
    expect(isResourceExpired(null, referenceDate)).toBe(false);

    expect(isResourceNotYetValid('2026-12-27', referenceDate)).toBe(true);
    expect(isResourceNotYetValid('2026-12-26', referenceDate)).toBe(false);

    expect(isResourceCurrentlyValid('2026-01-01', '2026-12-26', referenceDate)).toBe(
      true,
    );
    expect(isResourceCurrentlyValid('2026-01-01', '2026-12-25', referenceDate)).toBe(
      false,
    );
    expect(isResourceCurrentlyValid('2026-12-27', '2027-01-31', referenceDate)).toBe(
      false,
    );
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

  it('should detect stale reviews when older than the 30-day threshold', () => {
    const freshReview = new Date(
      referenceDate.getTime() - STALE_REVIEW_THRESHOLD_DAYS * MS_PER_DAY,
    );
    const staleReview = new Date(
      referenceDate.getTime() - (STALE_REVIEW_THRESHOLD_DAYS + 1) * MS_PER_DAY,
    );

    expect(isReviewStale(freshReview, referenceDate)).toBe(false);
    expect(isReviewStale(staleReview, referenceDate)).toBe(true);
  });

  it('should always include extraordinary activities warning when building list warnings', () => {
    expect(
      buildResourceListWarnings({
        excludedExpiredCount: 0,
        hasStaleReview: false,
      }),
    ).toEqual([ResourceCatalogWarning.EXTRAORDINARY_ACTIVITIES]);

    expect(
      buildResourceListWarnings({
        excludedExpiredCount: 2,
        hasStaleReview: true,
      }),
    ).toEqual([
      ResourceCatalogWarning.EXTRAORDINARY_ACTIVITIES,
      ResourceCatalogWarning.EXPIRED_RESOURCES_EXCLUDED,
      ResourceCatalogWarning.STALE_REVIEW,
    ]);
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
