import { DEFAULT_CHAT_API_URL, INVALID_CHAT_API_URL_ERROR } from '../constants/config';

/** Validated runtime configuration for the chat web app. */
export interface AppConfig {
  chatApiUrl: string;
}

const ALLOWED_PROTOCOLS = new Set(['http:', 'https:']);

/** Relative path on chat-api that initiates the Google OAuth flow. */
export const GOOGLE_LOGIN_PATH = '/auth/google';

/**
 * Validates and normalizes the chat-api base URL.
 * Falls back to {@link DEFAULT_CHAT_API_URL} when the input is empty or undefined.
 *
 * @throws {Error} When the value is not a valid absolute http/https URL.
 */
export function parseChatApiUrl(rawUrl: string | undefined): string {
  const candidate = rawUrl?.trim() || DEFAULT_CHAT_API_URL;
  let parsed: URL;

  try {
    parsed = new URL(candidate);
  } catch {
    throw new Error(INVALID_CHAT_API_URL_ERROR);
  }

  if (!ALLOWED_PROTOCOLS.has(parsed.protocol)) {
    throw new Error(INVALID_CHAT_API_URL_ERROR);
  }

  return parsed.origin + parsed.pathname.replace(/\/$/, '');
}

/** Reads and validates the application configuration from Vite environment variables. */
export function getAppConfig(): AppConfig {
  return {
    chatApiUrl: parseChatApiUrl(import.meta.env.VITE_CHAT_API_URL),
  };
}

/** Builds the absolute Google OAuth login URL targeting the configured chat-api server. */
export function buildGoogleLoginUrl(rawChatApiUrl?: string): string {
  const chatApiUrl =
    rawChatApiUrl !== undefined ? parseChatApiUrl(rawChatApiUrl) : getAppConfig().chatApiUrl;

  return `${chatApiUrl}${GOOGLE_LOGIN_PATH}`;
}
