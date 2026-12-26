import { plainToInstance, Transform } from 'class-transformer';
import { IsInt, IsOptional, IsString, Max, Min, validateSync } from 'class-validator';
import {
  DEFAULT_PORT,
  ENV_ERROR_MESSAGES,
  MAX_PORT,
  MIN_PORT,
} from '../common/constants/app.constants.js';

/** Validated environment variables for the chat API. */
export class EnvironmentVariables {
  @IsOptional()
  @Transform(({ value }: { value: unknown }) => {
    if (value === undefined || value === null || value === '') {
      return DEFAULT_PORT;
    }
    return Number(value);
  })
  @IsInt({ message: ENV_ERROR_MESSAGES.INVALID_PORT })
  @Min(MIN_PORT, { message: ENV_ERROR_MESSAGES.INVALID_PORT })
  @Max(MAX_PORT, { message: ENV_ERROR_MESSAGES.INVALID_PORT })
  PORT: number = DEFAULT_PORT;

  @IsOptional()
  @IsString()
  CHAT_DATABASE_URL?: string;

  @IsOptional()
  @IsString()
  NODE_ENV?: string;

  @IsOptional()
  @IsString()
  GOOGLE_CLIENT_ID?: string;

  @IsOptional()
  @IsString()
  GOOGLE_CLIENT_SECRET?: string;

  @IsOptional()
  @IsString()
  GOOGLE_REDIRECT_URI?: string;

  @IsOptional()
  @IsString()
  GOOGLE_ALLOWED_HD?: string;

  @IsOptional()
  @IsString()
  GEMINI_API_KEY?: string;
}

/**
 * Validates raw environment variables at startup and returns a typed instance.
 * Throws an error with constraint details when any variable is invalid.
 */
export function validateEnvironment(config: Record<string, unknown>): EnvironmentVariables {
  const validatedConfig = plainToInstance(EnvironmentVariables, config, {
    enableImplicitConversion: false,
  });

  const errors = validateSync(validatedConfig, {
    skipMissingProperties: false,
    stopAtFirstError: true,
  });

  if (errors.length > 0) {
    const details = errors
      .map((error) => {
        const constraints = error.constraints ? Object.values(error.constraints).join('; ') : '';
        return `${error.property}: ${constraints}`;
      })
      .join(', ');

    throw new Error(`${ENV_ERROR_MESSAGES.INVALID_ENV} ${details}`);
  }

  return validatedConfig;
}
