import { createHmac, timingSafeEqual } from 'node:crypto';
import type { ServiceId } from './operations.js';

const MAX_LIFETIME_SECONDS = 300;
const CLOCK_SKEW_SECONDS = 5;

export interface Actor {
  subject: string;
  role: 'USER' | 'ADMIN';
  permissions: ReadonlySet<string>;
}

export interface TokenSettings {
  secret: string;
  issuer: string;
}

// The platform does not issue a coordination role yet, so both elevated permissions require ADMIN.
const requiresAdmin = (permission: string) => /:(admin|coordination)$/.test(permission);

function parseJson(segment: string): Record<string, unknown> | null {
  try {
    const value: unknown = JSON.parse(Buffer.from(segment, 'base64url').toString('utf8'));
    return typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

const isIdentifier = (value: unknown): value is string => typeof value === 'string' && /^\S{1,128}$/.test(value) && !value.includes('\0');

/** Verifies the delegated credential proposed in CHAT-09. Returns null for any defect, without saying which. */
export function verifyDelegatedToken(token: string, audience: ServiceId, settings: TokenSettings, now: Date): Actor | null {
  const [encodedHeader, encodedClaims, signature, ...rest] = token.split('.');
  if (!encodedHeader || !encodedClaims || !signature || rest.length > 0) return null;

  const expected = createHmac('sha256', settings.secret).update(`${encodedHeader}.${encodedClaims}`).digest();
  const received = Buffer.from(signature, 'base64url');
  if (received.length !== expected.length || !timingSafeEqual(received, expected)) return null;

  const header = parseJson(encodedHeader);
  const claims = parseJson(encodedClaims);
  if (!header || !claims || header.alg !== 'HS256' || header.typ !== 'JWT' || 'crit' in header) return null;

  const { iss, aud, azp, sub, jti, role, scope, iat, nbf = iat, exp } = claims;
  if (iss !== settings.issuer || azp !== settings.issuer || aud !== audience) return null;
  if (!isIdentifier(sub) || !isIdentifier(jti) || (role !== 'USER' && role !== 'ADMIN') || typeof scope !== 'string') return null;
  if (typeof iat !== 'number' || typeof nbf !== 'number' || typeof exp !== 'number') return null;

  const seconds = now.getTime() / 1000;
  if (iat > seconds + CLOCK_SKEW_SECONDS || nbf > seconds + CLOCK_SKEW_SECONDS || exp <= seconds - CLOCK_SKEW_SECONDS) return null;
  if (exp <= iat || exp - iat > MAX_LIFETIME_SECONDS) return null;

  const permissions = scope.split(' ').filter((permission) => permission && (role === 'ADMIN' || !requiresAdmin(permission)));
  return { subject: sub, role, permissions: new Set(permissions) };
}
