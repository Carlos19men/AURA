import { ErrorCode } from '../auth.constants.js';

/** Verified claims extracted from a Google ID token. */
export interface GoogleIdTokenClaims {
  sub: string;
  email: string;
  emailVerified: boolean;
  name: string | null;
  hd: string | null;
  nonce: string | null;
}

/** Identity accepted by AURA after Google claim validation passes. */
export interface ValidatedGoogleIdentity {
  googleSub: string;
  email: string;
  displayName: string | null;
}

/** Successful claim validation result. */
export interface ClaimValidationSuccess {
  ok: true;
  identity: ValidatedGoogleIdentity;
}

/** Failed claim validation result carrying the HTTP status and optional safe details. */
export interface ClaimValidationFailure {
  ok: false;
  code: ErrorCode;
  httpStatus: number;
  details?: Record<string, unknown>;
}

/** Union result returned by Google claim validation. */
export type ClaimValidationResult = ClaimValidationSuccess | ClaimValidationFailure;
