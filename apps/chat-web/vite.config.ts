import react from '@vitejs/plugin-react';
import { defineConfig, loadEnv } from 'vite';

const API_BASE_PATH = '/api';
const API_PREFIX_PATTERN = /^\/api(?=\/|$)/;
const CHAT_API_URL_ENV_KEY = 'VITE_CHAT_API_URL';
const DEFAULT_CHAT_API_URL = 'http://localhost:3001';
const ALLOWED_PROTOCOLS = new Set(['http:', 'https:']);
const INVALID_CHAT_API_URL_ERROR =
  'Invalid VITE_CHAT_API_URL: expected an absolute http or https URL.';

/** Vite proxy rule forwarding same-origin `/api` requests to `chat-api`. */
export interface ApiProxyRule {
  target: string;
  changeOrigin: boolean;
  rewrite: (path: string) => string;
}

function normalizeProxyTarget(rawUrl: string | undefined): string {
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

/** Builds the Vite proxy map forwarding `/api/*` requests to the validated chat-api target. */
export function createApiProxyConfig(rawUrl?: string): Record<string, ApiProxyRule> {
  return {
    [API_BASE_PATH]: {
      target: normalizeProxyTarget(rawUrl),
      changeOrigin: true,
      rewrite: (path: string) => path.replace(API_PREFIX_PATTERN, ''),
    },
  };
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, '.', 'VITE_');
  const proxy = createApiProxyConfig(env[CHAT_API_URL_ENV_KEY]);

  return {
    plugins: [react()],
    server: {
      port: 5173,
      strictPort: true,
      proxy,
    },
    preview: {
      proxy,
      // vite preview rejects unknown Host headers; set the public domain when deploying.
      allowedHosts: process.env.CHAT_WEB_ALLOWED_HOST ? [process.env.CHAT_WEB_ALLOWED_HOST] : [],
    },
  };
});
