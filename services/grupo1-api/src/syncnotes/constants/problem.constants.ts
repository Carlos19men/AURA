import { MAX_HEADER_ID_LENGTH } from '../../common/constants/http.constants.js';
import { SYNCNOTES_BASE_PATH } from './http.constants.js';

/** RFC 9457 Problem Details constants for SyncNotes. */
export const SyncnotesProblemDefaults = {
  TYPE_PREFIX: 'urn:aura:syncnotes:problem:',
  REQUEST_ID_PREFIX: 'req-',
  DEFAULT_INSTANCE: `/${SYNCNOTES_BASE_PATH}`,
  MAX_REQUEST_ID_LENGTH: MAX_HEADER_ID_LENGTH,
  MAX_DETAIL_LENGTH: 500,
  MIN_STATUS: 400,
  MAX_STATUS: 599,
  SERVER_ERROR_THRESHOLD: 500,
  CONTROL_CHAR_MAX: 0x20,
  DEL_CHAR_CODE: 0x7f,
  PRISMA_INIT_ERROR_NAME: 'PrismaClientInitializationError',
} as const;

/** Allowed problem categories exposed in SyncNotes Problem Details responses. */
export const SYNCNOTES_PROBLEM_CATEGORIES = [
  'validation',
  'authentication',
  'authorization',
  'not_found',
  'conflict',
  'rate_limit',
  'dependency',
  'timeout',
  'internal',
] as const;

/** Problem category union type derived from {@link SYNCNOTES_PROBLEM_CATEGORIES}. */
export type SyncnotesProblemCategory =
  (typeof SYNCNOTES_PROBLEM_CATEGORIES)[number];

/** Named problem category constants. */
export const SyncnotesProblemCategory = {
  VALIDATION: 'validation',
  AUTHENTICATION: 'authentication',
  AUTHORIZATION: 'authorization',
  NOT_FOUND: 'not_found',
  CONFLICT: 'conflict',
  RATE_LIMIT: 'rate_limit',
  DEPENDENCY: 'dependency',
  TIMEOUT: 'timeout',
  INTERNAL: 'internal',
} as const;

/** Problem Details titles returned for SyncNotes errors. */
export const SyncnotesProblemTitle = {
  VALIDATION_FAILED: 'Validation Failed',
  PAYLOAD_TOO_LARGE: 'Payload Too Large',
  UNSUPPORTED_MEDIA_TYPE: 'Unsupported Media Type',
  AUTHENTICATION_REQUIRED: 'Authentication Required',
  ACCESS_DENIED: 'Access Denied',
  RESOURCE_NOT_FOUND: 'Resource Not Found',
  IDEMPOTENCY_CONFLICT: 'Idempotency Conflict',
  VERSION_CONFLICT: 'Version Conflict',
  CONFLICT: 'Conflict',
  RATE_LIMITED: 'Rate Limited',
  SOURCE_UNAVAILABLE: 'Source Unavailable',
  DEPENDENCY_UNAVAILABLE: 'Dependency Unavailable',
  PROCESSING_DEADLINE_EXCEEDED: 'Processing Deadline Exceeded',
  REQUEST_ERROR: 'Request Error',
  INTERNAL_SERVER_ERROR: 'Internal Server Error',
} as const;

/** Prisma error codes indicating a temporary persistence dependency outage. */
export const PRISMA_UNAVAILABLE_ERROR_CODES: ReadonlySet<string> = new Set([
  'P1000',
  'P1001',
  'P1002',
  'P1008',
  'P1017',
  'P2024',
]);

/** Maximum length for truncated extraction and normalization error messages. */
export const MAX_ERROR_MESSAGE_LENGTH = 500;

/** Prisma error code for unique constraint violations. */
export const PRISMA_UNIQUE_CONSTRAINT_ERROR_CODE = 'P2002';

/** Fallback message when a caught persistence error is not an Error instance. */
export const UNKNOWN_ERROR_MESSAGE = 'unknown error';
