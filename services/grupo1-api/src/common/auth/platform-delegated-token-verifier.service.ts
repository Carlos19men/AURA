import { Injectable } from '@nestjs/common';
import {
  DelegatedAuthDefaults,
  DelegatedAuthEnv,
  DelegatedAudience,
  G1AuthMode,
} from './delegated-auth.constants.js';
import {
  extractBearerTokenFromHeader,
  verifyDelegatedJwt,
  type DelegatedJwtVerificationResult,
} from './delegated-token.verifier.js';

/**
 * Shared NestJS service verifying delegated Bearer JWT credentials issued by
 * `chat-api` for Grupo 1 modules (`g1.syncacademia` and `g1.syncnotes`).
 */
@Injectable()
export class PlatformDelegatedTokenVerifierService {
  /**
   * Returns true when G1 is running in strict integrated mode (`integrated` or
   * `platform_auth`), where untrusted headers and synthetic local tokens are
   * unconditionally rejected.
   */
  isIntegratedMode(): boolean {
    const rawMode = (process.env[DelegatedAuthEnv.G1_AUTH_MODE] ?? '')
      .trim()
      .toLowerCase();
    return (
      rawMode === G1AuthMode.INTEGRATED || rawMode === G1AuthMode.PLATFORM_AUTH
    );
  }

  /** Extracts a raw Bearer token from an Authorization header value. */
  extractBearerToken(authorizationHeader?: string | string[]): string | null {
    return extractBearerTokenFromHeader(authorizationHeader);
  }

  /** Verifies a Bearer token against the configured issuer, secret, and target audience. */
  verifyBearerToken(
    token: string,
    expectedAudience: DelegatedAudience,
    now?: Date,
  ): DelegatedJwtVerificationResult {
    const secret =
      process.env[DelegatedAuthEnv.AURA_DELEGATED_TOKEN_SECRET] ?? '';
    const expectedIssuer =
      process.env[DelegatedAuthEnv.AURA_DELEGATED_TOKEN_ISSUER]?.trim() ||
      DelegatedAuthDefaults.ISSUER;
    const rawSkew = Number(
      process.env[DelegatedAuthEnv.AURA_DELEGATED_TOKEN_CLOCK_SKEW_SECONDS],
    );
    const isValidSkew =
      Number.isInteger(rawSkew) &&
      rawSkew >= DelegatedAuthDefaults.MIN_CLOCK_SKEW_SECONDS &&
      rawSkew <= DelegatedAuthDefaults.MAX_CLOCK_SKEW_SECONDS;
    const clockSkewSeconds = isValidSkew
      ? rawSkew
      : DelegatedAuthDefaults.CLOCK_SKEW_SECONDS;

    return verifyDelegatedJwt(token, {
      secret,
      expectedIssuer,
      expectedAudience,
      clockSkewSeconds,
      now,
    });
  }
}
