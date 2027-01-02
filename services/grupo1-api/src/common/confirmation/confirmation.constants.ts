/** Environment variable names configuring G1 confirmation verification. */
export const ConfirmationEnv = {
  AURA_DELEGATED_TOKEN_SECRET: 'AURA_DELEGATED_TOKEN_SECRET',
  CHAT_API_INTERNAL_URL: 'CHAT_API_INTERNAL_URL',
  G1_CONFIRMATION_VERIFY_TIMEOUT_MS: 'G1_CONFIRMATION_VERIFY_TIMEOUT_MS',
} as const;

/** Default and allowed bounds for internal confirmation verification timeout. */
export const ConfirmationVerifyTimeout = {
  DEFAULT_MS: 3_000,
  MIN_MS: 500,
  MAX_MS: 10_000,
} as const;

/** Minimum length for the shared HMAC secret used to sign verify calls. */
export const CONFIRMATION_MIN_SECRET_LENGTH = 32;

/** Domain-separated HMAC signing context matching `chat-api`. */
export const INTERNAL_CONFIRMATION_SIGNING_CONTEXT =
  'aura.internal-confirmation-verify.v1';

/** Relative path of the internal HMAC verification route in `chat-api`. */
export const INTERNAL_CONFIRMATION_VERIFY_PATH =
  '/internal/confirmations/verify';

/** Canonical version tag identifying the parameter hashing scheme. */
export const CONFIRMATION_PARAMETERS_VERSION_V1 = 'v1';

/** Request header names used for signed internal confirmation verification. */
export const InternalConfirmationHeader = {
  TIME: 'x-aura-confirmation-time',
  SIGNATURE: 'x-aura-confirmation-signature',
} as const;

/** Canonical UUID pattern accepted by `chat-api` confirmations. */
export const CONFIRMATION_UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Stable rejection reason codes aligned with `chat-api` responses. */
export const ConfirmationRejectionReason = {
  CONFIRMATION_NOT_FOUND: 'CONFIRMATION_NOT_FOUND',
  CONFIRMATION_EXPIRED: 'CONFIRMATION_EXPIRED',
  CONFIRMATION_ALREADY_USED: 'CONFIRMATION_ALREADY_USED',
  CONFIRMATION_OWNER_MISMATCH: 'CONFIRMATION_OWNER_MISMATCH',
  CONFIRMATION_OPERATION_MISMATCH: 'CONFIRMATION_OPERATION_MISMATCH',
  CONFIRMATION_PARAMETERS_MISMATCH: 'CONFIRMATION_PARAMETERS_MISMATCH',
  CONFIRMATION_NOT_APPROVED: 'CONFIRMATION_NOT_APPROVED',
  CONFIRMATION_SERVICE_UNAVAILABLE: 'CONFIRMATION_SERVICE_UNAVAILABLE',
  CONFIRMATION_INVALID_FORMAT: 'CONFIRMATION_INVALID_FORMAT',
} as const;

export type ConfirmationRejectionReason =
  (typeof ConfirmationRejectionReason)[keyof typeof ConfirmationRejectionReason];

/** Default mode marker emitted when verification runs via `chat-api`. */
export const CONFIRMATION_VERIFY_MODE_PLATFORM = 'platform_auth' as const;

/** Default mode marker emitted when verification runs via a local double. */
export const CONFIRMATION_VERIFY_MODE_LOCAL = 'local_double' as const;

/** Mode indicator returned by confirmation verification adapters. */
export type ConfirmationVerifyMode =
  | typeof CONFIRMATION_VERIFY_MODE_PLATFORM
  | typeof CONFIRMATION_VERIFY_MODE_LOCAL;
