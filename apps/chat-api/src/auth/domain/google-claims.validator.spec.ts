import { HttpStatus } from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import { ErrorCode } from '../auth.constants.js';
import { GoogleIdTokenClaims } from './google-claims.types.js';
import { validateGoogleClaims } from './google-claims.validator.js';

const EXPECTED_NONCE = 'expected-nonce-value';
const ALLOWED_HD = 'ucab.edu.ve';

function buildValidClaims(overrides: Partial<GoogleIdTokenClaims> = {}): GoogleIdTokenClaims {
  return {
    sub: 'google-sub-123',
    email: 'student@ucab.edu.ve',
    emailVerified: true,
    name: 'Test Student',
    hd: ALLOWED_HD,
    nonce: EXPECTED_NONCE,
    ...overrides,
  };
}

describe('validateGoogleClaims', () => {
  it('should accept claims when nonce, email verification, and hd match', () => {
    const claims = buildValidClaims();

    const result = validateGoogleClaims(claims, EXPECTED_NONCE, ALLOWED_HD);

    expect(result).toEqual({
      ok: true,
      identity: {
        googleSub: claims.sub,
        email: claims.email,
        displayName: claims.name,
      },
    });
  });

  it('should reject claims when nonce does not match', () => {
    const claims = buildValidClaims({ nonce: 'different-nonce' });

    const result = validateGoogleClaims(claims, EXPECTED_NONCE, ALLOWED_HD);

    expect(result).toEqual({
      ok: false,
      code: ErrorCode.GOOGLE_AUTH_NONCE_MISMATCH,
      httpStatus: HttpStatus.UNAUTHORIZED,
    });
  });

  it('should reject claims when email is not verified', () => {
    const claims = buildValidClaims({ emailVerified: false });

    const result = validateGoogleClaims(claims, EXPECTED_NONCE, ALLOWED_HD);

    expect(result).toEqual({
      ok: false,
      code: ErrorCode.GOOGLE_AUTH_EMAIL_UNVERIFIED,
      httpStatus: HttpStatus.FORBIDDEN,
    });
  });

  it('should reject claims and expose receivedHd when allowed hd is unset', () => {
    const claims = buildValidClaims({ hd: 'est.ucab.edu.ve' });

    const result = validateGoogleClaims(claims, EXPECTED_NONCE, undefined);

    expect(result).toEqual({
      ok: false,
      code: ErrorCode.GOOGLE_AUTH_ALLOWED_HD_UNSET,
      httpStatus: HttpStatus.FORBIDDEN,
      details: { receivedHd: 'est.ucab.edu.ve' },
    });
  });

  it('should reject claims with null receivedHd when allowed hd is unset and hd is missing', () => {
    const claims = buildValidClaims({ hd: null });

    const result = validateGoogleClaims(claims, EXPECTED_NONCE, undefined);

    expect(result).toEqual({
      ok: false,
      code: ErrorCode.GOOGLE_AUTH_ALLOWED_HD_UNSET,
      httpStatus: HttpStatus.FORBIDDEN,
      details: { receivedHd: null },
    });
  });

  it('should reject claims and expose null receivedHd when hd is missing', () => {
    const claims = buildValidClaims({ hd: null });

    const result = validateGoogleClaims(claims, EXPECTED_NONCE, ALLOWED_HD);

    expect(result).toEqual({
      ok: false,
      code: ErrorCode.GOOGLE_AUTH_DOMAIN_NOT_ALLOWED,
      httpStatus: HttpStatus.FORBIDDEN,
      details: { receivedHd: null },
    });
  });

  it('should reject claims and expose receivedHd when hd belongs to another domain', () => {
    const claims = buildValidClaims({ hd: 'gmail.com' });

    const result = validateGoogleClaims(claims, EXPECTED_NONCE, ALLOWED_HD);

    expect(result).toEqual({
      ok: false,
      code: ErrorCode.GOOGLE_AUTH_DOMAIN_NOT_ALLOWED,
      httpStatus: HttpStatus.FORBIDDEN,
      details: { receivedHd: 'gmail.com' },
    });
  });
});
