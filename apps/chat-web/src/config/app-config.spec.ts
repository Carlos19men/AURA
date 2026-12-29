import { afterEach, describe, expect, it, vi } from 'vitest';
import { createApiProxyConfig } from '../../vite.config';
import {
  API_BASE_PATH,
  DEFAULT_CHAT_API_URL,
  INVALID_CHAT_API_URL_ERROR,
} from '../constants/config';
import { buildGoogleLoginUrl, GOOGLE_LOGIN_PATH, parseChatApiUrl } from './app-config';

afterEach(() => {
  vi.unstubAllEnvs();
});

describe('parseChatApiUrl', () => {
  it('should return the default URL when the env value is undefined', () => {
    const result = parseChatApiUrl(undefined);

    expect(result).toBe(DEFAULT_CHAT_API_URL);
  });

  it('should normalize a valid URL when it has a trailing slash', () => {
    const result = parseChatApiUrl('https://api.example.com/');

    expect(result).toBe('https://api.example.com');
  });

  it('should throw an error when the URL is invalid', () => {
    expect(() => parseChatApiUrl('not-a-url')).toThrow(INVALID_CHAT_API_URL_ERROR);
  });

  it('should throw an error when the URL uses an unsupported protocol', () => {
    expect(() => parseChatApiUrl('ftp://api.example.com')).toThrow(INVALID_CHAT_API_URL_ERROR);
  });
});

describe('buildGoogleLoginUrl', () => {
  it('should target the default chat-api Google login route', () => {
    expect(buildGoogleLoginUrl()).toBe(`${DEFAULT_CHAT_API_URL}${GOOGLE_LOGIN_PATH}`);
  });

  it('should normalize a configured VITE_CHAT_API_URL without exposing secrets', () => {
    vi.stubEnv('VITE_CHAT_API_URL', 'https://api.ucab.edu.ve/');

    expect(buildGoogleLoginUrl()).toBe(`https://api.ucab.edu.ve${GOOGLE_LOGIN_PATH}`);
  });

  it('should reject an invalid chat-api URL', () => {
    expect(() => buildGoogleLoginUrl('javascript:alert(1)')).toThrow(INVALID_CHAT_API_URL_ERROR);
  });
});

describe('createApiProxyConfig', () => {
  it('should configure same-origin /api proxy targeting default chat-api URL', () => {
    const proxy = createApiProxyConfig();
    const rule = proxy[API_BASE_PATH];

    expect(rule).toBeDefined();
    expect(rule.target).toBe(DEFAULT_CHAT_API_URL);
    expect(rule.changeOrigin).toBe(true);
    expect(rule.rewrite('/api/conversations')).toBe('/conversations');
    expect(rule.rewrite('/api/conversations/conv-1/messages')).toBe(
      '/conversations/conv-1/messages',
    );
    expect(rule.rewrite('/api')).toBe('');
    expect(rule.rewrite('/apiv2/conversations')).toBe('/apiv2/conversations');
  });

  it('should normalize a custom target URL and reject invalid ones', () => {
    const proxy = createApiProxyConfig('http://localhost:4001/');

    expect(proxy[API_BASE_PATH].target).toBe('http://localhost:4001');
    expect(() => createApiProxyConfig('invalid-url')).toThrow(INVALID_CHAT_API_URL_ERROR);
  });
});
