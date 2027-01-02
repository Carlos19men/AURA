/** Default configuration values and validation error messages. */
export const DEFAULT_CHAT_API_URL = 'http://localhost:3001';

export const CHAT_API_URL_ENV_KEY = 'VITE_CHAT_API_URL';

export const INVALID_CHAT_API_URL_ERROR =
  'Invalid VITE_CHAT_API_URL: expected an absolute http or https URL.';

export const API_BASE_PATH = '/api';

export const REQUEST_TIMEOUT_MS = 15_000;

export const MESSAGE_CONTENT_MAX_LENGTH = 10_000;

/** Longest name accepted by chat-api for a conversation. */
export const CONVERSATION_TITLE_MAX_LENGTH = 200;
