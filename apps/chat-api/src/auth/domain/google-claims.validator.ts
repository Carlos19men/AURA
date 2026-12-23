import { timingSafeEqual } from 'node:crypto';
import { HttpStatus } from '@nestjs/common';
import { ErrorCode } from '../auth.constants.js';
import { ClaimValidationResult, GoogleIdTokenClaims } from './google-claims.types.js';

/**
 * Compares two strings in constant time to avoid timing side-channels on OAuth tokens.
 */
export function timingSafeStringsEqual(actual: string, expected: string): boolean {
  const actualBuffer = Buffer.from(actual, 'utf8');
  const expectedBuffer = Buffer.from(expected, 'utf8');

  if (actualBuffer.length !== expectedBuffer.length) {
    return false;
  }

  return timingSafeEqual(actualBuffer, expectedBuffer);
}

/**
 * Validates verified Google ID token claims against the expected nonce and allowed hosted domain.
 * Returns only `receivedHd` in failure details when rejecting on hosted domain.
 */
export function validateGoogleClaims(
  claims: GoogleIdTokenClaims,
  expectedNonce: string,
  allowedHd: string | undefined,
): ClaimValidationResult {
  const hasMatchingNonce =
    Boolean(expectedNonce) &&
    Boolean(claims.nonce) &&
    timingSafeStringsEqual(claims.nonce ?? '', expectedNonce);

  if (!hasMatchingNonce) {
    return {
      ok: false,
      code: ErrorCode.GOOGLE_AUTH_NONCE_MISMATCH,
      httpStatus: HttpStatus.UNAUTHORIZED,
    };
  }

  if (claims.emailVerified !== true) {
    return {
      ok: false,
      code: ErrorCode.GOOGLE_AUTH_EMAIL_UNVERIFIED,
      httpStatus: HttpStatus.FORBIDDEN,
    };
  }

  const normalizedAllowedHd = allowedHd?.trim();
  const receivedHd = claims.hd ?? null;

  if (!normalizedAllowedHd) {
    return {
      ok: false,
      code: ErrorCode.GOOGLE_AUTH_ALLOWED_HD_UNSET,
      httpStatus: HttpStatus.FORBIDDEN,
      details: { receivedHd },
    };
  }

  if (receivedHd !== normalizedAllowedHd) {
    return {
      ok: false,
      code: ErrorCode.GOOGLE_AUTH_DOMAIN_NOT_ALLOWED,
      httpStatus: HttpStatus.FORBIDDEN,
      details: { receivedHd },
    };
  }

  return {
    ok: true,
    identity: {
      googleSub: claims.sub,
      email: claims.email,
      displayName: claims.name,
    },
  };
}
