/** Operating modes for Grupo 1 authentication verification. */
export const G1AuthMode = {
  INTEGRATED: 'integrated',
  PLATFORM_AUTH: 'platform_auth',
  LOCAL_DOUBLE: 'local_double',
} as const;

export type G1AuthMode = (typeof G1AuthMode)[keyof typeof G1AuthMode];

/** Environment variable names governing delegated credential verification in G1. */
export const DelegatedAuthEnv = {
  G1_AUTH_MODE: 'G1_AUTH_MODE',
  AURA_DELEGATED_TOKEN_SECRET: 'AURA_DELEGATED_TOKEN_SECRET',
  AURA_DELEGATED_TOKEN_ISSUER: 'AURA_DELEGATED_TOKEN_ISSUER',
  AURA_DELEGATED_TOKEN_CLOCK_SKEW_SECONDS:
    'AURA_DELEGATED_TOKEN_CLOCK_SKEW_SECONDS',
} as const;

/** Canonical service audiences accepted by Grupo 1 modules. */
export const DelegatedAudience = {
  SYNCACADEMIA: 'g1.syncacademia',
  SYNCNOTES: 'g1.syncnotes',
} as const;

export type DelegatedAudience =
  (typeof DelegatedAudience)[keyof typeof DelegatedAudience];

/** Canonical delegated scopes enforced across Grupo 1 modules. */
export const DelegatedScope = {
  SYNCACADEMIA_READ: 'syncacademia:read',
  SYNCACADEMIA_WRITE: 'syncacademia:write',
  SYNCACADEMIA_ADMIN: 'syncacademia:admin',
  SYNCNOTES_READ: 'syncnotes:read',
  SYNCNOTES_WRITE: 'syncnotes:write',
  SYNCNOTES_ADMIN: 'syncnotes:admin',
} as const;

export type DelegatedScope =
  (typeof DelegatedScope)[keyof typeof DelegatedScope];

/** Defaults and validation bounds for delegated JWT verification. */
export const DelegatedAuthDefaults = {
  ISSUER: 'aura.chat-api',
  CLOCK_SKEW_SECONDS: 5,
  MIN_CLOCK_SKEW_SECONDS: 0,
  MAX_CLOCK_SKEW_SECONDS: 60,
  MIN_SECRET_LENGTH: 32,
  EXPECTED_ALG: 'HS256',
  EXPECTED_TYP: 'JWT',
  HMAC_ALGORITHM: 'sha256',
  JWT_SEGMENT_COUNT: 3,
  JWT_SEGMENT_SEPARATOR: '.',
  MILLISECONDS_PER_SECOND: 1000,
  MAX_SUBJECT_LENGTH: 128,
} as const;

/** Allowed user roles inside a verified delegated token. */
export const DelegatedUserRole = {
  USER: 'USER',
  ADMIN: 'ADMIN',
} as const;

export type DelegatedUserRole =
  (typeof DelegatedUserRole)[keyof typeof DelegatedUserRole];

/** Machine-readable failure reasons for delegated JWT verification. */
export const DelegatedTokenRejectReason = {
  VERIFIER_NOT_CONFIGURED: 'VERIFIER_NOT_CONFIGURED',
  MISSING_TOKEN: 'MISSING_TOKEN',
  MALFORMED_TOKEN: 'MALFORMED_TOKEN',
  UNSUPPORTED_ALG: 'UNSUPPORTED_ALG',
  INVALID_SIGNATURE: 'INVALID_SIGNATURE',
  INVALID_ISSUER: 'INVALID_ISSUER',
  INVALID_AUDIENCE: 'INVALID_AUDIENCE',
  TOKEN_EXPIRED: 'TOKEN_EXPIRED',
  TOKEN_NOT_YET_VALID: 'TOKEN_NOT_YET_VALID',
  INVALID_SUBJECT: 'INVALID_SUBJECT',
  INVALID_CALLER: 'INVALID_CALLER',
  INVALID_ROLE: 'INVALID_ROLE',
  INVALID_SCOPES: 'INVALID_SCOPES',
  INVALID_JTI: 'INVALID_JTI',
} as const;

export type DelegatedTokenRejectReason =
  (typeof DelegatedTokenRejectReason)[keyof typeof DelegatedTokenRejectReason];
