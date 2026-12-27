import { createHash } from 'node:crypto';
import {
  CARACAS_TIME_ZONE,
  ISO_DATE_PATTERN,
  LOCAL_TIME_PATTERN,
  MAX_DAY_OF_WEEK,
  MIN_DAY_OF_WEEK,
  MS_PER_DAY,
  ResourceCatalogErrorDetail,
  ResourceCatalogWarning,
  STALE_REVIEW_THRESHOLD_DAYS,
} from '../resource-catalog.constants.js';

/** Weekly operating window expressed in local institutional time. */
export interface WeeklyWindowInput {
  dayOfWeek: number;
  startLocalTime: string;
  endLocalTime: string;
  timeZone: string;
}

/** Known temporary closure or exception interval for a resource. */
export interface KnownExceptionInput {
  startAt: string;
  endAt: string;
  reason: string;
}

/** Result of evaluating a domain invariant against resource input. */
export type PolicyValidationResult =
  | { valid: true }
  | { valid: false; detail: string };

/** Formats a Date instance to an ISO calendar date string (YYYY-MM-DD) in UTC. */
export function toIsoDateString(date: Date): string {
  return date.toISOString().slice(0, 10);
}

/** Checks whether a string is a real YYYY-MM-DD calendar date. */
export function isValidIsoDate(value: string): boolean {
  if (!ISO_DATE_PATTERN.test(value)) {
    return false;
  }

  const parsed = new Date(`${value}T00:00:00.000Z`);
  if (Number.isNaN(parsed.getTime())) {
    return false;
  }

  return toIsoDateString(parsed) === value;
}

/** Validates an ordered validity date range (`validFrom <= validUntil`). */
export function validateValidityRange(
  validFrom: string,
  validUntil: string | null,
): PolicyValidationResult {
  if (!isValidIsoDate(validFrom)) {
    return {
      valid: false,
      detail: ResourceCatalogErrorDetail.INVALID_VALIDITY_DATE,
    };
  }

  if (validUntil === null) {
    return { valid: true };
  }

  if (!isValidIsoDate(validUntil)) {
    return {
      valid: false,
      detail: ResourceCatalogErrorDetail.INVALID_VALIDITY_DATE,
    };
  }

  if (validFrom > validUntil) {
    return {
      valid: false,
      detail: ResourceCatalogErrorDetail.INVALID_VALIDITY_RANGE,
    };
  }

  return { valid: true };
}

/** Validates weekly operating windows for day bounds, time order, time zone, and uniqueness. */
export function validateWeeklyWindows(
  windows: readonly WeeklyWindowInput[],
): PolicyValidationResult {
  const seenKeys = new Set<string>();

  for (const window of windows) {
    const isDayValid =
      Number.isInteger(window.dayOfWeek) &&
      window.dayOfWeek >= MIN_DAY_OF_WEEK &&
      window.dayOfWeek <= MAX_DAY_OF_WEEK;
    if (!isDayValid) {
      return {
        valid: false,
        detail: ResourceCatalogErrorDetail.INVALID_WEEKLY_WINDOW_DAY,
      };
    }

    if (window.timeZone !== CARACAS_TIME_ZONE) {
      return {
        valid: false,
        detail: ResourceCatalogErrorDetail.INVALID_WEEKLY_WINDOW_TIME_ZONE,
      };
    }

    const hasValidFormat =
      LOCAL_TIME_PATTERN.test(window.startLocalTime) &&
      LOCAL_TIME_PATTERN.test(window.endLocalTime);
    if (!hasValidFormat || window.startLocalTime >= window.endLocalTime) {
      return {
        valid: false,
        detail: ResourceCatalogErrorDetail.INVALID_WEEKLY_WINDOW_TIME,
      };
    }

    const key = `${window.dayOfWeek}|${window.startLocalTime}|${window.endLocalTime}`;
    if (seenKeys.has(key)) {
      return {
        valid: false,
        detail: ResourceCatalogErrorDetail.DUPLICATE_WEEKLY_WINDOW,
      };
    }
    seenKeys.add(key);
  }

  return { valid: true };
}

/** Validates that each known exception has an ordered ISO timestamp interval. */
export function validateKnownExceptions(
  exceptions: readonly KnownExceptionInput[],
): PolicyValidationResult {
  for (const entry of exceptions) {
    const startMs = Date.parse(entry.startAt);
    const endMs = Date.parse(entry.endAt);
    if (Number.isNaN(startMs) || Number.isNaN(endMs) || startMs >= endMs) {
      return {
        valid: false,
        detail: ResourceCatalogErrorDetail.INVALID_EXCEPTION_RANGE,
      };
    }
  }

  return { valid: true };
}

/** Returns true when a resource's `validUntil` date is strictly before the reference date. */
export function isResourceExpired(
  validUntil: string | null,
  referenceDate: Date = new Date(),
): boolean {
  if (validUntil === null) {
    return false;
  }

  return validUntil < toIsoDateString(referenceDate);
}

/** Returns true when a resource's `validFrom` date is strictly after the reference date. */
export function isResourceNotYetValid(
  validFrom: string,
  referenceDate: Date = new Date(),
): boolean {
  return validFrom > toIsoDateString(referenceDate);
}

/** Returns true when a resource is within its effective validity period. */
export function isResourceCurrentlyValid(
  validFrom: string,
  validUntil: string | null,
  referenceDate: Date = new Date(),
): boolean {
  const today = toIsoDateString(referenceDate);
  if (validFrom > today) {
    return false;
  }

  return validUntil === null || validUntil >= today;
}

/** Returns true when a review timestamp exceeds the configured stale threshold in days. */
export function isReviewStale(
  reviewedAt: Date,
  referenceDate: Date = new Date(),
): boolean {
  const ageMs = referenceDate.getTime() - reviewedAt.getTime();
  return ageMs > STALE_REVIEW_THRESHOLD_DAYS * MS_PER_DAY;
}

/** Builds warning messages for resource catalog listing responses. */
export function buildResourceListWarnings(params: {
  excludedExpiredCount: number;
  hasStaleReview: boolean;
}): string[] {
  const warnings: string[] = [ResourceCatalogWarning.EXTRAORDINARY_ACTIVITIES];

  if (params.excludedExpiredCount > 0) {
    warnings.push(ResourceCatalogWarning.EXPIRED_RESOURCES_EXCLUDED);
  }

  if (params.hasStaleReview) {
    warnings.push(ResourceCatalogWarning.STALE_REVIEW);
  }

  return warnings;
}

function canonicalizeValue(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map((item) => canonicalizeValue(item));
  }

  if (value !== null && typeof value === 'object') {
    const record = value as Record<string, unknown>;
    const sorted: Record<string, unknown> = {};
    for (const key of Object.keys(record).sort()) {
      if (record[key] !== undefined) {
        sorted[key] = canonicalizeValue(record[key]);
      }
    }
    return sorted;
  }

  return value;
}

/** Computes a deterministic SHA-256 hash for idempotent reference write comparisons. */
export function computeReferenceRequestHash(
  referenceId: string,
  payload: unknown,
): string {
  const canonical = JSON.stringify({
    referenceId,
    payload: canonicalizeValue(payload),
  });
  return createHash('sha256').update(canonical).digest('hex');
}
