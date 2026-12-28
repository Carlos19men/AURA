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
  GEMINI_API_KEY: 'GEMINI_API_KEY',
} as const;

/** Validation and configuration error messages. */
export const ENV_ERROR_MESSAGES = {
  INVALID_ENV: 'Invalid environment variables configuration.',
  INVALID_PORT: `PORT must be an integer between ${MIN_PORT} and ${MAX_PORT}.`,
  INVALID_CHAT_WEB_URL:
    'CHAT_WEB_URL must be an absolute http or https URL without credentials, query string, or fragment.',
} as const;
