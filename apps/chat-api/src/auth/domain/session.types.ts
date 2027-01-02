import { ChatUserRole } from '../../conversations/conversations.constants.js';

/** Authenticated user information attached to a verified request. */
export interface AuthenticatedUser {
  userId: string;
  role: ChatUserRole;
  email: string;
  displayName: string | null;
}

/** Public session summary returned by GET /auth/session. */
export interface SessionSummary {
  userId: string;
  role: ChatUserRole;
  email: string;
  displayName: string | null;
}

/** Stored session record joined with its owning user summary. */
export interface StoredSessionWithUser {
  id: string;
  userId: string;
  tokenHash: string;
  expiresAt: Date;
  revokedAt: Date | null;
  createdAt: Date;
  user: {
    id: string;
    email: string;
    displayName: string | null;
    role: ChatUserRole;
  };
}

/** Input required to persist a new hashed session token. */
export interface CreateSessionInput {
  userId: string;
  tokenHash: string;
  expiresAt: Date;
}

/** Reason why a session cannot be accepted. */
export type SessionInvalidReason = 'revoked' | 'expired';

/** Discriminated result of validating a stored session at a given instant. */
export type SessionValidationResult = { ok: true } | { ok: false; reason: SessionInvalidReason };
