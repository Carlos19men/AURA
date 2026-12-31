import type { GoogleCalendarConnectionStatus } from '../google-calendar.constants.js';

/** Response envelope matching SyncAcademia API conventions. */
export interface GoogleCalendarEnvelope<T> {
  data: T;
  meta: {
    requestId: string;
    generatedAt: string;
  };
}

/** OAuth authorization URL payload returned to start consent. */
export interface GoogleCalendarAuthUrlData {
  authorizationUrl: string;
  state: string;
  expiresAt: string;
}

/** Public Google Calendar connection status (never exposes tokens). */
export interface GoogleCalendarStatusData {
  status: GoogleCalendarConnectionStatus;
  calendarId: string | null;
  needsReconnection: boolean;
  lastSyncedAt: string | null;
  lastSyncError: string | null;
}

/** Public result payload returned after a Google Calendar sync run. */
export interface GoogleCalendarSyncResultData {
  status: GoogleCalendarConnectionStatus;
  calendarId: string;
  upsertedEvents: number;
  deletedEvents: number;
  recreatedCalendar: boolean;
  syncedAt: string;
}

/** Persisted Google Calendar connection row. */
export interface PersistedGoogleCalendarConnection {
  id: string;
  ownerExternalId: string;
  encryptedRefreshToken: string;
  calendarId: string | null;
  needsReconnection: boolean;
  lastSyncedAt: Date | null;
  lastSyncError: string | null;
  syncedEventIds: string[];
  createdAt: Date;
  updatedAt: Date;
}

/** Google OAuth token exchange response. */
export interface GoogleTokenResponse {
  accessToken: string;
  refreshToken: string | null;
}

/** Event time boundary sent to Google Calendar API (timed or all-day). */
export type GoogleCalendarEventTime =
  | { dateTime: string; timeZone: string }
  | { date: string };

/** Event payload sent to Google Calendar API. */
export interface GoogleCalendarEventInput {
  id: string;
  summary: string;
  description: string | null;
  location: string | null;
  start: GoogleCalendarEventTime;
  end: GoogleCalendarEventTime;
  recurrence?: string[];
}

/** Confirmed class row used to construct recurring Google Calendar events. */
export interface SyncableAcademicClass {
  id: string;
  title: string;
  dayOfWeek: number;
  startLocalTime: string;
  endLocalTime: string;
  timeZone: string;
  startsOn: Date;
  endsOn: Date;
  room: string | null;
  teacher: string | null;
  periodEndsAt: Date;
}

/** Canvas deadline row used to construct Google Calendar deadline events. */
export interface SyncableCanvasDeadline {
  canvasCourseId: string;
  canvasAssignmentId: string;
  canvasCourseName: string;
  title: string;
  dueAt: Date;
  htmlUrl: string | null;
}

/** Non-teaching academic date reference used for RRULE EXDATE exclusions. */
export interface NonTeachingDateRange {
  startAt: Date;
  endAt: Date;
}

/** Confirmed evaluation plan item synced to Google Calendar. */
export interface SyncablePlanEvaluation {
  evaluationId: string;
  courseName: string;
  title: string;
  date: string;
  time: string | null;
  weight: number | null;
}
