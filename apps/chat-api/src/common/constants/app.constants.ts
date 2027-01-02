/** Default HTTP port for the chat API server. */
export const DEFAULT_PORT = 3001;

/** Minimum valid TCP port number. */
export const MIN_PORT = 1;

/** Maximum valid TCP port number. */
export const MAX_PORT = 65535;

/** Default OAuth redirect URI for local Google sign-in callbacks. */
export const DEFAULT_GOOGLE_REDIRECT_URI = 'http://localhost:3001/auth/google/callback';

/** Default base URL for the chat web frontend. */
export const DEFAULT_CHAT_WEB_URL = 'http://localhost:5173';

/** Value of NODE_ENV indicating a production deployment. */
export const NODE_ENV_PRODUCTION = 'production';

/** Default Gemini model identifier used when GEMINI_MODEL is not set. */
export const DEFAULT_GEMINI_MODEL = 'gemini-3.5-flash-lite';

/** Default and allowed bounds for Gemini request timeout in milliseconds. */
export const DEFAULT_GEMINI_TIMEOUT_MS = 20_000;
export const MIN_GEMINI_TIMEOUT_MS = 1_000;
export const MAX_GEMINI_TIMEOUT_MS = 120_000;

/** Default and allowed bounds for maximum conversation messages sent as model context. */
export const DEFAULT_GEMINI_MAX_CONTEXT_MESSAGES = 20;
export const MIN_GEMINI_MAX_CONTEXT_MESSAGES = 1;
export const MAX_GEMINI_MAX_CONTEXT_MESSAGES = 100;

/** Default and allowed bounds for maximum total characters sent as model context. */
export const DEFAULT_GEMINI_MAX_CONTEXT_CHARS = 24_000;
export const MIN_GEMINI_MAX_CONTEXT_CHARS = 500;
export const MAX_GEMINI_MAX_CONTEXT_CHARS = 200_000;

/** Default and allowed bounds for maximum agent execution steps per turn. */
export const DEFAULT_GEMINI_MAX_STEPS = 6;
export const MIN_GEMINI_MAX_STEPS = 1;
export const MAX_GEMINI_MAX_STEPS = 10;

/** Default and allowed bounds for maximum output tokens generated per model call. */
export const DEFAULT_GEMINI_MAX_OUTPUT_TOKENS = 1024;
export const MIN_GEMINI_MAX_OUTPUT_TOKENS = 64;
export const MAX_GEMINI_MAX_OUTPUT_TOKENS = 8192;

/** Defaults and bounds for delegated chat-api -> G1 identity credentials. */
export const DEFAULT_DELEGATED_TOKEN_ISSUER = 'aura.chat-api';
export const DEFAULT_DELEGATED_TOKEN_KEY_ID = 'aura-delegated-v1';
export const DEFAULT_DELEGATED_TOKEN_TTL_SECONDS = 120;
export const MIN_DELEGATED_TOKEN_TTL_SECONDS = 30;
export const MAX_DELEGATED_TOKEN_TTL_SECONDS = 300;
export const MIN_DELEGATED_TOKEN_SECRET_LENGTH = 32;

/** Defaults and bounds for configured Grupo 1 HTTP adapter destinations. */
export const DEFAULT_G1_API_BASE_URL = 'http://localhost:3000';
export const DEFAULT_G1_HTTP_TIMEOUT_MS = 90_000;
export const MIN_G1_HTTP_TIMEOUT_MS = 500;
export const MAX_G1_HTTP_TIMEOUT_MS = 120_000;

/** Defaults and bounds for private platform document storage (CHAT-13). */
export const DEFAULT_CHAT_DOCUMENT_STORAGE_DIR = '.data/documents';
export const DEFAULT_CHAT_MAX_DOCUMENT_BYTES = 20_971_520;
export const MIN_CHAT_MAX_DOCUMENT_BYTES = 1_024;
export const MAX_CHAT_MAX_DOCUMENT_BYTES = 104_857_600;
export const DEFAULT_CHAT_DOCUMENT_RETENTION_DAYS = 30;
export const MIN_CHAT_DOCUMENT_RETENTION_DAYS = 1;
export const MAX_CHAT_DOCUMENT_RETENTION_DAYS = 365;

/** Defaults and bounds for verifiable action confirmations (CHAT-18). */
export const DEFAULT_CHAT_CONFIRMATION_TTL_SECONDS = 300;
export const MIN_CHAT_CONFIRMATION_TTL_SECONDS = 30;
export const MAX_CHAT_CONFIRMATION_TTL_SECONDS = 3_600;

/** Environment variable names used by the application. */
export const EnvKey = {
  PORT: 'PORT',
  NODE_ENV: 'NODE_ENV',
  CHAT_DATABASE_URL: 'CHAT_DATABASE_URL',
  CHAT_WEB_URL: 'CHAT_WEB_URL',
  GOOGLE_CLIENT_ID: 'GOOGLE_CLIENT_ID',
  GOOGLE_CLIENT_SECRET: 'GOOGLE_CLIENT_SECRET',
  GOOGLE_REDIRECT_URI: 'GOOGLE_REDIRECT_URI',
  GOOGLE_ALLOWED_HD: 'GOOGLE_ALLOWED_HD',
  GOOGLE_CALENDAR_CLIENT_ID: 'GOOGLE_CALENDAR_CLIENT_ID',
  GOOGLE_CALENDAR_CLIENT_SECRET: 'GOOGLE_CALENDAR_CLIENT_SECRET',
  GOOGLE_CALENDAR_REDIRECT_URI: 'GOOGLE_CALENDAR_REDIRECT_URI',
  GOOGLE_TOKEN_ENCRYPTION_KEY: 'GOOGLE_TOKEN_ENCRYPTION_KEY',
  GEMINI_API_KEY: 'GEMINI_API_KEY',
  GEMINI_MODEL: 'GEMINI_MODEL',
  GEMINI_TIMEOUT_MS: 'GEMINI_TIMEOUT_MS',
  GEMINI_MAX_CONTEXT_MESSAGES: 'GEMINI_MAX_CONTEXT_MESSAGES',
  GEMINI_MAX_CONTEXT_CHARS: 'GEMINI_MAX_CONTEXT_CHARS',
  GEMINI_MAX_STEPS: 'GEMINI_MAX_STEPS',
  GEMINI_MAX_OUTPUT_TOKENS: 'GEMINI_MAX_OUTPUT_TOKENS',
  RUN_REAL_GEMINI_TEST: 'RUN_REAL_GEMINI_TEST',
  AURA_DELEGATED_TOKEN_SECRET: 'AURA_DELEGATED_TOKEN_SECRET',
  AURA_DELEGATED_TOKEN_ISSUER: 'AURA_DELEGATED_TOKEN_ISSUER',
  AURA_DELEGATED_TOKEN_TTL_SECONDS: 'AURA_DELEGATED_TOKEN_TTL_SECONDS',
  AURA_DELEGATED_TOKEN_KEY_ID: 'AURA_DELEGATED_TOKEN_KEY_ID',
  G1_API_BASE_URL: 'G1_API_BASE_URL',
  G1_SYNCACADEMIA_BASE_URL: 'G1_SYNCACADEMIA_BASE_URL',
  G1_SYNCNOTES_BASE_URL: 'G1_SYNCNOTES_BASE_URL',
  G1_HTTP_TIMEOUT_MS: 'G1_HTTP_TIMEOUT_MS',
  CHAT_DOCUMENT_STORAGE_DIR: 'CHAT_DOCUMENT_STORAGE_DIR',
  CHAT_MAX_DOCUMENT_BYTES: 'CHAT_MAX_DOCUMENT_BYTES',
  CHAT_DOCUMENT_RETENTION_DAYS: 'CHAT_DOCUMENT_RETENTION_DAYS',
  CHAT_CONFIRMATION_TTL_SECONDS: 'CHAT_CONFIRMATION_TTL_SECONDS',
  NOTION_TOKEN_ENCRYPTION_KEY: 'NOTION_TOKEN_ENCRYPTION_KEY',
  S3_BUCKET: 'S3_BUCKET',
  S3_ENDPOINT: 'S3_ENDPOINT',
  REDIS_URL: 'REDIS_URL',
  RECORDINGS_TEMP_DIR: 'RECORDINGS_TEMP_DIR',
} as const;

/** Validation and configuration error messages. */
export const ENV_ERROR_MESSAGES = {
  INVALID_ENV: 'Invalid environment variables configuration.',
  INVALID_PORT: `PORT must be an integer between ${MIN_PORT} and ${MAX_PORT}.`,
  INVALID_CHAT_WEB_URL:
    'CHAT_WEB_URL must be an absolute http or https URL without credentials, query string, or fragment.',
  INVALID_GEMINI_TIMEOUT_MS: `GEMINI_TIMEOUT_MS must be an integer between ${MIN_GEMINI_TIMEOUT_MS} and ${MAX_GEMINI_TIMEOUT_MS}.`,
  INVALID_GEMINI_MAX_CONTEXT_MESSAGES: `GEMINI_MAX_CONTEXT_MESSAGES must be an integer between ${MIN_GEMINI_MAX_CONTEXT_MESSAGES} and ${MAX_GEMINI_MAX_CONTEXT_MESSAGES}.`,
  INVALID_GEMINI_MAX_CONTEXT_CHARS: `GEMINI_MAX_CONTEXT_CHARS must be an integer between ${MIN_GEMINI_MAX_CONTEXT_CHARS} and ${MAX_GEMINI_MAX_CONTEXT_CHARS}.`,
  INVALID_GEMINI_MAX_STEPS: `GEMINI_MAX_STEPS must be an integer between ${MIN_GEMINI_MAX_STEPS} and ${MAX_GEMINI_MAX_STEPS}.`,
  INVALID_GEMINI_MAX_OUTPUT_TOKENS: `GEMINI_MAX_OUTPUT_TOKENS must be an integer between ${MIN_GEMINI_MAX_OUTPUT_TOKENS} and ${MAX_GEMINI_MAX_OUTPUT_TOKENS}.`,
  INVALID_DELEGATED_TOKEN_SECRET: `AURA_DELEGATED_TOKEN_SECRET must be at least ${MIN_DELEGATED_TOKEN_SECRET_LENGTH} characters long.`,
  INVALID_DELEGATED_TOKEN_TTL_SECONDS: `AURA_DELEGATED_TOKEN_TTL_SECONDS must be an integer between ${MIN_DELEGATED_TOKEN_TTL_SECONDS} and ${MAX_DELEGATED_TOKEN_TTL_SECONDS}.`,
  INVALID_G1_BASE_URL:
    'G1 base URL must be an absolute http or https URL without credentials, query string, or fragment.',
  INVALID_G1_HTTP_TIMEOUT_MS: `G1_HTTP_TIMEOUT_MS must be an integer between ${MIN_G1_HTTP_TIMEOUT_MS} and ${MAX_G1_HTTP_TIMEOUT_MS}.`,
  INVALID_CHAT_DOCUMENT_STORAGE_DIR:
    'CHAT_DOCUMENT_STORAGE_DIR must be a valid filesystem path without control characters.',
  INVALID_CHAT_MAX_DOCUMENT_BYTES: `CHAT_MAX_DOCUMENT_BYTES must be an integer between ${MIN_CHAT_MAX_DOCUMENT_BYTES} and ${MAX_CHAT_MAX_DOCUMENT_BYTES}.`,
  INVALID_CHAT_DOCUMENT_RETENTION_DAYS: `CHAT_DOCUMENT_RETENTION_DAYS must be an integer between ${MIN_CHAT_DOCUMENT_RETENTION_DAYS} and ${MAX_CHAT_DOCUMENT_RETENTION_DAYS}.`,
  INVALID_CHAT_CONFIRMATION_TTL_SECONDS: `CHAT_CONFIRMATION_TTL_SECONDS must be an integer between ${MIN_CHAT_CONFIRMATION_TTL_SECONDS} and ${MAX_CHAT_CONFIRMATION_TTL_SECONDS}.`,
} as const;
