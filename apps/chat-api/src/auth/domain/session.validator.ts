import { createHash } from 'node:crypto';
import { SESSION_TOKEN_HASH_ALGORITHM } from '../auth.constants.js';
import { SessionValidationResult, StoredSessionWithUser } from './session.types.js';

/** Computes the SHA-256 hex digest of an opaque session token. */
export function hashSessionToken(token: string): string {
  return createHash(SESSION_TOKEN_HASH_ALGORITHM).update(token).digest('hex');
}

/**
 * Validates whether a stored session is active at the given reference timestamp.
 * A session whose expiresAt is less than or equal to `now` is considered expired.
 */
export function validateSession(
  session: Pick<StoredSessionWithUser, 'expiresAt' | 'revokedAt'>,
  now: Date = new Date(),
): SessionValidationResult {
  if (session.revokedAt !== null) {
    return { ok: false, reason: 'revoked' };
  }

  if (session.expiresAt.getTime() <= now.getTime()) {
    return { ok: false, reason: 'expired' };
  }

  return { ok: true };
}
