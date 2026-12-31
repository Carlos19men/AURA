import type {
  GoogleCalendarEventInput,
  GoogleTokenResponse,
} from '../../domain/google-calendar.types.js';

/** Injection token for the outbound Google Calendar HTTP client. */
export const GOOGLE_CALENDAR_CLIENT_PORT = Symbol('GOOGLE_CALENDAR_CLIENT_PORT');

/** Failure categories emitted by the Google Calendar HTTP client. */
export const GoogleCalendarClientErrorKind = {
  INVALID_GRANT: 'INVALID_GRANT',
  CALENDAR_NOT_FOUND: 'CALENDAR_NOT_FOUND',
  TIMEOUT: 'TIMEOUT',
  UNAVAILABLE: 'UNAVAILABLE',
} as const;

export type GoogleCalendarClientErrorKind =
  (typeof GoogleCalendarClientErrorKind)[keyof typeof GoogleCalendarClientErrorKind];

/** Typed error thrown by Google Calendar client adapters without secret data. */
export class GoogleCalendarClientError extends Error {
  constructor(
    public readonly kind: GoogleCalendarClientErrorKind,
    message: string,
  ) {
    super(message);
    this.name = 'GoogleCalendarClientError';
  }
}

/** Outbound port for Google OAuth2 and Calendar v3 operations. */
export interface GoogleCalendarClientPort {
  exchangeCode(
    code: string,
    redirectUri: string,
  ): Promise<GoogleTokenResponse>;

  refreshAccessToken(refreshToken: string): Promise<string>;

  revokeToken(token: string): Promise<void>;

  createCalendar(
    accessToken: string,
    summary: string,
    timeZone: string,
  ): Promise<string>;

  upsertEvent(
    accessToken: string,
    calendarId: string,
    event: GoogleCalendarEventInput,
  ): Promise<void>;

  deleteEvent(
    accessToken: string,
    calendarId: string,
    eventId: string,
  ): Promise<void>;
}
