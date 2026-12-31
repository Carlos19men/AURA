import { randomBytes, timingSafeEqual } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { EnvKey } from '../../common/constants/app.constants.js';
import {
  GOOGLE_CALENDAR_DEFAULT_REDIRECT_URI,
  GOOGLE_CALENDAR_OAUTH_ACCESS_TYPE,
  GOOGLE_CALENDAR_OAUTH_AUTHORIZATION_URL,
  GOOGLE_CALENDAR_OAUTH_PROMPT,
  GOOGLE_CALENDAR_OAUTH_RESPONSE_TYPE,
  GOOGLE_CALENDAR_OAUTH_SCOPE,
  GOOGLE_CALENDAR_STATE_BYTES,
  GOOGLE_CALENDAR_STATE_TTL_MS,
} from '../g1-catalog.constants.js';

interface PendingOAuthState {
  userId: string;
  expiresAt: number;
}

/** Result of initiating a separate Google Calendar OAuth consent request. */
export interface GoogleCalendarConsentStart {
  authorizationUrl: string;
  state: string;
}

/**
 * Issues and consumes random single-use OAuth states bound to the authenticated session
 * for the separate Google Calendar consent flow.
 */
@Injectable()
export class GoogleCalendarOAuthStateService {
  private readonly pendingStates = new Map<string, PendingOAuthState>();
  private readonly clientId?: string;
  private readonly redirectUri: string;

  constructor(configService: ConfigService) {
    const rawClientId = configService.get<string>(EnvKey.GOOGLE_CALENDAR_CLIENT_ID)?.trim();
    this.clientId = rawClientId && rawClientId.length > 0 ? rawClientId : undefined;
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

  /** Returns true when Google Calendar OAuth client configuration is present. */
  isConfigured(): boolean {
    return this.clientId !== undefined;
  }

  /**
   * Creates a random single-use state bound to `userId` and returns the Google consent URL.
   * Returns `null` when GOOGLE_CALENDAR_CLIENT_ID is not configured.
   */
  startConsent(userId: string): GoogleCalendarConsentStart | null {
    if (!this.clientId) {
      return null;
    }

    this.pruneExpiredStates();
    const state = randomBytes(GOOGLE_CALENDAR_STATE_BYTES).toString('base64url');
    this.pendingStates.set(state, {
      userId,
      expiresAt: Date.now() + GOOGLE_CALENDAR_STATE_TTL_MS,
    });

    const params = new URLSearchParams({
      client_id: this.clientId,
      redirect_uri: this.redirectUri,
      response_type: GOOGLE_CALENDAR_OAUTH_RESPONSE_TYPE,
      scope: GOOGLE_CALENDAR_OAUTH_SCOPE,
      access_type: GOOGLE_CALENDAR_OAUTH_ACCESS_TYPE,
      prompt: GOOGLE_CALENDAR_OAUTH_PROMPT,
      state,
    });

    return {
      authorizationUrl: `${GOOGLE_CALENDAR_OAUTH_AUTHORIZATION_URL}?${params.toString()}`,
      state,
    };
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
