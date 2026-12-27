import { plainToInstance, Transform } from 'class-transformer';
import { IsInt, IsOptional, IsString, Max, Min, validateSync } from 'class-validator';
import {
  DEFAULT_GEMINI_MAX_CONTEXT_CHARS,
  DEFAULT_GEMINI_MAX_CONTEXT_MESSAGES,
  DEFAULT_GEMINI_MAX_OUTPUT_TOKENS,
  DEFAULT_GEMINI_MAX_STEPS,
  DEFAULT_GEMINI_MODEL,
  DEFAULT_GEMINI_TIMEOUT_MS,
  DEFAULT_PORT,
  ENV_ERROR_MESSAGES,
  MAX_GEMINI_MAX_CONTEXT_CHARS,
  MAX_GEMINI_MAX_CONTEXT_MESSAGES,
  MAX_GEMINI_MAX_OUTPUT_TOKENS,
  MAX_GEMINI_MAX_STEPS,
  MAX_GEMINI_TIMEOUT_MS,
  MAX_PORT,
  MIN_GEMINI_MAX_CONTEXT_CHARS,
  MIN_GEMINI_MAX_CONTEXT_MESSAGES,
  MIN_GEMINI_MAX_OUTPUT_TOKENS,
  MIN_GEMINI_MAX_STEPS,
  MIN_GEMINI_TIMEOUT_MS,
  MIN_PORT,
} from '../common/constants/app.constants.js';

function parseOptionalInt(defaultValue: number): (params: { value: unknown }) => unknown {
  return ({ value }: { value: unknown }) => {
    if (value === undefined || value === null || value === '') {
      return defaultValue;
    }
    return Number(value);
  };
}

function parseOptionalNonEmptyString(defaultValue: string): (params: { value: unknown }) => unknown {
  return ({ value }: { value: unknown }) => {
    if (value === undefined || value === null) {
      return defaultValue;
    }
    if (typeof value === 'string') {
      const trimmed = value.trim();
      return trimmed.length > 0 ? trimmed : defaultValue;
    }
    return value;
  };
}

/** Validated environment variables for the chat API. */
export class EnvironmentVariables {
  @IsOptional()
  @Transform(parseOptionalInt(DEFAULT_PORT))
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

  @IsOptional()
  @Transform(parseOptionalNonEmptyString(DEFAULT_GEMINI_MODEL))
  @IsString()
  GEMINI_MODEL: string = DEFAULT_GEMINI_MODEL;

  @IsOptional()
  @Transform(parseOptionalInt(DEFAULT_GEMINI_TIMEOUT_MS))
  @IsInt({ message: ENV_ERROR_MESSAGES.INVALID_GEMINI_TIMEOUT_MS })
  @Min(MIN_GEMINI_TIMEOUT_MS, { message: ENV_ERROR_MESSAGES.INVALID_GEMINI_TIMEOUT_MS })
  @Max(MAX_GEMINI_TIMEOUT_MS, { message: ENV_ERROR_MESSAGES.INVALID_GEMINI_TIMEOUT_MS })
  GEMINI_TIMEOUT_MS: number = DEFAULT_GEMINI_TIMEOUT_MS;

  @IsOptional()
  @Transform(parseOptionalInt(DEFAULT_GEMINI_MAX_CONTEXT_MESSAGES))
  @IsInt({ message: ENV_ERROR_MESSAGES.INVALID_GEMINI_MAX_CONTEXT_MESSAGES })
  @Min(MIN_GEMINI_MAX_CONTEXT_MESSAGES, {
    message: ENV_ERROR_MESSAGES.INVALID_GEMINI_MAX_CONTEXT_MESSAGES,
  })
  @Max(MAX_GEMINI_MAX_CONTEXT_MESSAGES, {
    message: ENV_ERROR_MESSAGES.INVALID_GEMINI_MAX_CONTEXT_MESSAGES,
  })
  GEMINI_MAX_CONTEXT_MESSAGES: number = DEFAULT_GEMINI_MAX_CONTEXT_MESSAGES;

  @IsOptional()
  @Transform(parseOptionalInt(DEFAULT_GEMINI_MAX_CONTEXT_CHARS))
  @IsInt({ message: ENV_ERROR_MESSAGES.INVALID_GEMINI_MAX_CONTEXT_CHARS })
  @Min(MIN_GEMINI_MAX_CONTEXT_CHARS, {
    message: ENV_ERROR_MESSAGES.INVALID_GEMINI_MAX_CONTEXT_CHARS,
  })
  @Max(MAX_GEMINI_MAX_CONTEXT_CHARS, {
    message: ENV_ERROR_MESSAGES.INVALID_GEMINI_MAX_CONTEXT_CHARS,
  })
  GEMINI_MAX_CONTEXT_CHARS: number = DEFAULT_GEMINI_MAX_CONTEXT_CHARS;

  @IsOptional()
  @Transform(parseOptionalInt(DEFAULT_GEMINI_MAX_STEPS))
  @IsInt({ message: ENV_ERROR_MESSAGES.INVALID_GEMINI_MAX_STEPS })
  @Min(MIN_GEMINI_MAX_STEPS, { message: ENV_ERROR_MESSAGES.INVALID_GEMINI_MAX_STEPS })
  @Max(MAX_GEMINI_MAX_STEPS, { message: ENV_ERROR_MESSAGES.INVALID_GEMINI_MAX_STEPS })
  GEMINI_MAX_STEPS: number = DEFAULT_GEMINI_MAX_STEPS;

  @IsOptional()
  @Transform(parseOptionalInt(DEFAULT_GEMINI_MAX_OUTPUT_TOKENS))
  @IsInt({ message: ENV_ERROR_MESSAGES.INVALID_GEMINI_MAX_OUTPUT_TOKENS })
  @Min(MIN_GEMINI_MAX_OUTPUT_TOKENS, {
    message: ENV_ERROR_MESSAGES.INVALID_GEMINI_MAX_OUTPUT_TOKENS,
  })
  @Max(MAX_GEMINI_MAX_OUTPUT_TOKENS, {
    message: ENV_ERROR_MESSAGES.INVALID_GEMINI_MAX_OUTPUT_TOKENS,
  })
  GEMINI_MAX_OUTPUT_TOKENS: number = DEFAULT_GEMINI_MAX_OUTPUT_TOKENS;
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
