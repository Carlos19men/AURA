import { timingSafeEqual } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { EnvKey } from '../../common/constants/app.constants.js';
import {
  GOOGLE_CALENDAR_DEFAULT_REDIRECT_URI,
  GOOGLE_CALENDAR_STATE_TTL_MS,
} from '../g1-catalog.constants.js';

interface PendingOAuthState {
  userId: string;
  expiresAt: number;
}

/**
 * Tracks single-use OAuth states issued by grupo1-api and bound to the authenticated session
 * for the separate Google Calendar consent flow.
 */
@Injectable()
export class GoogleCalendarOAuthStateService {
  private readonly pendingStates = new Map<string, PendingOAuthState>();
  private readonly redirectUri: string;

  constructor(configService: ConfigService) {
    const rawRedirectUri = configService.get<string>(EnvKey.GOOGLE_CALENDAR_REDIRECT_URI)?.trim();
    this.redirectUri =
      rawRedirectUri && rawRedirectUri.length > 0
        ? rawRedirectUri
        : GOOGLE_CALENDAR_DEFAULT_REDIRECT_URI;
  }

  /** Returns the configured OAuth redirect URI for Google Calendar callbacks. */
  getRedirectUri(): string {
    return this.redirectUri;
  }

  /**
   * Registers a single-use state issued by grupo1-api bound to `userId`.
   * Uses `expiresAt` when valid, otherwise falls back to the default TTL.
   */
  registerState(userId: string, state: string, expiresAt?: string): void {
    this.pruneExpiredStates();
    const parsedExpiresAt = expiresAt ? Date.parse(expiresAt) : Number.NaN;
    const expiryMs =
      !Number.isNaN(parsedExpiresAt) && parsedExpiresAt > Date.now()
        ? parsedExpiresAt
        : Date.now() + GOOGLE_CALENDAR_STATE_TTL_MS;
    this.pendingStates.set(state, { userId, expiresAt: expiryMs });
  }

  /**
   * Validates and atomically consumes a single-use OAuth state bound to `userId`.
   * Rejects missing, expired, reused, cookie-mismatched, or cross-session states.
   */
  consumeState(
    queryState: string | undefined,
    cookieState: string | undefined,
    userId: string,
  ): boolean {
    this.pruneExpiredStates();
    if (!queryState || !cookieState || !this.safeEquals(queryState, cookieState)) {
      return false;
    }

    const entry = this.pendingStates.get(queryState);
    if (!entry) {
      return false;
    }

    this.pendingStates.delete(queryState);
    if (entry.expiresAt <= Date.now()) {
      return false;
    }

    return entry.userId === userId;
  }

  private safeEquals(left: string, right: string): boolean {
    const leftBuffer = Buffer.from(left, 'utf8');
    const rightBuffer = Buffer.from(right, 'utf8');
    if (leftBuffer.length !== rightBuffer.length) {
      return false;
    }
    return timingSafeEqual(leftBuffer, rightBuffer);
  }

  private pruneExpiredStates(): void {
    const now = Date.now();
    for (const [key, value] of this.pendingStates.entries()) {
      if (value.expiresAt <= now) {
        this.pendingStates.delete(key);
      }
    }
  }
}
