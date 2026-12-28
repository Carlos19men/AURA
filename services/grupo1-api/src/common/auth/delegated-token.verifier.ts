import { createHmac, timingSafeEqual } from 'node:crypto';
import { BEARER_TOKEN_PATTERN } from '../constants/http.constants.js';
import {
  DelegatedAuthDefaults,
  DelegatedAudience,
  DelegatedTokenRejectReason,
  DelegatedUserRole,
} from './delegated-auth.constants.js';

const BASE64URL_SEGMENT_PATTERN = /^[A-Za-z0-9_-]+$/;
const SCOPE_SPLIT_PATTERN = /\s+/;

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

interface VerifiedJwtParts {
  header: Record<string, unknown>;
  payload: Record<string, unknown>;
}

interface ValidatedTemporalClaims {
  issuedAt: number;
  notBefore: number;
  expiresAt: number;
}

interface ValidatedIdentityClaims {
  subject: string;
  serviceId: string;
  role: DelegatedUserRole;
  scopes: string[];
  jti: string;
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
  if (!BASE64URL_SEGMENT_PATTERN.test(segment)) {
    return null;
  }

  try {
    const parsed: unknown = JSON.parse(
      Buffer.from(segment, 'base64url').toString('utf8'),
    );
    const isPlainObject =
      typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed);
    return isPlainObject ? (parsed as Record<string, unknown>) : null;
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
        .split(SCOPE_SPLIT_PATTERN)
        .map((scope) => scope.trim())
        .filter((scope) => scope.length > 0),
    ),
  ];

  return scopes.length > 0 ? scopes : null;
}

function parseAndVerifySignature(
  trimmedToken: string,
  trimmedSecret: string,
):
  | { ok: true; parts: VerifiedJwtParts }
  | { ok: false; reason: DelegatedTokenRejectReason } {
  const parts = trimmedToken.split(DelegatedAuthDefaults.JWT_SEGMENT_SEPARATOR);
  if (parts.length !== DelegatedAuthDefaults.JWT_SEGMENT_COUNT) {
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

  const isSupportedHeader =
    header.alg === DelegatedAuthDefaults.EXPECTED_ALG &&
    header.typ === DelegatedAuthDefaults.EXPECTED_TYP;
  if (!isSupportedHeader) {
    return { ok: false, reason: DelegatedTokenRejectReason.UNSUPPORTED_ALG };
  }

  if (!BASE64URL_SEGMENT_PATTERN.test(encodedSignature)) {
    return { ok: false, reason: DelegatedTokenRejectReason.INVALID_SIGNATURE };
  }

  const signingInput = `${encodedHeader}${DelegatedAuthDefaults.JWT_SEGMENT_SEPARATOR}${encodedPayload}`;
  const expectedSignature = createHmac(
    DelegatedAuthDefaults.HMAC_ALGORITHM,
    trimmedSecret,
  )
    .update(signingInput)
    .digest();

  const actualSignature = Buffer.from(encodedSignature, 'base64url');
  const hasValidSignature =
    actualSignature.length === expectedSignature.length &&
    timingSafeEqual(actualSignature, expectedSignature);
  if (!hasValidSignature) {
    return { ok: false, reason: DelegatedTokenRejectReason.INVALID_SIGNATURE };
  }

  const payload = decodeBase64UrlJson(encodedPayload);
  if (!payload) {
    return { ok: false, reason: DelegatedTokenRejectReason.MALFORMED_TOKEN };
  }

  return { ok: true, parts: { header, payload } };
}

function validateTemporalClaims(
  payload: Record<string, unknown>,
  options: VerifyDelegatedJwtOptions,
):
  | { ok: true; temporal: ValidatedTemporalClaims }
  | { ok: false; reason: DelegatedTokenRejectReason } {
  const nowSeconds = Math.floor(
    (options.now ?? new Date()).getTime() /
      DelegatedAuthDefaults.MILLISECONDS_PER_SECOND,
  );
  const clockSkewSeconds =
    options.clockSkewSeconds ?? DelegatedAuthDefaults.CLOCK_SKEW_SECONDS;

  const expiresAt = payload.exp;
  if (
    typeof expiresAt !== 'number' ||
    !Number.isFinite(expiresAt) ||
    nowSeconds > expiresAt + clockSkewSeconds
  ) {
    return { ok: false, reason: DelegatedTokenRejectReason.TOKEN_EXPIRED };
  }

  const issuedAt = payload.iat;
  if (typeof issuedAt !== 'number' || !Number.isFinite(issuedAt)) {
    return { ok: false, reason: DelegatedTokenRejectReason.MALFORMED_TOKEN };
  }

  const notBefore = payload.nbf ?? issuedAt;
  if (
    typeof notBefore !== 'number' ||
    !Number.isFinite(notBefore) ||
    nowSeconds + clockSkewSeconds < notBefore
  ) {
    return {
      ok: false,
      reason: DelegatedTokenRejectReason.TOKEN_NOT_YET_VALID,
    };
  }

  return {
    ok: true,
    temporal: {
      issuedAt,
      notBefore,
      expiresAt,
    },
  };
}

function validateIdentityClaims(
  payload: Record<string, unknown>,
):
  | { ok: true; claims: ValidatedIdentityClaims }
  | { ok: false; reason: DelegatedTokenRejectReason } {
  const rawSubject = payload.sub;
  if (
    typeof rawSubject !== 'string' ||
    rawSubject.trim().length === 0 ||
    rawSubject.trim().length > DelegatedAuthDefaults.MAX_SUBJECT_LENGTH
  ) {
    return { ok: false, reason: DelegatedTokenRejectReason.INVALID_SUBJECT };
  }

  const rawCaller = payload.azp;
  if (typeof rawCaller !== 'string' || rawCaller.trim().length === 0) {
    return { ok: false, reason: DelegatedTokenRejectReason.INVALID_CALLER };
  }

  const role = payload.role;
  if (role !== DelegatedUserRole.USER && role !== DelegatedUserRole.ADMIN) {
    return { ok: false, reason: DelegatedTokenRejectReason.INVALID_ROLE };
  }

  const scopes = parseScopesClaim(payload.scope);
  if (!scopes) {
    return { ok: false, reason: DelegatedTokenRejectReason.INVALID_SCOPES };
  }

  const rawJti = payload.jti;
  if (typeof rawJti !== 'string' || rawJti.trim().length === 0) {
    return { ok: false, reason: DelegatedTokenRejectReason.INVALID_JTI };
  }

  return {
    ok: true,
    claims: {
      subject: rawSubject.trim(),
      serviceId: rawCaller.trim(),
      role,
      scopes,
      jti: rawJti.trim(),
    },
  };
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

  const signatureCheck = parseAndVerifySignature(trimmedToken, trimmedSecret);
  if (!signatureCheck.ok) {
    return signatureCheck;
  }

  const { header, payload } = signatureCheck.parts;
  if (payload.iss !== options.expectedIssuer) {
    return { ok: false, reason: DelegatedTokenRejectReason.INVALID_ISSUER };
  }

  if (payload.aud !== options.expectedAudience) {
    return { ok: false, reason: DelegatedTokenRejectReason.INVALID_AUDIENCE };
  }

  const temporalCheck = validateTemporalClaims(payload, options);
  if (!temporalCheck.ok) {
    return temporalCheck;
  }

  const identityCheck = validateIdentityClaims(payload);
  if (!identityCheck.ok) {
    return identityCheck;
  }

  const keyId =
    typeof header.kid === 'string' && header.kid.trim().length > 0
      ? header.kid.trim()
      : undefined;

  return {
    ok: true,
    identity: {
      issuer: options.expectedIssuer,
      subject: identityCheck.claims.subject,
      audience: options.expectedAudience,
      serviceId: identityCheck.claims.serviceId,
      role: identityCheck.claims.role,
      scopes: identityCheck.claims.scopes,
      issuedAt: temporalCheck.temporal.issuedAt,
      notBefore: temporalCheck.temporal.notBefore,
      expiresAt: temporalCheck.temporal.expiresAt,
      jti: identityCheck.claims.jti,
      ...(keyId ? { keyId } : {}),
    },
  };
}
