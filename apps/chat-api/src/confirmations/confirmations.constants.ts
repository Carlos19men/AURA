import { HttpStatus } from '@nestjs/common';

/** Route prefix for student-facing confirmation endpoints (session-only). */
export const CONFIRMATIONS_ROUTE_PREFIX = 'confirmations';

/** Route prefix for service-to-service HMAC confirmation verification. */
export const INTERNAL_CONFIRMATIONS_ROUTE_PREFIX = 'internal/confirmations';

/** Relative route segments under `confirmations`. */
export const ConfirmationRoute = {
  DETAIL: ':confirmationId',
  APPROVE: ':confirmationId/approve',
  REJECT: ':confirmationId/reject',
  INTERNAL_VERIFY: 'verify',
} as const;

/** Route parameter name identifying a confirmation UUID. */
export const CONFIRMATION_ID_PARAM = 'confirmationId';

/** Swagger tag grouping confirmation endpoints. */
export const CONFIRMATIONS_SWAGGER_TAG = 'Confirmations';

/** Canonical version tag identifying the parameter hashing scheme. */
export const CONFIRMATION_PARAMETERS_VERSION_V1 = 'v1';

/** Domain-separated HMAC context for internal confirmation verification. */
export const INTERNAL_CONFIRMATION_SIGNING_CONTEXT =
  'aura.internal-confirmation-verify.v1';

/** Maximum allowed clock skew for internal HMAC verification requests (ms). */
export const CONFIRMATION_MAX_CLOCK_SKEW_MS = 30_000;

/** Minimum length for the shared HMAC signing secret. */
export const CONFIRMATION_MIN_SECRET_LENGTH = 32;

/** Maximum allowed length for confirmation operation identifiers. */
export const CONFIRMATION_OPERATION_MAX_LENGTH = 128;

/** Maximum allowed length for an idempotency key bound to consumption. */
export const CONFIRMATION_IDEMPOTENCY_KEY_MAX_LENGTH = 128;

/** Maximum allowed length for a parameters version tag. */
export const CONFIRMATION_PARAMETERS_VERSION_MAX_LENGTH = 16;

/** Milliseconds in one second used to compute expiration timestamps. */
export const MILLISECONDS_PER_SECOND = 1_000;

/** Request header names used for signed internal confirmation verification. */
export const InternalConfirmationHeader = {
  TIME: 'x-aura-confirmation-time',
  SIGNATURE: 'x-aura-confirmation-signature',
} as const;

/** Pattern matching a canonical lowercase or uppercase UUID. */
export const CONFIRMATION_UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Pattern matching a SHA-256 hex digest (64 hex characters). */
export const CONFIRMATION_HEX_DIGEST_PATTERN = /^[0-9a-f]{64}$/i;

/** Pattern matching a 13-digit Unix millisecond timestamp header. */
export const CONFIRMATION_TIMESTAMP_PATTERN = /^\d{13}$/;

/** Pattern matching safe opaque operation identifiers. */
export const CONFIRMATION_OPERATION_PATTERN = /^[a-z0-9][a-z0-9._:-]{0,127}$/i;

/** DI token for the confirmations persistence repository port. */
export const CONFIRMATIONS_REPOSITORY = Symbol('CONFIRMATIONS_REPOSITORY');

/** Stable machine-readable rejection and error codes for confirmations. */
export const ConfirmationErrorCode = {
  CONFIRMATION_NOT_FOUND: 'CONFIRMATION_NOT_FOUND',
  CONFIRMATION_EXPIRED: 'CONFIRMATION_EXPIRED',
  CONFIRMATION_ALREADY_USED: 'CONFIRMATION_ALREADY_USED',
  CONFIRMATION_OWNER_MISMATCH: 'CONFIRMATION_OWNER_MISMATCH',
  CONFIRMATION_OPERATION_MISMATCH: 'CONFIRMATION_OPERATION_MISMATCH',
  CONFIRMATION_PARAMETERS_MISMATCH: 'CONFIRMATION_PARAMETERS_MISMATCH',
  CONFIRMATION_NOT_APPROVED: 'CONFIRMATION_NOT_APPROVED',
  CONFIRMATION_INVALID_STATE: 'CONFIRMATION_INVALID_STATE',
  CONFIRMATION_INVALID_PARAMETERS: 'CONFIRMATION_INVALID_PARAMETERS',
  CONFIRMATION_AGENT_RUN_NOT_FOUND: 'CONFIRMATION_AGENT_RUN_NOT_FOUND',
  CONFIRMATION_INVALID_SERVICE_CREDENTIAL:
    'CONFIRMATION_INVALID_SERVICE_CREDENTIAL',
  CONFIRMATION_SERVICE_UNAVAILABLE: 'CONFIRMATION_SERVICE_UNAVAILABLE',
  CONFIRMATION_SESSION_REQUIRED: 'CONFIRMATION_SESSION_REQUIRED',
} as const;

export type ConfirmationErrorCode =
  (typeof ConfirmationErrorCode)[keyof typeof ConfirmationErrorCode];

/** Static human-readable error messages for every confirmation code. */
export const CONFIRMATION_ERROR_MESSAGES: Record<ConfirmationErrorCode, string> =
  {
    [ConfirmationErrorCode.CONFIRMATION_NOT_FOUND]:
      'The requested confirmation does not exist.',
    [ConfirmationErrorCode.CONFIRMATION_EXPIRED]:
      'The confirmation has expired and cannot be used.',
    [ConfirmationErrorCode.CONFIRMATION_ALREADY_USED]:
      'The confirmation has already been consumed by another request.',
    [ConfirmationErrorCode.CONFIRMATION_OWNER_MISMATCH]:
      'The confirmation does not belong to this user.',
    [ConfirmationErrorCode.CONFIRMATION_OPERATION_MISMATCH]:
      'The confirmation is not valid for this operation.',
    [ConfirmationErrorCode.CONFIRMATION_PARAMETERS_MISMATCH]:
      'The confirmation parameters do not match the requested action.',
    [ConfirmationErrorCode.CONFIRMATION_NOT_APPROVED]:
      'The confirmation has not been approved by the user.',
    [ConfirmationErrorCode.CONFIRMATION_INVALID_STATE]:
      'The confirmation cannot transition from its current state.',
    [ConfirmationErrorCode.CONFIRMATION_INVALID_PARAMETERS]:
      'The confirmation parameters payload is invalid.',
    [ConfirmationErrorCode.CONFIRMATION_AGENT_RUN_NOT_FOUND]:
      'The referenced agent run does not exist for this user.',
    [ConfirmationErrorCode.CONFIRMATION_INVALID_SERVICE_CREDENTIAL]:
      'Invalid internal confirmation verification credential.',
    [ConfirmationErrorCode.CONFIRMATION_SERVICE_UNAVAILABLE]:
      'Confirmation verification service is temporarily unavailable.',
    [ConfirmationErrorCode.CONFIRMATION_SESSION_REQUIRED]:
      'A direct student session is required to manage confirmations.',
  };

/** HTTP status codes used by student-facing confirmation endpoints. */
export const CONFIRMATION_ERROR_STATUS: Record<ConfirmationErrorCode, HttpStatus> =
  {
    [ConfirmationErrorCode.CONFIRMATION_NOT_FOUND]: HttpStatus.NOT_FOUND,
    [ConfirmationErrorCode.CONFIRMATION_EXPIRED]: HttpStatus.GONE,
    [ConfirmationErrorCode.CONFIRMATION_ALREADY_USED]: HttpStatus.CONFLICT,
    [ConfirmationErrorCode.CONFIRMATION_OWNER_MISMATCH]: HttpStatus.FORBIDDEN,
    [ConfirmationErrorCode.CONFIRMATION_OPERATION_MISMATCH]:
      HttpStatus.FORBIDDEN,
    [ConfirmationErrorCode.CONFIRMATION_PARAMETERS_MISMATCH]:
      HttpStatus.FORBIDDEN,
    [ConfirmationErrorCode.CONFIRMATION_NOT_APPROVED]: HttpStatus.FORBIDDEN,
    [ConfirmationErrorCode.CONFIRMATION_INVALID_STATE]: HttpStatus.CONFLICT,
    [ConfirmationErrorCode.CONFIRMATION_INVALID_PARAMETERS]:
      HttpStatus.BAD_REQUEST,
    [ConfirmationErrorCode.CONFIRMATION_AGENT_RUN_NOT_FOUND]:
      HttpStatus.NOT_FOUND,
    [ConfirmationErrorCode.CONFIRMATION_INVALID_SERVICE_CREDENTIAL]:
      HttpStatus.UNAUTHORIZED,
    [ConfirmationErrorCode.CONFIRMATION_SERVICE_UNAVAILABLE]:
      HttpStatus.SERVICE_UNAVAILABLE,
    [ConfirmationErrorCode.CONFIRMATION_SESSION_REQUIRED]:
      HttpStatus.UNAUTHORIZED,
  };
