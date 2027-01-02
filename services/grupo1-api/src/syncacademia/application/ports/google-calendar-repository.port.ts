import type {
  NonTeachingDateRange,
  PersistedGoogleCalendarConnection,
  SyncableAcademicClass,
  SyncableCanvasDeadline,
  SyncablePlanEvaluation,
} from '../../domain/google-calendar.types.js';

/** Injection token for the Google Calendar persistence port. */
export const GOOGLE_CALENDAR_REPOSITORY_PORT = Symbol(
  'GOOGLE_CALENDAR_REPOSITORY_PORT',
);

/** Input for creating or updating a user Google Calendar connection. */
export interface UpsertGoogleCalendarConnectionInput {
  ownerExternalId: string;
  encryptedRefreshToken: string;
}

/** Input for persisting the outcome of a Google Calendar sync. */
export interface RecordGoogleCalendarSyncInput {
  ownerExternalId: string;
  calendarId: string;
  syncedEventIds: string[];
  syncedAt: Date;
}

/** Persistence port for Google Calendar connections and sync source data. */
export interface GoogleCalendarRepositoryPort {
  findConnectionByOwner(
    ownerExternalId: string,
  ): Promise<PersistedGoogleCalendarConnection | null>;

  upsertConnection(
    input: UpsertGoogleCalendarConnectionInput,
  ): Promise<PersistedGoogleCalendarConnection>;

  deleteConnectionByOwner(ownerExternalId: string): Promise<boolean>;

  markNeedsReconnection(
    ownerExternalId: string,
    errorCode: string,
  ): Promise<void>;

  recordSyncError(ownerExternalId: string, errorCode: string): Promise<void>;

  recordSyncSuccess(input: RecordGoogleCalendarSyncInput): Promise<void>;

  findActiveConfirmedClasses(
    ownerExternalId: string,
  ): Promise<SyncableAcademicClass[]>;

  findCanvasDeadlines(
    ownerExternalId: string,
  ): Promise<SyncableCanvasDeadline[]>;

  findPlanEvaluations(
    ownerExternalId: string,
  ): Promise<SyncablePlanEvaluation[]>;

  findNonTeachingDates(): Promise<NonTeachingDateRange[]>;
}
