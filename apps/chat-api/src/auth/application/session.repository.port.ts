import { CreateSessionInput, StoredSessionWithUser } from '../domain/session.types.js';

/** Persistence port for AURA user sessions. */
export interface SessionRepositoryPort {
  /** Persists a new session using the SHA-256 hash of its opaque token. */
  createSession(input: CreateSessionInput): Promise<StoredSessionWithUser>;

  /** Finds a session and its associated user by the SHA-256 token hash. */
  findByTokenHash(tokenHash: string): Promise<StoredSessionWithUser | null>;

  /** Revokes an active session matching the given SHA-256 token hash. */
  revokeByTokenHash(tokenHash: string, revokedAt: Date): Promise<void>;
}
