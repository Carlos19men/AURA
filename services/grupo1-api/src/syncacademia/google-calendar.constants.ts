/** Environment variable names configuring the Google Calendar integration. */
export const GoogleCalendarEnv = {
  CLIENT_ID: 'GOOGLE_CALENDAR_CLIENT_ID',
  CLIENT_SECRET: 'GOOGLE_CALENDAR_CLIENT_SECRET',
  REDIRECT_URI: 'GOOGLE_CALENDAR_REDIRECT_URI',
  ENCRYPTION_KEY: 'GOOGLE_TOKEN_ENCRYPTION_KEY',
  TIMEOUT_MS: 'GOOGLE_CALENDAR_REQUEST_TIMEOUT_MS',
} as const;

/** Minimal Google OAuth scope granting access only to AURA-created calendars. */
export const GOOGLE_CALENDAR_SCOPE =
  'https://www.googleapis.com/auth/calendar.app.created';

/** Allowed Google OAuth and Calendar API endpoints (no arbitrary hosts). */
export const GoogleCalendarHosts = {
  AUTH_URL: 'https://accounts.google.com/o/oauth2/v2/auth',
  TOKEN_URL: 'https://oauth2.googleapis.com/token',
  REVOKE_URL: 'https://oauth2.googleapis.com/revoke',
  CALENDAR_API_BASE: 'https://www.googleapis.com/calendar/v3',
} as const;

/** Default OAuth redirect URI for local development. */
export const DEFAULT_GOOGLE_REDIRECT_URI =
  'http://localhost:3001/calendar/google/callback';

/** Security, crypto, and sync defaults for Google Calendar integration. */
export const GoogleCalendarDefaults = {
  AES_ALGORITHM: 'aes-256-gcm',
  REQUIRED_KEY_BYTES: 32,
  IV_BYTES: 12,
  AUTH_TAG_BYTES: 16,
  PAYLOAD_SEPARATOR: ':',
  DEFAULT_TIMEOUT_MS: 8000,
  PUSH_CONCURRENCY: 3,
  RATE_LIMIT_BACKOFF_MS: [1000, 2000, 4000] as readonly number[],
  CALENDAR_SUMMARY: 'AURA',
  CALENDAR_DESCRIPTION:
    'Calendario sincronizado automáticamente por AURA (clases y entregas).',
  TIME_ZONE: 'America/Caracas',
  STATE_TTL_MS: 10 * 60 * 1000,
  STATE_BYTES: 24,
  DEADLINE_DURATION_MINUTES: 30,
  EVALUATION_DURATION_MINUTES: 60,
  EVENT_ID_PREFIX_CLASS: 'aurac',
  EVENT_ID_PREFIX_DEADLINE: 'aurad',
  EVENT_ID_PREFIX_EVALUATION: 'aurae',
  OAUTH_ACCESS_TYPE: 'offline',
  OAUTH_PROMPT: 'consent',
  OAUTH_RESPONSE_TYPE: 'code',
  GRANT_TYPE_AUTH_CODE: 'authorization_code',
  GRANT_TYPE_REFRESH_TOKEN: 'refresh_token',
  HTTP_METHOD_GET: 'GET',
  HTTP_METHOD_POST: 'POST',
  HTTP_METHOD_PUT: 'PUT',
  HTTP_METHOD_DELETE: 'DELETE',
  INVALID_GRANT_ERROR: 'invalid_grant',
} as const;

/** Route segments exposed under /api/v1/syncacademia/integraciones/google-calendar. */
export const GoogleCalendarRoute = {
  AUTHORIZATION_URL: 'integraciones/google-calendar/autorizacion',
  CONNECT: 'integraciones/google-calendar/conexion',
  STATUS: 'integraciones/google-calendar/estado',
  DISCONNECT: 'integraciones/google-calendar/conexion',
  SYNC: 'integraciones/google-calendar/sincronizacion',
} as const;

/** OpenAPI operationIds for Google Calendar integration endpoints. */
export const GoogleCalendarOperationId = {
  GET_AUTH_URL: 'syncacademia_autorizacion_google_calendar',
  CONNECT: 'syncacademia_conectar_google_calendar',
  GET_STATUS: 'syncacademia_estado_google_calendar',
  DISCONNECT: 'syncacademia_desconectar_google_calendar',
  SYNC: 'syncacademia_sincronizar_google_calendar',
} as const;

/** Connection status values returned by the status endpoint. */
export const GoogleCalendarConnectionStatus = {
  UNAVAILABLE: 'unavailable',
  DISCONNECTED: 'disconnected',
  CONNECTED: 'connected',
  NEEDS_RECONNECTION: 'needs_reconnection',
} as const;

export type GoogleCalendarConnectionStatus =
  (typeof GoogleCalendarConnectionStatus)[keyof typeof GoogleCalendarConnectionStatus];

/** Static error detail messages for Google Calendar (never include tokens/codes). */
export const GoogleCalendarErrorDetail = {
  UNAVAILABLE:
    'Google Calendar integration is unavailable because it is not configured.',
  INVALID_STATE:
    'The OAuth state parameter is missing, expired, or does not match.',
  EMPTY_CODE: 'code must be a non-empty string.',
  EMPTY_REDIRECT_URI: 'redirectUri must be a non-empty string.',
  NOT_CONNECTED:
    'No active Google Calendar connection exists for the authenticated user.',
  INVALID_GRANT:
    'Google Calendar access was revoked or expired; reconnection is required.',
  UPSTREAM_UNAVAILABLE:
    'Google Calendar is temporarily unavailable; existing state was preserved.',
  UPSTREAM_TIMEOUT:
    'Google Calendar request timed out; existing state was preserved.',
  DECRYPTION_FAILED:
    'Stored Google Calendar credentials could not be decrypted.',
  MISSING_REFRESH_TOKEN:
    'Google did not return a refresh token; reconnect with consent prompt.',
} as const;

/** Static validation messages for Google Calendar DTOs. */
export const GoogleCalendarValidationMessage = {
  CODE_STRING: 'code must be a string.',
  CODE_REQUIRED: 'code must not be empty.',
  REDIRECT_URI_STRING: 'redirectUri must be a string.',
  REDIRECT_URI_REQUIRED: 'redirectUri must not be empty.',
  STATE_STRING: 'state must be a string.',
  STATE_REQUIRED: 'state must not be empty.',
} as const;

/** English OpenAPI summaries and descriptions for Google Calendar endpoints. */
export const GoogleCalendarSwaggerText = {
  AUTH_URL_SUMMARY: 'Build Google Calendar OAuth consent URL with single-use state.',
  AUTH_URL_OK_DESCRIPTION: 'OAuth authorization URL and state created.',
  CONNECT_SUMMARY: 'Exchange a Google OAuth authorization code and connect.',
  CONNECT_DESCRIPTION:
    'Exchanges the authorization code using the configured redirect URI, ' +
    'encrypts the refresh token with AES-256-GCM, and stores it per user.',
  CONNECT_OK_DESCRIPTION: 'Google Calendar connection established.',
  STATUS_SUMMARY: 'Retrieve the authenticated user Google Calendar status.',
  STATUS_OK_DESCRIPTION: 'Google Calendar status without any token material.',
  DISCONNECT_SUMMARY: 'Revoke Google Calendar token and delete connection.',
  DISCONNECT_OK_DESCRIPTION: 'Google Calendar connection removed.',
  SYNC_SUMMARY: 'Sync confirmed classes and Canvas deadlines to AURA calendar.',
  SYNC_OK_DESCRIPTION: 'Google Calendar synchronization completed.',
} as const;
