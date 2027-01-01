import { createHash, randomBytes } from 'node:crypto';
import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import {
  buildAuthorizationUrl,
  buildClassGoogleEvent,
  buildDeadlineGoogleEvent,
  buildPlanEvaluationGoogleEvent,
} from '../domain/google-calendar.policy.js';
import type {
  GoogleCalendarAuthUrlData,
  GoogleCalendarEnvelope,
  GoogleCalendarEventInput,
  GoogleCalendarStatusData,
  GoogleCalendarSyncResultData,
} from '../domain/google-calendar.types.js';
import {
  DEFAULT_GOOGLE_REDIRECT_URI,
  GoogleCalendarConnectionStatus,
  GoogleCalendarDefaults,
  GoogleCalendarEnv,
  GoogleCalendarErrorDetail,
} from '../google-calendar.constants.js';
import { GoogleCalendarTokenCryptoService } from '../infrastructure/crypto/google-calendar-token-crypto.service.js';
import { SyncacademiaProblemException } from '../presentation/errors/syncacademia-problem.exception.js';
import { ErrorCode } from '../syncacademia.constants.js';
import {
  GOOGLE_CALENDAR_CLIENT_PORT,
  GoogleCalendarClientError,
  GoogleCalendarClientErrorKind,
  type GoogleCalendarClientPort,
} from './ports/google-calendar-client.port.js';
import {
  GOOGLE_CALENDAR_REPOSITORY_PORT,
  type GoogleCalendarRepositoryPort,
} from './ports/google-calendar-repository.port.js';

interface StoredOAuthState {
  ownerExternalId: string;
  expiresAt: number;
}

const SYNC_ENTRY_SEPARATOR = '@';

/** What was written for an event: its id plus a fingerprint of its content. */
function toSyncEntry(event: GoogleCalendarEventInput): string {
  const hash = createHash('sha1').update(JSON.stringify(event)).digest('hex');
  return `${event.id}${SYNC_ENTRY_SEPARATOR}${hash}`;
}

/**
 * Application service managing separate Google Calendar OAuth consent,
 * encrypted refresh token storage, and idempotent sync to the AURA calendar.
 */
@Injectable()
export class GoogleCalendarService {
  private readonly pendingStates = new Map<string, StoredOAuthState>();

  constructor(
    @Inject(GOOGLE_CALENDAR_REPOSITORY_PORT)
    private readonly repository: GoogleCalendarRepositoryPort,
    @Inject(GOOGLE_CALENDAR_CLIENT_PORT)
    private readonly client: GoogleCalendarClientPort,
    private readonly crypto: GoogleCalendarTokenCryptoService,
  ) {}

  /** Returns true when client credentials and encryption key are configured. */
  isConfigured(): boolean {
    const clientId = process.env[GoogleCalendarEnv.CLIENT_ID]?.trim();
    const clientSecret = process.env[GoogleCalendarEnv.CLIENT_SECRET]?.trim();
    return Boolean(clientId && clientSecret && this.crypto.isConfigured());
  }

  /** Builds a Google OAuth consent URL with a single-use session-bound state. */
  getAuthorizationUrl(
    ownerExternalId: string,
    requestId: string,
  ): GoogleCalendarEnvelope<GoogleCalendarAuthUrlData> {
    this.assertAvailable();
    this.pruneExpiredStates();

    const state = randomBytes(GoogleCalendarDefaults.STATE_BYTES).toString(
      'base64url',
    );
    const expiresAtMs = Date.now() + GoogleCalendarDefaults.STATE_TTL_MS;
    this.pendingStates.set(state, {
      ownerExternalId,
      expiresAt: expiresAtMs,
    });

    const clientId = process.env[GoogleCalendarEnv.CLIENT_ID]!.trim();
    const redirectUri = this.resolveRedirectUri();
    const authorizationUrl = buildAuthorizationUrl({
      clientId,
      redirectUri,
      state,
    });

    return this.wrap(
      {
        authorizationUrl,
        state,
        expiresAt: new Date(expiresAtMs).toISOString(),
      },
      requestId,
    );
  }

  /** Returns the current Google Calendar connection status without any tokens. */
  async getStatus(
    ownerExternalId: string,
    requestId: string,
  ): Promise<GoogleCalendarEnvelope<GoogleCalendarStatusData>> {
    if (!this.isConfigured()) {
      return this.wrap(
        {
          status: GoogleCalendarConnectionStatus.UNAVAILABLE,
          calendarId: null,
          needsReconnection: false,
          lastSyncedAt: null,
          lastSyncError: null,
        },
        requestId,
      );
    }

    const connection = await this.repository.findConnectionByOwner(
      ownerExternalId,
    );
    if (!connection) {
      return this.wrap(
        {
          status: GoogleCalendarConnectionStatus.DISCONNECTED,
          calendarId: null,
          needsReconnection: false,
          lastSyncedAt: null,
          lastSyncError: null,
        },
        requestId,
      );
    }

    const status = connection.needsReconnection
      ? GoogleCalendarConnectionStatus.NEEDS_RECONNECTION
      : GoogleCalendarConnectionStatus.CONNECTED;

    return this.wrap(
      {
        status,
        calendarId: connection.calendarId,
        needsReconnection: connection.needsReconnection,
        lastSyncedAt: connection.lastSyncedAt
          ? connection.lastSyncedAt.toISOString()
          : null,
        lastSyncError: connection.lastSyncError,
      },
      requestId,
    );
  }

  /** Exchanges an authorization code and stores the encrypted refresh token. */
  async connect(
    ownerExternalId: string,
    input: { code: string; redirectUri: string; state: string },
    requestId: string,
  ): Promise<GoogleCalendarEnvelope<GoogleCalendarStatusData>> {
    this.assertAvailable();
    this.consumeState(ownerExternalId, input.state);

    const code = input.code.trim();
    const redirectUri = input.redirectUri.trim();
    if (!code) {
      throw new SyncacademiaProblemException({
        status: HttpStatus.BAD_REQUEST,
        code: ErrorCode.BAD_REQUEST,
        detail: GoogleCalendarErrorDetail.EMPTY_CODE,
      });
    }
    if (!redirectUri) {
      throw new SyncacademiaProblemException({
        status: HttpStatus.BAD_REQUEST,
        code: ErrorCode.BAD_REQUEST,
        detail: GoogleCalendarErrorDetail.EMPTY_REDIRECT_URI,
      });
    }

    let tokens;
    try {
      tokens = await this.client.exchangeCode(code, redirectUri);
    } catch (error) {
      this.rethrowGoogleError(error);
    }

    if (!tokens.refreshToken) {
      throw new SyncacademiaProblemException({
        status: HttpStatus.BAD_REQUEST,
        code: ErrorCode.BAD_REQUEST,
        detail: GoogleCalendarErrorDetail.MISSING_REFRESH_TOKEN,
      });
    }

    const encryptedRefreshToken = this.crypto.encrypt(tokens.refreshToken);
    const saved = await this.repository.upsertConnection({
      ownerExternalId,
      encryptedRefreshToken,
    });

    return this.wrap(
      {
        status: GoogleCalendarConnectionStatus.CONNECTED,
        calendarId: saved.calendarId,
        needsReconnection: false,
        lastSyncedAt: saved.lastSyncedAt
          ? saved.lastSyncedAt.toISOString()
          : null,
        lastSyncError: null,
      },
      requestId,
    );
  }

  /** Revokes the refresh token at Google (best effort) and deletes connection. */
  async disconnect(
    ownerExternalId: string,
    requestId: string,
  ): Promise<GoogleCalendarEnvelope<GoogleCalendarStatusData>> {
    const existing = await this.repository.findConnectionByOwner(
      ownerExternalId,
    );
    if (existing && this.crypto.isConfigured()) {
      try {
        const refreshToken = this.crypto.decrypt(
          existing.encryptedRefreshToken,
        );
        await this.client.revokeToken(refreshToken);
      } catch {
        // Best-effort revocation; local deletion must always succeed.
      }
    }

    await this.repository.deleteConnectionByOwner(ownerExternalId);
    const status = this.isConfigured()
      ? GoogleCalendarConnectionStatus.DISCONNECTED
      : GoogleCalendarConnectionStatus.UNAVAILABLE;

    return this.wrap(
      {
        status,
        calendarId: null,
        needsReconnection: false,
        lastSyncedAt: null,
        lastSyncError: null,
      },
      requestId,
    );
  }

  /** Syncs confirmed classes and Canvas deadlines into the AURA calendar. */
  async sync(
    ownerExternalId: string,
    requestId: string,
  ): Promise<GoogleCalendarEnvelope<GoogleCalendarSyncResultData>> {
    this.assertAvailable();
    const connection = await this.repository.findConnectionByOwner(
      ownerExternalId,
    );
    if (!connection) {
      throw new SyncacademiaProblemException({
        status: HttpStatus.NOT_FOUND,
        code: ErrorCode.RESOURCE_NOT_FOUND,
        detail: GoogleCalendarErrorDetail.NOT_CONNECTED,
      });
    }

    let accessToken: string;
    try {
      const refreshToken = this.crypto.decrypt(
        connection.encryptedRefreshToken,
      );
      accessToken = await this.client.refreshAccessToken(refreshToken);
    } catch (error) {
      if (this.isInvalidGrant(error)) {
        await this.repository.markNeedsReconnection(
          ownerExternalId,
          GoogleCalendarDefaults.INVALID_GRANT_ERROR,
        );
      } else {
        await this.repository.recordSyncError(
          ownerExternalId,
          ErrorCode.DEPENDENCY_UNAVAILABLE,
        );
      }
      this.rethrowGoogleError(error);
    }

    const events = await this.buildDesiredEvents(ownerExternalId);
    let calendarId = connection.calendarId;
    let recreatedCalendar = false;

    try {
      if (!calendarId) {
        calendarId = await this.client.createCalendar(
          accessToken,
          GoogleCalendarDefaults.CALENDAR_SUMMARY,
          GoogleCalendarDefaults.TIME_ZONE,
        );
        recreatedCalendar = true;
      }

      const deletedEvents = await this.pushEvents(
        accessToken,
        calendarId,
        events,
        connection.syncedEventIds,
      );
      return await this.finalizeSync(
        ownerExternalId,
        calendarId,
        events,
        deletedEvents,
        recreatedCalendar,
        requestId,
      );
    } catch (error) {
      if (this.isCalendarNotFound(error)) {
        const newCalendarId = await this.client.createCalendar(
          accessToken,
          GoogleCalendarDefaults.CALENDAR_SUMMARY,
          GoogleCalendarDefaults.TIME_ZONE,
        );
        await this.pushEvents(accessToken, newCalendarId, events, []);
        return this.finalizeSync(
          ownerExternalId,
          newCalendarId,
          events,
          0,
          true,
          requestId,
        );
      }
      await this.repository.recordSyncError(
        ownerExternalId,
        ErrorCode.DEPENDENCY_UNAVAILABLE,
      );
      this.rethrowGoogleError(error);
    }
  }

  private async buildDesiredEvents(
    ownerExternalId: string,
  ): Promise<GoogleCalendarEventInput[]> {
    const [classes, deadlines, planEvaluations, nonTeachingDates] =
      await Promise.all([
        this.repository.findActiveConfirmedClasses(ownerExternalId),
        this.repository.findCanvasDeadlines(ownerExternalId),
        this.repository.findPlanEvaluations(ownerExternalId),
        this.repository.findNonTeachingDates(),
      ]);

    return [
      ...classes.map((cls) => buildClassGoogleEvent(cls, nonTeachingDates)),
      ...deadlines.map((item) => buildDeadlineGoogleEvent(item)),
      ...planEvaluations.map((item) => buildPlanEvaluationGoogleEvent(item)),
    ];
  }

  private async pushEvents(
    accessToken: string,
    calendarId: string,
    events: GoogleCalendarEventInput[],
    previousEntries: string[],
  ): Promise<number> {
    const desiredIds = new Set(events.map((event) => event.id));
    const written = new Set(previousEntries);
    // Only changes are written. The first event always is, so a deleted calendar is noticed.
    // ponytail: an event edited by hand in Google is not restored until it changes here.
    const pending = events.filter(
      (event, index) => index === 0 || !written.has(toSyncEntry(event)),
    );
    const size = GoogleCalendarDefaults.PUSH_CONCURRENCY;
    for (let start = 0; start < pending.length; start += size) {
      await Promise.all(
        pending
          .slice(start, start + size)
          .map((event) => this.client.upsertEvent(accessToken, calendarId, event)),
      );
    }

    const removedIds = previousEntries
      .map((entry) => entry.split(SYNC_ENTRY_SEPARATOR)[0])
      .filter((id) => !desiredIds.has(id));
    for (const eventId of removedIds) {
      await this.client.deleteEvent(accessToken, calendarId, eventId);
    }
    return removedIds.length;
  }

  private async finalizeSync(
    ownerExternalId: string,
    calendarId: string,
    events: GoogleCalendarEventInput[],
    deletedEvents: number,
    recreatedCalendar: boolean,
    requestId: string,
  ): Promise<GoogleCalendarEnvelope<GoogleCalendarSyncResultData>> {
    const syncedAt = new Date();
    const syncedEventIds = events.map(toSyncEntry);
    await this.repository.recordSyncSuccess({
      ownerExternalId,
      calendarId,
      syncedEventIds,
      syncedAt,
    });

    return this.wrap(
      {
        status: GoogleCalendarConnectionStatus.CONNECTED,
        calendarId,
        upsertedEvents: events.length,
        deletedEvents,
        recreatedCalendar,
        syncedAt: syncedAt.toISOString(),
      },
      requestId,
    );
  }

  private consumeState(ownerExternalId: string, state: string): void {
    const stored = this.pendingStates.get(state);
    this.pendingStates.delete(state);
    if (
      !stored ||
      stored.ownerExternalId !== ownerExternalId ||
      stored.expiresAt < Date.now()
    ) {
      throw new SyncacademiaProblemException({
        status: HttpStatus.BAD_REQUEST,
        code: ErrorCode.BAD_REQUEST,
        detail: GoogleCalendarErrorDetail.INVALID_STATE,
      });
    }
  }

  private pruneExpiredStates(): void {
    const now = Date.now();
    for (const [state, entry] of this.pendingStates.entries()) {
      if (entry.expiresAt < now) {
        this.pendingStates.delete(state);
      }
    }
  }

  private resolveRedirectUri(): string {
    const raw = process.env[GoogleCalendarEnv.REDIRECT_URI]?.trim();
    return raw && raw.length > 0 ? raw : DEFAULT_GOOGLE_REDIRECT_URI;
  }

  private assertAvailable(): void {
    if (!this.isConfigured()) {
      throw new SyncacademiaProblemException({
        status: HttpStatus.SERVICE_UNAVAILABLE,
        code: ErrorCode.DEPENDENCY_UNAVAILABLE,
        detail: GoogleCalendarErrorDetail.UNAVAILABLE,
      });
    }
  }

  private isInvalidGrant(error: unknown): boolean {
    return (
      error instanceof GoogleCalendarClientError &&
      error.kind === GoogleCalendarClientErrorKind.INVALID_GRANT
    );
  }

  private isCalendarNotFound(error: unknown): boolean {
    return (
      error instanceof GoogleCalendarClientError &&
      error.kind === GoogleCalendarClientErrorKind.CALENDAR_NOT_FOUND
    );
  }

  private rethrowGoogleError(error: unknown): never {
    if (this.isInvalidGrant(error)) {
      throw new SyncacademiaProblemException({
        status: HttpStatus.UNAUTHORIZED,
        code: ErrorCode.AUTHENTICATION_REQUIRED,
        detail: GoogleCalendarErrorDetail.INVALID_GRANT,
      });
    }
    if (
      error instanceof GoogleCalendarClientError &&
      error.kind === GoogleCalendarClientErrorKind.TIMEOUT
    ) {
      throw new SyncacademiaProblemException({
        status: HttpStatus.GATEWAY_TIMEOUT,
        code: ErrorCode.PROCESSING_DEADLINE_EXCEEDED,
        detail: GoogleCalendarErrorDetail.UPSTREAM_TIMEOUT,
      });
    }
    throw new SyncacademiaProblemException({
      status: HttpStatus.SERVICE_UNAVAILABLE,
      code: ErrorCode.DEPENDENCY_UNAVAILABLE,
      detail: GoogleCalendarErrorDetail.UPSTREAM_UNAVAILABLE,
    });
  }

  private wrap<T>(data: T, requestId: string): GoogleCalendarEnvelope<T> {
    return {
      data,
      meta: {
        requestId,
        generatedAt: new Date().toISOString(),
      },
    };
  }
}
