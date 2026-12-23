import { DEFAULT_PORT, ENV_ERROR_MESSAGES } from '../common/constants/app.constants.js';
import { validateEnvironment } from './env.validation.js';

describe('validateEnvironment', () => {
  it('should return defaults when no credentials or env variables are provided', () => {
    const rawConfig = {};

    const result = validateEnvironment(rawConfig);

    expect(result.PORT).toBe(DEFAULT_PORT);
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
});
