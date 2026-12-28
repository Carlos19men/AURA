import { plainToInstance, Transform } from 'class-transformer';
import {
  IsInt,
  IsOptional,
  IsString,
  Max,
  Min,
  Validate,
  ValidatorConstraint,
  ValidatorConstraintInterface,
  validateSync,
} from 'class-validator';
import {
  DEFAULT_CHAT_WEB_URL,
  DEFAULT_PORT,
  ENV_ERROR_MESSAGES,
  MAX_PORT,
  MIN_PORT,
} from '../common/constants/app.constants.js';

const ALLOWED_CHAT_WEB_PROTOCOLS = new Set(['http:', 'https:']);

/**
 * Validates and normalizes the chat-web base URL.
 * Falls back to {@link DEFAULT_CHAT_WEB_URL} when undefined, null, or blank.
 *
 * @throws {Error} When the value is not an absolute http/https URL without credentials, query, or hash.
 */
export function parseChatWebUrl(rawUrl: unknown): string {
  if (rawUrl === undefined || rawUrl === null) {
    return DEFAULT_CHAT_WEB_URL;
  }

  if (typeof rawUrl !== 'string') {
    throw new Error(ENV_ERROR_MESSAGES.INVALID_CHAT_WEB_URL);
  }

  const trimmed = rawUrl.trim();
  if (trimmed === '') {
    return DEFAULT_CHAT_WEB_URL;
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new Error(ENV_ERROR_MESSAGES.INVALID_CHAT_WEB_URL);
  }

  if (
    !ALLOWED_CHAT_WEB_PROTOCOLS.has(parsed.protocol) ||
    parsed.username !== '' ||
    parsed.password !== '' ||
    parsed.search !== '' ||
    parsed.hash !== ''
  ) {
    throw new Error(ENV_ERROR_MESSAGES.INVALID_CHAT_WEB_URL);
  }

  const normalizedPath = parsed.pathname.replace(/\/+$/, '');
  return `${parsed.origin}${normalizedPath}`;
}

@ValidatorConstraint({ name: 'isSafeChatWebUrl', async: false })
class IsSafeChatWebUrlConstraint implements ValidatorConstraintInterface {
  validate(value: unknown): boolean {
    if (typeof value !== 'string') {
      return false;
    }

    try {
      parseChatWebUrl(value);
      return true;
    } catch {
      return false;
    }
  }

  defaultMessage(): string {
    return ENV_ERROR_MESSAGES.INVALID_CHAT_WEB_URL;
  }
}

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
  @Transform(({ value }: { value: unknown }) => {
    if (value === undefined || value === null) {
      return DEFAULT_CHAT_WEB_URL;
    }
    if (typeof value === 'string') {
      const trimmed = value.trim();
      if (trimmed === '') {
        return DEFAULT_CHAT_WEB_URL;
      }
      try {
        return parseChatWebUrl(trimmed);
      } catch {
        return trimmed;
      }
    }
    return value;
  })
  @IsString({ message: ENV_ERROR_MESSAGES.INVALID_CHAT_WEB_URL })
  @Validate(IsSafeChatWebUrlConstraint)
  CHAT_WEB_URL: string = DEFAULT_CHAT_WEB_URL;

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
