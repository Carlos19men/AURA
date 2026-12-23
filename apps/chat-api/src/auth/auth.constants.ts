/** Dependency injection token for the Google identity provider port. */
export const GOOGLE_IDENTITY_PROVIDER = Symbol('GOOGLE_IDENTITY_PROVIDER');

/** Base route segment for authentication endpoints. */
export const AUTH_ROUTE_PREFIX = 'auth';

/** Route segment that initiates the Google OAuth flow. */
export const GOOGLE_AUTH_ROUTE = 'google';

/** Route segment that handles the Google OAuth callback. */
export const GOOGLE_CALLBACK_ROUTE = 'google/callback';

/** Cookie path scoping temporary OAuth state and nonce cookies. */
export const GOOGLE_AUTH_COOKIE_PATH = '/auth/google';

/** Exact OAuth scopes requested from Google. */
export const GOOGLE_OAUTH_SCOPES = ['openid', 'email', 'profile'] as const;

/** OAuth response type for the authorization code flow. */
export const GOOGLE_OAUTH_RESPONSE_TYPE = 'code';

/** Cookie name storing the transient OAuth state parameter. */
export const GOOGLE_STATE_COOKIE_NAME = 'aura_oauth_state';

/** Cookie name storing the transient OAuth nonce parameter. */
export const GOOGLE_NONCE_COOKIE_NAME = 'aura_oauth_nonce';

/** SameSite policy applied to temporary OAuth cookies. */
export const OAUTH_COOKIE_SAME_SITE = 'lax';

/** Lifetime of temporary OAuth state and nonce cookies in milliseconds (5 minutes). */
export const OAUTH_COOKIE_MAX_AGE_MS = 300_000;

/** Byte length used when generating random OAuth state and nonce values. */
export const OAUTH_RANDOM_BYTES_LENGTH = 32;

/** Accepted issuers for Google ID tokens. */
export const GOOGLE_ID_TOKEN_ISSUERS = [
  'https://accounts.google.com',
  'accounts.google.com',
] as const;

/** Query parameter name used to pass the OIDC nonce to Google. */
export const OAUTH_NONCE_QUERY_PARAM = 'nonce';

/** Query parameter name used to pass the hosted domain hint to Google. */
export const OAUTH_HD_QUERY_PARAM = 'hd';

/** Stable, machine-readable error codes exposed by the auth module. */
export const ErrorCode = {
  GOOGLE_AUTH_NOT_CONFIGURED: 'GOOGLE_AUTH_NOT_CONFIGURED',
  GOOGLE_AUTH_CALLBACK_ERROR: 'GOOGLE_AUTH_CALLBACK_ERROR',
  GOOGLE_AUTH_CODE_MISSING: 'GOOGLE_AUTH_CODE_MISSING',
  GOOGLE_AUTH_STATE_MISMATCH: 'GOOGLE_AUTH_STATE_MISMATCH',
  GOOGLE_AUTH_TOKEN_EXCHANGE_FAILED: 'GOOGLE_AUTH_TOKEN_EXCHANGE_FAILED',
  GOOGLE_AUTH_TOKEN_INVALID: 'GOOGLE_AUTH_TOKEN_INVALID',
  GOOGLE_AUTH_NONCE_MISMATCH: 'GOOGLE_AUTH_NONCE_MISMATCH',
  GOOGLE_AUTH_EMAIL_UNVERIFIED: 'GOOGLE_AUTH_EMAIL_UNVERIFIED',
  GOOGLE_AUTH_ALLOWED_HD_UNSET: 'GOOGLE_AUTH_ALLOWED_HD_UNSET',
  GOOGLE_AUTH_DOMAIN_NOT_ALLOWED: 'GOOGLE_AUTH_DOMAIN_NOT_ALLOWED',
} as const;

export type ErrorCode = (typeof ErrorCode)[keyof typeof ErrorCode];

/** Default human-readable message for every auth error code. */
export const ERROR_MESSAGES: Record<ErrorCode, string> = {
  [ErrorCode.GOOGLE_AUTH_NOT_CONFIGURED]: 'Google authentication is not configured.',
  [ErrorCode.GOOGLE_AUTH_CALLBACK_ERROR]: 'Google authentication failed.',
  [ErrorCode.GOOGLE_AUTH_CODE_MISSING]: 'The authorization code is missing.',
  [ErrorCode.GOOGLE_AUTH_STATE_MISMATCH]: 'The authentication state does not match.',
  [ErrorCode.GOOGLE_AUTH_TOKEN_EXCHANGE_FAILED]: 'Unable to exchange the authorization code.',
  [ErrorCode.GOOGLE_AUTH_TOKEN_INVALID]: 'The Google identity token is invalid.',
  [ErrorCode.GOOGLE_AUTH_NONCE_MISMATCH]: 'The identity token nonce does not match.',
  [ErrorCode.GOOGLE_AUTH_EMAIL_UNVERIFIED]: 'The Google account email is not verified.',
  [ErrorCode.GOOGLE_AUTH_ALLOWED_HD_UNSET]: 'Allowed hosted domain is not configured.',
  [ErrorCode.GOOGLE_AUTH_DOMAIN_NOT_ALLOWED]: 'The Google account domain is not allowed.',
};

/** Standardized error response payload for auth failures. */
export interface AuthErrorBody {
  code: ErrorCode;
  message: string;
  details?: Record<string, unknown>;
}
