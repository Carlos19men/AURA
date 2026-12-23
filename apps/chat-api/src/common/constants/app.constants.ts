/** Default HTTP port for the chat API server. */
export const DEFAULT_PORT = 3001;

/** Minimum valid TCP port number. */
export const MIN_PORT = 1;

/** Maximum valid TCP port number. */
export const MAX_PORT = 65535;

/** Environment variable names used by the application. */
export const EnvKey = {
  PORT: 'PORT',
  CHAT_DATABASE_URL: 'CHAT_DATABASE_URL',
  GOOGLE_CLIENT_ID: 'GOOGLE_CLIENT_ID',
  GOOGLE_CLIENT_SECRET: 'GOOGLE_CLIENT_SECRET',
  GEMINI_API_KEY: 'GEMINI_API_KEY',
} as const;

/** Validation and configuration error messages. */
export const ENV_ERROR_MESSAGES = {
  INVALID_ENV: 'Invalid environment variables configuration.',
  INVALID_PORT: `PORT must be an integer between ${MIN_PORT} and ${MAX_PORT}.`,
} as const;
