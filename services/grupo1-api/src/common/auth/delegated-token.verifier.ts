import { createHmac, timingSafeEqual } from 'node:crypto';
import { BEARER_TOKEN_PATTERN } from '../constants/http.constants.js';
import {
  DelegatedAuthDefaults,
  DelegatedAudience,
  DelegatedTokenRejectReason,
  DelegatedUserRole,
} from './delegated-auth.constants.js';

/** Verified claims extracted from a valid delegated JWT. */
export interface VerifiedDelegatedIdentity {
  issuer: string;
  subject: string;
  audience: DelegatedAudience;
  serviceId: string;
  role: DelegatedUserRole;
  scopes: string[];
  issuedAt: number;
  notBefore: number;
  expiresAt: number;
  jti: string;
  keyId?: string;
}

/** Discriminated result of verifying a delegated JWT. */
export type DelegatedJwtVerificationResult =
  | { ok: true; identity: VerifiedDelegatedIdentity }
  | { ok: false; reason: DelegatedTokenRejectReason };

/** Parameters required to verify a compact HS256 delegated JWT. */
export interface VerifyDelegatedJwtOptions {
  secret: string;
  expectedIssuer: string;
  expectedAudience: DelegatedAudience;
  clockSkewSeconds?: number;
  now?: Date;
}

/** Extracts the raw Bearer token from an Authorization header value, if present. */
export function extractBearerTokenFromHeader(
  authorizationHeader?: string | string[],
): string | null {
  const raw = Array.isArray(authorizationHeader)
    ? authorizationHeader[0]
    : authorizationHeader;
  if (typeof raw !== 'string') {
    return null;
  }

  const match = BEARER_TOKEN_PATTERN.exec(raw.trim());
  if (!match || !match[1]) {
    return null;
  }

  const token = match[1].trim();
  return token.length > 0 ? token : null;
}

function decodeBase64UrlJson(segment: string): Record<string, unknown> | null {
  if (!/^[A-Za-z0-9_-]+$/.test(segment)) {
    return null;
  }

  try {
    const parsed: unknown = JSON.parse(
      Buffer.from(segment, 'base64url').toString('utf8'),
    );
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
      return null;
    }
    return parsed as Record<string, unknown>;
  } catch {
    return null;
  }
}

function parseScopesClaim(rawScope: unknown): string[] | null {
  if (typeof rawScope !== 'string') {
    return null;
  }

  const scopes = [
    ...new Set(
      rawScope
        .split(/\s+/)
        .map((scope) => scope.trim())
        .filter((scope) => scope.length > 0),
    ),
  ];

  return scopes.length > 0 ? scopes : null;
}

/**
 * Cryptographically verifies a compact HS256 JWT issued by `chat-api` for a
 * specific Grupo 1 target audience.
 */
export function verifyDelegatedJwt(
  token: string,
  options: VerifyDelegatedJwtOptions,
): DelegatedJwtVerificationResult {
  const trimmedSecret = options.secret.trim();
  if (trimmedSecret.length < DelegatedAuthDefaults.MIN_SECRET_LENGTH) {
    return {
      ok: false,
      reason: DelegatedTokenRejectReason.VERIFIER_NOT_CONFIGURED,
    };
  }

  const trimmedToken = token.trim();
  if (trimmedToken.length === 0) {
    return { ok: false, reason: DelegatedTokenRejectReason.MISSING_TOKEN };
  }

  const parts = trimmedToken.split('.');
  if (parts.length !== 3) {
    return { ok: false, reason: DelegatedTokenRejectReason.MALFORMED_TOKEN };
  }

  const [encodedHeader, encodedPayload, encodedSignature] = parts;
  if (!encodedHeader || !encodedPayload || !encodedSignature) {
    return { ok: false, reason: DelegatedTokenRejectReason.MALFORMED_TOKEN };
  }

  const header = decodeBase64UrlJson(encodedHeader);
  if (!header) {
    return { ok: false, reason: DelegatedTokenRejectReason.MALFORMED_TOKEN };
  }

  if (
    header.alg !== DelegatedAuthDefaults.EXPECTED_ALG ||
    header.typ !== DelegatedAuthDefaults.EXPECTED_TYP
  ) {
    return { ok: false, reason: DelegatedTokenRejectReason.UNSUPPORTED_ALG };
  }

  const signingInput = `${encodedHeader}.${encodedPayload}`;
  const expectedSignature = createHmac('sha256', trimmedSecret)
    .update(signingInput)
    .digest();

  let actualSignature: Buffer;
  try {
    actualSignature = Buffer.from(encodedSignature, 'base64url');
  } catch {
    return { ok: false, reason: DelegatedTokenRejectReason.INVALID_SIGNATURE };
  }

  if (
    actualSignature.length !== expectedSignature.length ||
    !timingSafeEqual(actualSignature, expectedSignature)
  ) {
    return { ok: false, reason: DelegatedTokenRejectReason.INVALID_SIGNATURE };
  }

  const payload = decodeBase64UrlJson(encodedPayload);
  if (!payload) {
    return { ok: false, reason: DelegatedTokenRejectReason.MALFORMED_TOKEN };
  }

  if (payload.iss !== options.expectedIssuer) {
    return { ok: false, reason: DelegatedTokenRejectReason.INVALID_ISSUER };
  }

  if (payload.aud !== options.expectedAudience) {
    return { ok: false, reason: DelegatedTokenRejectReason.INVALID_AUDIENCE };
  }

  const nowSeconds = Math.floor((options.now ?? new Date()).getTime() / 1000);
  const clockSkewSeconds =
    options.clockSkewSeconds ?? DelegatedAuthDefaults.CLOCK_SKEW_SECONDS;

  if (
    typeof payload.exp !== 'number' ||
    !Number.isFinite(payload.exp) ||
    nowSeconds > payload.exp + clockSkewSeconds
  ) {
    return { ok: false, reason: DelegatedTokenRejectReason.TOKEN_EXPIRED };
  }

  const iat = payload.iat;
  if (typeof iat !== 'number' || !Number.isFinite(iat)) {
    return { ok: false, reason: DelegatedTokenRejectReason.MALFORMED_TOKEN };
  }

  const nbf = payload.nbf ?? iat;
  if (
    typeof nbf !== 'number' ||
    !Number.isFinite(nbf) ||
    nowSeconds + clockSkewSeconds < nbf
  ) {
    return {
      ok: false,
      reason: DelegatedTokenRejectReason.TOKEN_NOT_YET_VALID,
    };
  }

  if (
    typeof payload.sub !== 'string' ||
    payload.sub.trim().length === 0 ||
    payload.sub.trim().length > DelegatedAuthDefaults.MAX_SUBJECT_LENGTH
  ) {
    return { ok: false, reason: DelegatedTokenRejectReason.INVALID_SUBJECT };
  }

  if (typeof payload.azp !== 'string' || payload.azp.trim().length === 0) {
    return { ok: false, reason: DelegatedTokenRejectReason.INVALID_CALLER };
  }

  if (
    payload.role !== DelegatedUserRole.USER &&
    payload.role !== DelegatedUserRole.ADMIN
  ) {
    return { ok: false, reason: DelegatedTokenRejectReason.INVALID_ROLE };
  }

  const scopes = parseScopesClaim(payload.scope);
  if (!scopes) {
    return { ok: false, reason: DelegatedTokenRejectReason.INVALID_SCOPES };
  }

  if (typeof payload.jti !== 'string' || payload.jti.trim().length === 0) {
    return { ok: false, reason: DelegatedTokenRejectReason.INVALID_JTI };
  }

  const keyId =
    typeof header.kid === 'string' && header.kid.trim().length > 0
      ? header.kid.trim()
      : undefined;

  return {
    ok: true,
    identity: {
      issuer: options.expectedIssuer,
      subject: payload.sub.trim(),
      audience: options.expectedAudience,
      serviceId: payload.azp.trim(),
      role: payload.role,
      scopes,
      issuedAt: iat,
      notBefore: nbf,
      expiresAt: payload.exp,
      jti: payload.jti.trim(),
      ...(keyId ? { keyId } : {}),
    },
  };
}
