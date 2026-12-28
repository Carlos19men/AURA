import {
  DEFAULT_CHAT_WEB_URL,
  DEFAULT_DELEGATED_TOKEN_ISSUER,
  DEFAULT_DELEGATED_TOKEN_KEY_ID,
  DEFAULT_DELEGATED_TOKEN_TTL_SECONDS,
  DEFAULT_GEMINI_MAX_CONTEXT_CHARS,
  DEFAULT_GEMINI_MAX_CONTEXT_MESSAGES,
  DEFAULT_GEMINI_MAX_OUTPUT_TOKENS,
  DEFAULT_GEMINI_MAX_STEPS,
  DEFAULT_GEMINI_MODEL,
  DEFAULT_GEMINI_TIMEOUT_MS,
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
    expect(result.GEMINI_MODEL).toBe(DEFAULT_GEMINI_MODEL);
    expect(result.GEMINI_TIMEOUT_MS).toBe(DEFAULT_GEMINI_TIMEOUT_MS);
    expect(result.GEMINI_MAX_CONTEXT_MESSAGES).toBe(DEFAULT_GEMINI_MAX_CONTEXT_MESSAGES);
    expect(result.GEMINI_MAX_CONTEXT_CHARS).toBe(DEFAULT_GEMINI_MAX_CONTEXT_CHARS);
    expect(result.GEMINI_MAX_STEPS).toBe(DEFAULT_GEMINI_MAX_STEPS);
    expect(result.GEMINI_MAX_OUTPUT_TOKENS).toBe(DEFAULT_GEMINI_MAX_OUTPUT_TOKENS);
    expect(result.RUN_REAL_GEMINI_TEST).toBeUndefined();
    expect(result.AURA_DELEGATED_TOKEN_SECRET).toBeUndefined();
    expect(result.AURA_DELEGATED_TOKEN_ISSUER).toBe(DEFAULT_DELEGATED_TOKEN_ISSUER);
    expect(result.AURA_DELEGATED_TOKEN_TTL_SECONDS).toBe(DEFAULT_DELEGATED_TOKEN_TTL_SECONDS);
    expect(result.AURA_DELEGATED_TOKEN_KEY_ID).toBe(DEFAULT_DELEGATED_TOKEN_KEY_ID);
  });

  it('should validate delegated token secret minimum length and TTL bounds', () => {
    const valid = validateEnvironment({
      AURA_DELEGATED_TOKEN_SECRET: 'a'.repeat(32),
      AURA_DELEGATED_TOKEN_ISSUER: 'aura.chat-api',
      AURA_DELEGATED_TOKEN_TTL_SECONDS: '90',
      AURA_DELEGATED_TOKEN_KEY_ID: 'kid-2026',
    });

    expect(valid.AURA_DELEGATED_TOKEN_SECRET).toBe('a'.repeat(32));
    expect(valid.AURA_DELEGATED_TOKEN_TTL_SECONDS).toBe(90);
    expect(valid.AURA_DELEGATED_TOKEN_KEY_ID).toBe('kid-2026');

    expect(() => validateEnvironment({ AURA_DELEGATED_TOKEN_SECRET: 'too-short' })).toThrow(
      ENV_ERROR_MESSAGES.INVALID_DELEGATED_TOKEN_SECRET,
    );
    expect(() => validateEnvironment({ AURA_DELEGATED_TOKEN_TTL_SECONDS: '10' })).toThrow(
      ENV_ERROR_MESSAGES.INVALID_DELEGATED_TOKEN_TTL_SECONDS,
    );
    expect(() => validateEnvironment({ AURA_DELEGATED_TOKEN_TTL_SECONDS: '600' })).toThrow(
      ENV_ERROR_MESSAGES.INVALID_DELEGATED_TOKEN_TTL_SECONDS,
    );
  });

  it('should accept custom Gemini model, RUN_REAL_GEMINI_TEST, and numeric limit values within bounds', () => {
    const rawConfig = {
      GEMINI_MODEL: 'gemini-2.5-pro',
      GEMINI_TIMEOUT_MS: '15000',
      GEMINI_MAX_CONTEXT_MESSAGES: '12',
      GEMINI_MAX_CONTEXT_CHARS: '12000',
      GEMINI_MAX_STEPS: '5',
      GEMINI_MAX_OUTPUT_TOKENS: '2048',
      RUN_REAL_GEMINI_TEST: 'false',
    };

    const result = validateEnvironment(rawConfig);

    expect(result.GEMINI_MODEL).toBe('gemini-2.5-pro');
    expect(result.GEMINI_TIMEOUT_MS).toBe(15000);
    expect(result.GEMINI_MAX_CONTEXT_MESSAGES).toBe(12);
    expect(result.GEMINI_MAX_CONTEXT_CHARS).toBe(12000);
    expect(result.GEMINI_MAX_STEPS).toBe(5);
    expect(result.GEMINI_MAX_OUTPUT_TOKENS).toBe(2048);
    expect(result.RUN_REAL_GEMINI_TEST).toBe('false');
  });

  it('should default GEMINI_MODEL when GEMINI_MODEL is empty or blank', () => {
    expect(validateEnvironment({ GEMINI_MODEL: '' }).GEMINI_MODEL).toBe(DEFAULT_GEMINI_MODEL);
    expect(validateEnvironment({ GEMINI_MODEL: '   ' }).GEMINI_MODEL).toBe(DEFAULT_GEMINI_MODEL);
  });

  it('should reject out-of-range Gemini execution limits', () => {
    expect(() => validateEnvironment({ GEMINI_TIMEOUT_MS: '100' })).toThrow(
      ENV_ERROR_MESSAGES.INVALID_GEMINI_TIMEOUT_MS,
    );
    expect(() => validateEnvironment({ GEMINI_MAX_CONTEXT_MESSAGES: '0' })).toThrow(
      ENV_ERROR_MESSAGES.INVALID_GEMINI_MAX_CONTEXT_MESSAGES,
    );
    expect(() => validateEnvironment({ GEMINI_MAX_CONTEXT_CHARS: '100' })).toThrow(
      ENV_ERROR_MESSAGES.INVALID_GEMINI_MAX_CONTEXT_CHARS,
    );
    expect(() => validateEnvironment({ GEMINI_MAX_STEPS: '99' })).toThrow(
      ENV_ERROR_MESSAGES.INVALID_GEMINI_MAX_STEPS,
    );
    expect(() => validateEnvironment({ GEMINI_MAX_OUTPUT_TOKENS: '10' })).toThrow(
      ENV_ERROR_MESSAGES.INVALID_GEMINI_MAX_OUTPUT_TOKENS,
    );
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
