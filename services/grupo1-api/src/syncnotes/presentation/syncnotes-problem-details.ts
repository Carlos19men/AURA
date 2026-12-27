import { randomUUID } from 'node:crypto';
import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ApiProperty } from '@nestjs/swagger';
import { Prisma } from '@prisma/client';
import type { Request, Response } from 'express';
import {
  PRISMA_UNAVAILABLE_ERROR_CODES,
  PROBLEM_DETAILS_CONTENT_TYPE,
  SYNCNOTES_PROBLEM_CATEGORIES,
  SyncnotesErrorCode,
  SyncnotesErrorMessage,
  SyncnotesHeader,
  SyncnotesProblemCategory,
  SyncnotesProblemDefaults,
  SyncnotesProblemTitle,
  SyncnotesSwaggerExample,
} from '../syncnotes.constants.js';

export {
  PROBLEM_DETAILS_CONTENT_TYPE,
  SYNCNOTES_PROBLEM_CATEGORIES,
  type SyncnotesProblemCategory,
};

/** RFC 9457 Problem Details payload returned by SyncNotes error responses. */
export class SyncnotesProblemDetailsDto {
  @ApiProperty({
    example: SyncnotesSwaggerExample.PROBLEM_TYPE_CONFLICT,
    description:
      'URI reference identifying the structured problem category (RFC 9457).',
  })
  type!: string;

  @ApiProperty({
    example: SyncnotesProblemTitle.CONFLICT,
    description: 'Short human-readable summary of the error type.',
  })
  title!: string;

  @ApiProperty({
    type: 'integer',
    minimum: SyncnotesProblemDefaults.MIN_STATUS,
    maximum: SyncnotesProblemDefaults.MAX_STATUS,
    example: HttpStatus.CONFLICT,
    description: 'HTTP status code associated with the failure.',
  })
  status!: number;

  @ApiProperty({
    example: SyncnotesSwaggerExample.PROBLEM_DETAIL_IDEMPOTENCY,
    description: 'Safe, understandable error detail without sensitive data.',
  })
  detail!: string;

  @ApiProperty({
    example: SyncnotesSwaggerExample.IMPORT_PATH,
    description: 'Relative request path where the problem occurred.',
  })
  instance!: string;

  @ApiProperty({
    example: SyncnotesErrorCode.IDEMPOTENCY_KEY_CONFLICT,
    description:
      'Stable SyncNotes domain code distinguishing validation, permissions, ' +
      'conflicts, and dependency failures.',
  })
  code!: string;

  @ApiProperty({
    example: SyncnotesSwaggerExample.PROBLEM_DETAIL_IDEMPOTENCY,
    description:
      'Compatible alias for existing clients reading the message field.',
  })
  message!: string;

  @ApiProperty({
    enum: SYNCNOTES_PROBLEM_CATEGORIES,
    example: SyncnotesProblemCategory.CONFLICT,
    description: 'Explicit failure category for client error handling.',
  })
  category!: SyncnotesProblemCategory;

  @ApiProperty({
    example: SyncnotesSwaggerExample.REQUEST_ID,
    description: 'Correlation identifier of the request.',
  })
  requestId!: string;

  @ApiProperty({
    example: false,
    description:
      'Indicates whether the client may safely retry after a transient fault.',
  })
  retryable!: boolean;
}

/**
 * Checks whether an unknown error represents an unavailable persistence
 * dependency (Prisma initialization or transient connectivity errors).
 */
export function isSyncnotesDependencyUnavailableError(error: unknown): boolean {
  if (error instanceof Prisma.PrismaClientInitializationError) {
    return true;
  }

  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    return PRISMA_UNAVAILABLE_ERROR_CODES.has(error.code);
  }

  if (typeof error === 'object' && error !== null) {
    const record = error as { name?: unknown; code?: unknown };
    if (record.name === SyncnotesProblemDefaults.PRISMA_INIT_ERROR_NAME) {
      return true;
    }
    if (
      typeof record.code === 'string' &&
      PRISMA_UNAVAILABLE_ERROR_CODES.has(record.code)
    ) {
      return true;
    }
  }

  return false;
}

/**
 * Rethrows HTTP exceptions as-is and translates persistence availability
 * failures into a structured HTTP 503 ServiceUnavailableException.
 */
export function rethrowSyncnotesDependencyError(
  error: unknown,
  message: string = SyncnotesErrorMessage.PERSISTENCE_UNAVAILABLE,
): never {
  if (error instanceof HttpException) {
    throw error;
  }

  if (isSyncnotesDependencyUnavailableError(error)) {
    throw new ServiceUnavailableException({
      code: SyncnotesErrorCode.DEPENDENCY_UNAVAILABLE,
      message,
    });
  }

  throw error;
}

/** Builds a normalized RFC 9457 Problem Details object from an exception. */
export function buildSyncnotesProblemDetails(params: {
  exception: unknown;
  instance: string;
  requestId?: string | string[];
}): SyncnotesProblemDetailsDto {
  const requestId = resolveRequestId(params.requestId);
  const instance = sanitizeInstancePath(params.instance);
  const { exception } = params;

  if (exception instanceof HttpException) {
    const status = exception.getStatus();
    const rawResponse = exception.getResponse();
    const extracted = extractHttpExceptionPayload(rawResponse, status);
    const meta = resolveProblemMeta(status, extracted.code);

    return {
      type: `${SyncnotesProblemDefaults.TYPE_PREFIX}${meta.category}`,
      title: meta.title,
      status,
      detail: extracted.message,
      instance,
      code: extracted.code,
      message: extracted.message,
      category: meta.category,
      requestId,
      retryable: meta.retryable,
    };
  }

  if (isSyncnotesDependencyUnavailableError(exception)) {
    const message = SyncnotesErrorMessage.PERSISTENCE_UNAVAILABLE;
    return {
      type:
        `${SyncnotesProblemDefaults.TYPE_PREFIX}` +
        `${SyncnotesProblemCategory.DEPENDENCY}`,
      title: SyncnotesProblemTitle.DEPENDENCY_UNAVAILABLE,
      status: HttpStatus.SERVICE_UNAVAILABLE,
      detail: message,
      instance,
      code: SyncnotesErrorCode.DEPENDENCY_UNAVAILABLE,
      message,
      category: SyncnotesProblemCategory.DEPENDENCY,
      requestId,
      retryable: true,
    };
  }

  const message = SyncnotesErrorMessage.INTERNAL_SERVER_ERROR;
  return {
    type:
      `${SyncnotesProblemDefaults.TYPE_PREFIX}` +
      `${SyncnotesProblemCategory.INTERNAL}`,
    title: SyncnotesProblemTitle.INTERNAL_SERVER_ERROR,
    status: HttpStatus.INTERNAL_SERVER_ERROR,
    detail: message,
    instance,
    code: SyncnotesErrorCode.INTERNAL_SERVER_ERROR,
    message,
    category: SyncnotesProblemCategory.INTERNAL,
    requestId,
    retryable: false,
  };
}

/** NestJS exception filter converting SyncNotes errors to Problem Details. */
@Catch()
export class SyncnotesProblemDetailsFilter implements ExceptionFilter {
  private readonly logger = new Logger(SyncnotesProblemDetailsFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const http = host.switchToHttp();
    const request = http.getRequest<Request>();
    const response = http.getResponse<Response>();

    const rawRequestId =
      request.headers?.[SyncnotesHeader.REQUEST_ID] ??
      request.headers?.[SyncnotesHeader.CORRELATION_ID];

    const problem = buildSyncnotesProblemDetails({
      exception,
      instance:
        request.path ||
        request.url ||
        SyncnotesProblemDefaults.DEFAULT_INSTANCE,
      requestId: rawRequestId,
    });

    if (
      problem.status >= SyncnotesProblemDefaults.SERVER_ERROR_THRESHOLD &&
      !(exception instanceof HttpException)
    ) {
      this.logger.error(
        exception instanceof Error
          ? `${exception.name}: ${exception.message}`
          : SyncnotesErrorMessage.UNHANDLED_EXCEPTION,
        exception instanceof Error ? exception.stack : undefined,
      );
    }

    response
      .status(problem.status)
      .setHeader(SyncnotesHeader.CONTENT_TYPE, PROBLEM_DETAILS_CONTENT_TYPE)
      .setHeader(SyncnotesHeader.X_REQUEST_ID, problem.requestId)
      .json(problem);
  }
}

function extractHttpExceptionPayload(
  rawResponse: string | object,
  status: number,
): { code: string; message: string } {
  if (typeof rawResponse === 'string') {
    const trimmed = sanitizeDetail(rawResponse, defaultMessageForStatus(status));
    return {
      code: defaultCodeForStatus(status),
      message: trimmed,
    };
  }

  if (typeof rawResponse === 'object' && rawResponse !== null) {
    const record = rawResponse as Record<string, unknown>;
    const rawCode =
      typeof record.code === 'string' && record.code.trim().length > 0
        ? record.code.trim()
        : defaultCodeForStatus(status);

    let rawMessage: string | undefined;
    if (typeof record.detail === 'string' && record.detail.trim().length > 0) {
      rawMessage = record.detail;
    } else if (
      typeof record.message === 'string' &&
      record.message.trim().length > 0
    ) {
      rawMessage = record.message;
    } else if (Array.isArray(record.message)) {
      const parts = record.message.filter(
        (item): item is string =>
          typeof item === 'string' && item.trim().length > 0,
      );
      if (parts.length > 0) {
        rawMessage = parts.join('; ');
      }
    }

    return {
      code: rawCode,
      message: sanitizeDetail(rawMessage, defaultMessageForStatus(status)),
    };
  }

  return {
    code: defaultCodeForStatus(status),
    message: defaultMessageForStatus(status),
  };
}

function resolveProblemMeta(
  status: number,
  code: string,
): {
  category: SyncnotesProblemCategory;
  title: string;
  retryable: boolean;
} {
  switch (status) {
    case HttpStatus.BAD_REQUEST:
    case HttpStatus.UNPROCESSABLE_ENTITY:
      return {
        category: SyncnotesProblemCategory.VALIDATION,
        title: SyncnotesProblemTitle.VALIDATION_FAILED,
        retryable: false,
      };
    case HttpStatus.PAYLOAD_TOO_LARGE:
      return {
        category: SyncnotesProblemCategory.VALIDATION,
        title: SyncnotesProblemTitle.PAYLOAD_TOO_LARGE,
        retryable: false,
      };
    case HttpStatus.UNSUPPORTED_MEDIA_TYPE:
      return {
        category: SyncnotesProblemCategory.VALIDATION,
        title: SyncnotesProblemTitle.UNSUPPORTED_MEDIA_TYPE,
        retryable: false,
      };
    case HttpStatus.UNAUTHORIZED:
      return {
        category: SyncnotesProblemCategory.AUTHENTICATION,
        title: SyncnotesProblemTitle.AUTHENTICATION_REQUIRED,
        retryable: false,
      };
    case HttpStatus.FORBIDDEN:
      return {
        category: SyncnotesProblemCategory.AUTHORIZATION,
        title: SyncnotesProblemTitle.ACCESS_DENIED,
        retryable: false,
      };
    case HttpStatus.NOT_FOUND:
      return {
        category: SyncnotesProblemCategory.NOT_FOUND,
        title: SyncnotesProblemTitle.RESOURCE_NOT_FOUND,
        retryable: false,
      };
    case HttpStatus.CONFLICT:
      return {
        category: SyncnotesProblemCategory.CONFLICT,
        title: resolveConflictTitle(code),
        retryable: false,
      };
    case HttpStatus.TOO_MANY_REQUESTS:
      return {
        category: SyncnotesProblemCategory.RATE_LIMIT,
        title: SyncnotesProblemTitle.RATE_LIMITED,
        retryable: true,
      };
    case HttpStatus.SERVICE_UNAVAILABLE:
      return {
        category: SyncnotesProblemCategory.DEPENDENCY,
        title:
          code === SyncnotesErrorCode.SOURCE_UNAVAILABLE
            ? SyncnotesProblemTitle.SOURCE_UNAVAILABLE
            : SyncnotesProblemTitle.DEPENDENCY_UNAVAILABLE,
        retryable: true,
      };
    case HttpStatus.GATEWAY_TIMEOUT:
      return {
        category: SyncnotesProblemCategory.TIMEOUT,
        title: SyncnotesProblemTitle.PROCESSING_DEADLINE_EXCEEDED,
        retryable: true,
      };
    default:
      if (
        status >= SyncnotesProblemDefaults.MIN_STATUS &&
        status < SyncnotesProblemDefaults.SERVER_ERROR_THRESHOLD
      ) {
        return {
          category: SyncnotesProblemCategory.VALIDATION,
          title: SyncnotesProblemTitle.REQUEST_ERROR,
          retryable: false,
        };
      }
      return {
        category: SyncnotesProblemCategory.INTERNAL,
        title: SyncnotesProblemTitle.INTERNAL_SERVER_ERROR,
        retryable: false,
      };
  }
}

function resolveConflictTitle(code: string): string {
  if (code === SyncnotesErrorCode.IDEMPOTENCY_KEY_CONFLICT) {
    return SyncnotesProblemTitle.IDEMPOTENCY_CONFLICT;
  }
  if (code === SyncnotesErrorCode.VERSION_CONFLICT) {
    return SyncnotesProblemTitle.VERSION_CONFLICT;
  }
  return SyncnotesProblemTitle.CONFLICT;
}

function defaultCodeForStatus(status: number): string {
  switch (status) {
    case HttpStatus.BAD_REQUEST:
    case HttpStatus.UNPROCESSABLE_ENTITY:
      return SyncnotesErrorCode.INVALID_INPUT;
    case HttpStatus.UNAUTHORIZED:
      return SyncnotesErrorCode.AUTHENTICATION_REQUIRED;
    case HttpStatus.FORBIDDEN:
      return SyncnotesErrorCode.ACCESS_DENIED;
    case HttpStatus.NOT_FOUND:
      return SyncnotesErrorCode.RESOURCE_NOT_FOUND;
    case HttpStatus.CONFLICT:
      return SyncnotesErrorCode.CONFLICT;
    case HttpStatus.PAYLOAD_TOO_LARGE:
      return SyncnotesErrorCode.FILE_TOO_LARGE;
    case HttpStatus.UNSUPPORTED_MEDIA_TYPE:
      return SyncnotesErrorCode.UNSUPPORTED_FORMAT;
    case HttpStatus.TOO_MANY_REQUESTS:
      return SyncnotesErrorCode.RATE_LIMITED;
    case HttpStatus.SERVICE_UNAVAILABLE:
      return SyncnotesErrorCode.DEPENDENCY_UNAVAILABLE;
    case HttpStatus.GATEWAY_TIMEOUT:
      return SyncnotesErrorCode.PROCESSING_DEADLINE_EXCEEDED;
    default:
      return SyncnotesErrorCode.INTERNAL_SERVER_ERROR;
  }
}

function defaultMessageForStatus(status: number): string {
  switch (status) {
    case HttpStatus.BAD_REQUEST:
    case HttpStatus.UNPROCESSABLE_ENTITY:
      return SyncnotesErrorMessage.INVALID_INPUT;
    case HttpStatus.UNAUTHORIZED:
      return SyncnotesErrorMessage.AUTHENTICATION_REQUIRED;
    case HttpStatus.FORBIDDEN:
      return SyncnotesErrorMessage.ACCESS_DENIED;
    case HttpStatus.NOT_FOUND:
      return SyncnotesErrorMessage.RESOURCE_NOT_FOUND;
    case HttpStatus.CONFLICT:
      return SyncnotesErrorMessage.CONFLICT;
    case HttpStatus.PAYLOAD_TOO_LARGE:
      return SyncnotesErrorMessage.FILE_TOO_LARGE;
    case HttpStatus.UNSUPPORTED_MEDIA_TYPE:
      return SyncnotesErrorMessage.UNSUPPORTED_FORMAT;
    case HttpStatus.TOO_MANY_REQUESTS:
      return SyncnotesErrorMessage.RATE_LIMITED;
    case HttpStatus.SERVICE_UNAVAILABLE:
      return SyncnotesErrorMessage.DEPENDENCY_UNAVAILABLE;
    case HttpStatus.GATEWAY_TIMEOUT:
      return SyncnotesErrorMessage.PROCESSING_DEADLINE_EXCEEDED;
    default:
      return SyncnotesErrorMessage.INTERNAL_SERVER_ERROR;
  }
}

function sanitizeDetail(raw: string | undefined, fallback: string): string {
  if (typeof raw !== 'string') {
    return fallback;
  }
  const normalized = raw.trim();
  if (normalized.length === 0) {
    return fallback;
  }
  return normalized.slice(0, SyncnotesProblemDefaults.MAX_DETAIL_LENGTH);
}

function sanitizeInstancePath(rawPath: string): string {
  const withoutQuery = rawPath.split('?')[0]?.trim() ?? '';
  if (withoutQuery.length === 0) {
    return SyncnotesProblemDefaults.DEFAULT_INSTANCE;
  }
  return withoutQuery.startsWith('/') ? withoutQuery : `/${withoutQuery}`;
}

function resolveRequestId(raw?: string | string[]): string {
  const candidate = Array.isArray(raw) ? raw[0] : raw;
  if (typeof candidate === 'string') {
    const trimmed = candidate.trim();
    const isValidLength =
      trimmed.length > 0 &&
      trimmed.length <= SyncnotesProblemDefaults.MAX_REQUEST_ID_LENGTH;
    if (isValidLength && !hasControlCharacters(trimmed)) {
      return trimmed;
    }
  }
  return `${SyncnotesProblemDefaults.REQUEST_ID_PREFIX}${randomUUID()}`;
}

function hasControlCharacters(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (
      code < SyncnotesProblemDefaults.CONTROL_CHAR_MAX ||
      code === SyncnotesProblemDefaults.DEL_CHAR_CODE
    ) {
      return true;
    }
  }
  return false;
}
