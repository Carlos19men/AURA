/** Dependency injection token for the Google identity provider port. */
export const GOOGLE_IDENTITY_PROVIDER = Symbol('GOOGLE_IDENTITY_PROVIDER');

/** Dependency injection token for the session repository port. */
export const SESSION_REPOSITORY = Symbol('SESSION_REPOSITORY');

/** Metadata key used by the @Public() decorator to opt out of session authentication. */
export const IS_PUBLIC_KEY = 'isPublic';

/** Base route segment for authentication endpoints. */
export const AUTH_ROUTE_PREFIX = 'auth';

/** Route segment that initiates the Google OAuth flow. */
export const GOOGLE_AUTH_ROUTE = 'google';

/** Route segment that handles the Google OAuth callback. */
export const GOOGLE_CALLBACK_ROUTE = 'google/callback';

/** Route segment that returns the current authenticated session. */
export const SESSION_ROUTE = 'session';

/** Route segment that revokes the current authenticated session. */
export const LOGOUT_ROUTE = 'logout';

/** Fixed chat-web route where successful Google OAuth logins are redirected. */
export const CHAT_WEB_CONVERSATION_PATH = '/conversation';

/** Cookie name storing the opaque AURA session token. */
export const SESSION_COOKIE_NAME = 'aura_session';

/** Cookie path scoping the AURA session cookie to the entire API. */
export const SESSION_COOKIE_PATH = '/';

/** SameSite policy applied to the AURA session cookie. */
export const SESSION_COOKIE_SAME_SITE = 'lax';

/** Byte length used when generating opaque AURA session tokens. */
export const SESSION_TOKEN_BYTES_LENGTH = 32;

/** Hash algorithm used to digest session tokens before persistence. */
export const SESSION_TOKEN_HASH_ALGORITHM = 'sha256';

/** Session lifetime in hours. */
export const SESSION_LIFETIME_HOURS = 8;

/** Session lifetime in milliseconds (8 hours). */
export const SESSION_LIFETIME_MS = SESSION_LIFETIME_HOURS * 60 * 60 * 1000;

/** Session lifetime in seconds (8 hours). */
export const SESSION_LIFETIME_SECONDS = SESSION_LIFETIME_HOURS * 60 * 60;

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
  SESSION_REQUIRED: 'SESSION_REQUIRED',
  SESSION_INVALID: 'SESSION_INVALID',
  SESSION_EXPIRED: 'SESSION_EXPIRED',
  SESSION_REVOKED: 'SESSION_REVOKED',
  DELEGATED_AUTH_NOT_CONFIGURED: 'DELEGATED_AUTH_NOT_CONFIGURED',
  DELEGATED_SCOPE_FORBIDDEN: 'DELEGATED_SCOPE_FORBIDDEN',
  DELEGATED_AUDIENCE_INVALID: 'DELEGATED_AUDIENCE_INVALID',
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
  [ErrorCode.SESSION_REQUIRED]: 'Authentication session cookie is required.',
  [ErrorCode.SESSION_INVALID]: 'Authentication session is invalid.',
  [ErrorCode.SESSION_EXPIRED]: 'Authentication session has expired.',
  [ErrorCode.SESSION_REVOKED]: 'Authentication session has been revoked.',
  [ErrorCode.DELEGATED_AUTH_NOT_CONFIGURED]:
    'Delegated service identity signing is not configured.',
  [ErrorCode.DELEGATED_SCOPE_FORBIDDEN]:
    'Requested delegated scopes are not allowed for this user or target service.',
  [ErrorCode.DELEGATED_AUDIENCE_INVALID]: 'Target delegated audience is not supported.',
};

/** Standardized error response payload for auth failures. */
export interface AuthErrorBody {
  code: ErrorCode;
  message: string;
  details?: Record<string, unknown>;
}
