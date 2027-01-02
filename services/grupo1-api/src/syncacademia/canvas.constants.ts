/** Environment variable names configuring the Canvas integration. */
export const CanvasEnv = {
  BASE_URL: 'CANVAS_BASE_URL',
  ENCRYPTION_KEY: 'CANVAS_TOKEN_ENCRYPTION_KEY',
  TIMEOUT_MS: 'CANVAS_REQUEST_TIMEOUT_MS',
} as const;

/** Default Canvas base URL for UCAB Modulo 7. */
export const DEFAULT_CANVAS_BASE_URL = 'https://modulo7.ucab.edu.ve';

/** Security and pagination guardrails for outbound Canvas HTTP calls. */
export const CanvasDefaults = {
  AES_ALGORITHM: 'aes-256-gcm',
  REQUIRED_KEY_BYTES: 32,
  IV_BYTES: 12,
  AUTH_TAG_BYTES: 16,
  PAYLOAD_SEPARATOR: ':',
  DEFAULT_TIMEOUT_MS: 8000,
  MAX_PAGES: 20,
  PER_PAGE: 100,
  DEFAULT_KIND: 'canvas_assignment',
  SOURCE_TITLE: 'Canvas (Modulo 7)',
  SOURCE_VERSION: 1,
  EVALUATION_STATE_SCHEDULED: 'scheduled',
  HTTP_METHOD_GET: 'GET',
} as const;

/** Canvas REST API paths (always relative to CANVAS_BASE_URL). */
export const CanvasApiPath = {
  SELF: '/api/v1/users/self',
  COURSES: '/api/v1/courses?enrollment_state=active&per_page=100',
  ASSIGNMENTS_SUFFIX: '/assignments?per_page=100',
  COURSES_PREFIX: '/api/v1/courses/',
} as const;

/** Route segments exposed under /api/v1/syncacademia/integraciones/canvas. */
export const CanvasRoute = {
  BASE: 'integraciones/canvas',
  CONNECT: 'integraciones/canvas/conexion',
  STATUS: 'integraciones/canvas/estado',
  DISCONNECT: 'integraciones/canvas/conexion',
  SYNC: 'integraciones/canvas/sincronizacion',
} as const;

/** OpenAPI operationIds for Canvas integration endpoints. */
export const CanvasOperationId = {
  CONNECT: 'syncacademia_conectar_canvas',
  GET_STATUS: 'syncacademia_estado_canvas',
  DISCONNECT: 'syncacademia_desconectar_canvas',
  SYNC: 'syncacademia_sincronizar_canvas',
} as const;

/** Connection status values returned by the status endpoint. */
export const CanvasConnectionStatus = {
  UNAVAILABLE: 'unavailable',
  DISCONNECTED: 'disconnected',
  CONNECTED: 'connected',
} as const;

export type CanvasConnectionStatus =
  (typeof CanvasConnectionStatus)[keyof typeof CanvasConnectionStatus];

/** Static error detail messages for Canvas integration (never include tokens). */
export const CanvasErrorDetail = {
  UNAVAILABLE:
    'Canvas integration is unavailable because encryption is not configured.',
  INVALID_TOKEN:
    'Canvas rejected the provided personal access token.',
  NOT_CONNECTED:
    'No active Canvas connection exists for the authenticated user.',
  UPSTREAM_UNAVAILABLE:
    'Canvas is temporarily unavailable; previously synced data was preserved.',
  UPSTREAM_TIMEOUT:
    'Canvas request timed out; previously synced data was preserved.',
  UNSAFE_PAGINATION_URL:
    'Canvas pagination link left the configured origin and was rejected.',
  EMPTY_TOKEN: 'token must be a non-empty string.',
  TOKEN_TOO_LONG: 'token must not exceed 512 characters.',
  DECRYPTION_FAILED:
    'Stored Canvas credentials could not be decrypted.',
} as const;

/** Static validation messages for Canvas DTOs. */
export const CanvasValidationMessage = {
  TOKEN_STRING: 'token must be a string.',
  TOKEN_REQUIRED: 'token must not be empty.',
  TOKEN_MAX_LENGTH: 'token must be shorter than or equal to 512 characters.',
} as const;

/** Limits for Canvas token input validation. */
export const CanvasInputLimits = {
  MIN_TOKEN_LENGTH: 1,
  MAX_TOKEN_LENGTH: 512,
} as const;

/** English OpenAPI summaries and descriptions for Canvas endpoints. */
export const CanvasSwaggerText = {
  CONNECT_SUMMARY: 'Connect a student Canvas personal access token.',
  CONNECT_DESCRIPTION:
    'Validates the token against Canvas GET /api/v1/users/self, encrypts it ' +
    'at rest with AES-256-GCM, and stores it strictly per authenticated user. ' +
    'The token is never returned or logged.',
  CONNECT_OK_DESCRIPTION: 'Canvas connection established.',
  STATUS_SUMMARY: 'Retrieve the authenticated user Canvas connection status.',
  STATUS_OK_DESCRIPTION: 'Canvas connection status without any token material.',
  DISCONNECT_SUMMARY: 'Disconnect Canvas and delete stored token and assignments.',
  DISCONNECT_OK_DESCRIPTION: 'Canvas connection and imported assignments deleted.',
  SYNC_SUMMARY: 'Synchronize active Canvas courses and due assignments.',
  SYNC_DESCRIPTION:
    'Fetches active courses and their assignments with due dates from Canvas ' +
    'using GET-only requests, upserting per user and removing deleted or ' +
    'unpublished assignments. Never modifies shared admin evaluations.',
  SYNC_OK_DESCRIPTION: 'Canvas synchronization completed.',
  TOKEN_DESCRIPTION: 'Canvas personal access token (stored encrypted at rest).',
} as const;
