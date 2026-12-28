import {
  DEFAULT_CHAT_WEB_URL,
  DEFAULT_PORT,
  ENV_ERROR_MESSAGES,
} from '../common/constants/app.constants.js';
import { parseChatWebUrl, validateEnvironment } from './env.validation.js';

describe('validateEnvironment', () => {
  it('should return defaults when no credentials or env variables are provided', () => {
    const rawConfig = {};

    const result = validateEnvironment(rawConfig);

    expect(result.PORT).toBe(DEFAULT_PORT);
    expect(result.CHAT_WEB_URL).toBe(DEFAULT_CHAT_WEB_URL);
    expect(result.GOOGLE_CLIENT_ID).toBeUndefined();
    expect(result.GOOGLE_CLIENT_SECRET).toBeUndefined();
    expect(result.GEMINI_API_KEY).toBeUndefined();
  });

  it('should accept a valid PORT string when it is an integer in range', () => {
    const rawConfig = { PORT: '4000' };

    const result = validateEnvironment(rawConfig);

    expect(result.PORT).toBe(4000);
  });

  it('should default PORT when PORT is an empty string', () => {
    const rawConfig = { PORT: '' };

    const result = validateEnvironment(rawConfig);

    expect(result.PORT).toBe(DEFAULT_PORT);
  });

  it('should reject PORT when it is not an integer', () => {
    const rawConfig = { PORT: 'abc' };

    expect(() => validateEnvironment(rawConfig)).toThrow(ENV_ERROR_MESSAGES.INVALID_PORT);
  });

  it('should reject PORT when it is below the minimum port', () => {
    const rawConfig = { PORT: '0' };

    expect(() => validateEnvironment(rawConfig)).toThrow(ENV_ERROR_MESSAGES.INVALID_PORT);
  });

  it('should reject PORT when it exceeds the maximum port', () => {
    const rawConfig = { PORT: '70000' };

    expect(() => validateEnvironment(rawConfig)).toThrow(ENV_ERROR_MESSAGES.INVALID_PORT);
  });

  it('should default CHAT_WEB_URL when CHAT_WEB_URL is empty or blank', () => {
    expect(validateEnvironment({ CHAT_WEB_URL: '' }).CHAT_WEB_URL).toBe(DEFAULT_CHAT_WEB_URL);
    expect(validateEnvironment({ CHAT_WEB_URL: '   ' }).CHAT_WEB_URL).toBe(DEFAULT_CHAT_WEB_URL);
  });

  it('should accept valid http/https CHAT_WEB_URL and strip trailing slashes', () => {
    expect(validateEnvironment({ CHAT_WEB_URL: 'https://chat.ucab.edu.ve/' }).CHAT_WEB_URL).toBe(
      'https://chat.ucab.edu.ve',
    );
    expect(
      validateEnvironment({ CHAT_WEB_URL: 'http://localhost:5173/app///' }).CHAT_WEB_URL,
    ).toBe('http://localhost:5173/app');
  });

  it('should reject invalid, non-HTTP, credentialed, or query/hash CHAT_WEB_URL values', () => {
    const invalidValues = [
      'not-a-url',
      '/conversation',
      'ftp://localhost:5173',
      'javascript:alert(1)',
      'http://user:pass@localhost:5173',
      'https://user@chat.ucab.edu.ve',
      'http://localhost:5173?returnTo=https://evil.example',
      'http://localhost:5173#fragment',
    ];

    for (const invalidUrl of invalidValues) {
      expect(() => validateEnvironment({ CHAT_WEB_URL: invalidUrl })).toThrow(
        ENV_ERROR_MESSAGES.INVALID_CHAT_WEB_URL,
      );
      expect(() => parseChatWebUrl(invalidUrl)).toThrow(ENV_ERROR_MESSAGES.INVALID_CHAT_WEB_URL);
    }
  });
});
