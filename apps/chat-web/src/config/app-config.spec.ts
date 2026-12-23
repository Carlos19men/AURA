import { describe, expect, it } from 'vitest';
import { DEFAULT_CHAT_API_URL, INVALID_CHAT_API_URL_ERROR } from '../constants/config';
import { parseChatApiUrl } from './app-config';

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
