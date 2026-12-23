import { randomBytes } from 'node:crypto';
import { Inject, Injectable, UnauthorizedException } from '@nestjs/common';
import {
  AuthErrorBody,
  ERROR_MESSAGES,
  ErrorCode,
  SESSION_LIFETIME_MS,
  SESSION_REPOSITORY,
  SESSION_TOKEN_BYTES_LENGTH,
} from '../auth.constants.js';
import { AuthenticatedUser } from '../domain/session.types.js';
import { hashSessionToken, validateSession } from '../domain/session.validator.js';
import type { SessionRepositoryPort } from './session.repository.port.js';

/** Newly issued opaque session token and its expiration timestamp. */
export interface IssuedSession {
  token: string;
  expiresAt: Date;
}

function buildAuthError(code: ErrorCode): AuthErrorBody {
  return {
    code,
    message: ERROR_MESSAGES[code],
  };
}

/** Application use case managing opaque AURA sessions, validation, and revocation. */
@Injectable()
export class SessionUseCase {
  constructor(
    @Inject(SESSION_REPOSITORY)
    private readonly sessionRepository: SessionRepositoryPort,
  ) {}

  /** Issues a new opaque session token, stores only its SHA-256 hash, and returns the token. */
  async createSession(userId: string): Promise<IssuedSession> {
    const token = randomBytes(SESSION_TOKEN_BYTES_LENGTH).toString('base64url');
    const tokenHash = hashSessionToken(token);
    const expiresAt = new Date(Date.now() + SESSION_LIFETIME_MS);

    await this.sessionRepository.createSession({
      userId,
      tokenHash,
      expiresAt,
    });

    return { token, expiresAt };
  }

  /** Validates an opaque session token and returns the owning user when active. */
  async resolveSessionUser(token: string | undefined): Promise<AuthenticatedUser> {
    if (!token) {
      throw new UnauthorizedException(buildAuthError(ErrorCode.SESSION_REQUIRED));
    }

    const tokenHash = hashSessionToken(token);
    const session = await this.sessionRepository.findByTokenHash(tokenHash);

    if (!session) {
      throw new UnauthorizedException(buildAuthError(ErrorCode.SESSION_INVALID));
    }

    const validation = validateSession(session);
    if (!validation.ok) {
      const errorCode =
        validation.reason === 'revoked' ? ErrorCode.SESSION_REVOKED : ErrorCode.SESSION_EXPIRED;
      throw new UnauthorizedException(buildAuthError(errorCode));
    }

    return {
      userId: session.user.id,
      role: session.user.role,
      email: session.user.email,
      displayName: session.user.displayName,
    };
  }

  /** Revokes the session associated with the provided opaque token, if present. */
  async revokeSession(token: string | undefined): Promise<void> {
    if (!token) {
      return;
    }

    const tokenHash = hashSessionToken(token);
    await this.sessionRepository.revokeByTokenHash(tokenHash, new Date());
  }
}
