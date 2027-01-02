/** Throttler bucket applied per authenticated user. */
export const USER_RATE_LIMIT_NAME = 'user';

const MINUTE_MS = 60_000;
const HOUR_MS = 60 * MINUTE_MS;

/** Requests one user may send to a route during a time window. */
export interface UserRateLimit {
  limit: number;
  ttl: number;
}

/** Limits of the routes that spend the AI quota or store files. */
export const UserRateLimits = {
  STUDY_GUIDE: { limit: 10, ttl: HOUR_MS },
  RECORDING: { limit: 5, ttl: HOUR_MS },
  EVALUATION_PLAN: { limit: 10, ttl: HOUR_MS },
  CONSULTATION: { limit: 20, ttl: MINUTE_MS },
  IMPORT: { limit: 20, ttl: MINUTE_MS },
  UPLOAD: { limit: 20, ttl: MINUTE_MS },
} as const satisfies Record<string, UserRateLimit>;

/** Error code returned with HTTP 429 when a route limit is exceeded. */
export const RATE_LIMIT_ERROR_CODE = 'RATE_LIMIT_EXCEEDED';

/** Default message returned with {@link RATE_LIMIT_ERROR_CODE}. */
export const RATE_LIMIT_ERROR_MESSAGE = 'Too many requests. Please wait before trying again.';
