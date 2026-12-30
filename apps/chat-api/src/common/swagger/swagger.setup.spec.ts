import { describe, expect, it } from 'vitest';
import { NODE_ENV_PRODUCTION } from '../constants/app.constants.js';
import { shouldEnableSwagger } from './swagger.setup.js';

describe('shouldEnableSwagger', () => {
  it('should return false when NODE_ENV is production', () => {
    // Arrange
    const nodeEnv = NODE_ENV_PRODUCTION;

    // Act
    const result = shouldEnableSwagger(nodeEnv);

    // Assert
    expect(result).toBe(false);
  });

  it('should return true when NODE_ENV is development', () => {
    // Arrange
    const nodeEnv = 'development';

    // Act
    const result = shouldEnableSwagger(nodeEnv);

    // Assert
    expect(result).toBe(true);
  });

  it('should return true when NODE_ENV is test', () => {
    // Arrange
    const nodeEnv = 'test';

    // Act
    const result = shouldEnableSwagger(nodeEnv);

    // Assert
    expect(result).toBe(true);
  });

  it('should return true when NODE_ENV is undefined', () => {
    // Arrange
    const nodeEnv = undefined;

    // Act
    const result = shouldEnableSwagger(nodeEnv);

    // Assert
    expect(result).toBe(true);
  });
});
