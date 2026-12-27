import { plainToInstance, Transform } from 'class-transformer';
import {
  IsInt,
  IsOptional,
  IsString,
  IsUrl,
  Max,
  Min,
  MinLength,
  validateSync,
} from 'class-validator';
import {
  DEFAULT_DELEGATED_TOKEN_ISSUER,
  DEFAULT_DELEGATED_TOKEN_KEY_ID,
  DEFAULT_DELEGATED_TOKEN_TTL_SECONDS,
  DEFAULT_G1_API_BASE_URL,
  DEFAULT_G1_HTTP_TIMEOUT_MS,
  DEFAULT_GEMINI_MAX_CONTEXT_CHARS,
  DEFAULT_GEMINI_MAX_CONTEXT_MESSAGES,
  DEFAULT_GEMINI_MAX_OUTPUT_TOKENS,
  DEFAULT_GEMINI_MAX_STEPS,
  DEFAULT_GEMINI_MODEL,
  DEFAULT_GEMINI_TIMEOUT_MS,
  DEFAULT_PORT,
  ENV_ERROR_MESSAGES,
  MAX_DELEGATED_TOKEN_TTL_SECONDS,
  MAX_G1_HTTP_TIMEOUT_MS,
  MAX_GEMINI_MAX_CONTEXT_CHARS,
  MAX_GEMINI_MAX_CONTEXT_MESSAGES,
  MAX_GEMINI_MAX_OUTPUT_TOKENS,
  MAX_GEMINI_MAX_STEPS,
  MAX_GEMINI_TIMEOUT_MS,
  MAX_PORT,
  MIN_DELEGATED_TOKEN_SECRET_LENGTH,
  MIN_DELEGATED_TOKEN_TTL_SECONDS,
  MIN_G1_HTTP_TIMEOUT_MS,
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

function parseOptionalTrimmedString(): (params: { value: unknown }) => unknown {
  return ({ value }: { value: unknown }) => {
    if (value === undefined || value === null) {
      return undefined;
    }
    if (typeof value === 'string') {
      const trimmed = value.trim();
      return trimmed.length > 0 ? trimmed : undefined;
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

  @IsOptional()
  @Transform(parseOptionalTrimmedString())
  @IsString({ message: ENV_ERROR_MESSAGES.INVALID_DELEGATED_TOKEN_SECRET })
  @MinLength(MIN_DELEGATED_TOKEN_SECRET_LENGTH, {
    message: ENV_ERROR_MESSAGES.INVALID_DELEGATED_TOKEN_SECRET,
  })
  AURA_DELEGATED_TOKEN_SECRET?: string;

  @IsOptional()
  @Transform(parseOptionalNonEmptyString(DEFAULT_DELEGATED_TOKEN_ISSUER))
  @IsString()
  AURA_DELEGATED_TOKEN_ISSUER: string = DEFAULT_DELEGATED_TOKEN_ISSUER;

  @IsOptional()
  @Transform(parseOptionalInt(DEFAULT_DELEGATED_TOKEN_TTL_SECONDS))
  @IsInt({ message: ENV_ERROR_MESSAGES.INVALID_DELEGATED_TOKEN_TTL_SECONDS })
  @Min(MIN_DELEGATED_TOKEN_TTL_SECONDS, {
    message: ENV_ERROR_MESSAGES.INVALID_DELEGATED_TOKEN_TTL_SECONDS,
  })
  @Max(MAX_DELEGATED_TOKEN_TTL_SECONDS, {
    message: ENV_ERROR_MESSAGES.INVALID_DELEGATED_TOKEN_TTL_SECONDS,
  })
  AURA_DELEGATED_TOKEN_TTL_SECONDS: number = DEFAULT_DELEGATED_TOKEN_TTL_SECONDS;

  @IsOptional()
  @Transform(parseOptionalNonEmptyString(DEFAULT_DELEGATED_TOKEN_KEY_ID))
  @IsString()
  AURA_DELEGATED_TOKEN_KEY_ID: string = DEFAULT_DELEGATED_TOKEN_KEY_ID;

  @IsOptional()
  @Transform(parseOptionalNonEmptyString(DEFAULT_G1_API_BASE_URL))
  @IsUrl(
    { protocols: ['http', 'https'], require_protocol: true, require_tld: false },
    { message: ENV_ERROR_MESSAGES.INVALID_G1_BASE_URL },
  )
  G1_API_BASE_URL: string = DEFAULT_G1_API_BASE_URL;

  @IsOptional()
  @Transform(parseOptionalTrimmedString())
  @IsUrl(
    { protocols: ['http', 'https'], require_protocol: true, require_tld: false },
    { message: ENV_ERROR_MESSAGES.INVALID_G1_BASE_URL },
  )
  G1_SYNCACADEMIA_BASE_URL?: string;

  @IsOptional()
  @Transform(parseOptionalTrimmedString())
  @IsUrl(
    { protocols: ['http', 'https'], require_protocol: true, require_tld: false },
    { message: ENV_ERROR_MESSAGES.INVALID_G1_BASE_URL },
  )
  G1_SYNCNOTES_BASE_URL?: string;

  @IsOptional()
  @Transform(parseOptionalInt(DEFAULT_G1_HTTP_TIMEOUT_MS))
  @IsInt({ message: ENV_ERROR_MESSAGES.INVALID_G1_HTTP_TIMEOUT_MS })
  @Min(MIN_G1_HTTP_TIMEOUT_MS, { message: ENV_ERROR_MESSAGES.INVALID_G1_HTTP_TIMEOUT_MS })
  @Max(MAX_G1_HTTP_TIMEOUT_MS, { message: ENV_ERROR_MESSAGES.INVALID_G1_HTTP_TIMEOUT_MS })
  G1_HTTP_TIMEOUT_MS: number = DEFAULT_G1_HTTP_TIMEOUT_MS;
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
