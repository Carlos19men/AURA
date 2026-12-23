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

export const PROBLEM_DETAILS_CONTENT_TYPE =
  'application/problem+json; charset=utf-8';

export const SYNCNOTES_PROBLEM_CATEGORIES = [
  'validation',
  'authentication',
  'authorization',
  'not_found',
  'conflict',
  'rate_limit',
  'dependency',
  'timeout',
  'internal',
] as const;

export type SyncnotesProblemCategory =
  (typeof SYNCNOTES_PROBLEM_CATEGORIES)[number];

const MAX_REQUEST_ID_LENGTH = 128;
const MAX_DETAIL_LENGTH = 500;

const PRISMA_UNAVAILABLE_ERROR_CODES: ReadonlySet<string> = new Set([
  'P1000',
  'P1001',
  'P1002',
  'P1008',
  'P1017',
  'P2024',
]);

export class SyncnotesProblemDetailsDto {
  @ApiProperty({
    example: 'urn:aura:syncnotes:problem:conflict',
    description:
      'Referencia URI que identifica la categoría estructurada del problema (RFC 9457).',
  })
  type!: string;

  @ApiProperty({
    example: 'Conflict',
    description: 'Resumen legible del tipo de error.',
  })
  title!: string;

  @ApiProperty({
    type: 'integer',
    minimum: 400,
    maximum: 599,
    example: 409,
    description: 'Código de estado HTTP asociado al fallo.',
  })
  status!: number;

  @ApiProperty({
    example:
      'Idempotency-Key was already used for a different import request payload',
    description: 'Detalle seguro y comprensible del error sin datos sensibles.',
  })
  detail!: string;

  @ApiProperty({
    example: '/api/v1/syncnotes/materials/import',
    description: 'Ruta relativa de la petición donde ocurrió el problema.',
  })
  instance!: string;

  @ApiProperty({
    example: 'IDEMPOTENCY_KEY_CONFLICT',
    description:
      'Código estable de dominio SyncNotes que distingue validación, permisos, conflicto y dependencia.',
  })
  code!: string;

  @ApiProperty({
    example:
      'Idempotency-Key was already used for a different import request payload',
    description:
      'Alias compatible con clientes existentes que leen el campo message.',
  })
  message!: string;

  @ApiProperty({
    enum: SYNCNOTES_PROBLEM_CATEGORIES,
    example: 'conflict',
    description:
      'Categoría explícita del fallo (validation, authentication, authorization, not_found, conflict, dependency, timeout, rate_limit, internal).',
  })
  category!: SyncnotesProblemCategory;

  @ApiProperty({
    example: 'req-00000000-0000-4000-8000-000000000001',
    description: 'Identificador de correlación de la solicitud.',
  })
  requestId!: string;

  @ApiProperty({
    example: false,
    description:
      'Indica si el cliente puede reintentar la operación de forma segura tras un fallo transitorio.',
  })
  retryable!: boolean;
}

export function isSyncnotesDependencyUnavailableError(error: unknown): boolean {
  if (error instanceof Prisma.PrismaClientInitializationError) {
    return true;
  }

  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    return PRISMA_UNAVAILABLE_ERROR_CODES.has(error.code);
  }

  if (typeof error === 'object' && error !== null) {
    const record = error as { name?: unknown; code?: unknown };
    if (record.name === 'PrismaClientInitializationError') {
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

export function rethrowSyncnotesDependencyError(
  error: unknown,
  message = 'SyncNotes persistence dependency is temporarily unavailable',
): never {
  if (error instanceof HttpException) {
    throw error;
  }

  if (isSyncnotesDependencyUnavailableError(error)) {
    throw new ServiceUnavailableException({
      code: 'DEPENDENCY_UNAVAILABLE',
      message,
    });
  }

  throw error;
}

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
      type: `urn:aura:syncnotes:problem:${meta.category}`,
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
    const message =
      'SyncNotes persistence dependency is temporarily unavailable';
    return {
      type: 'urn:aura:syncnotes:problem:dependency',
      title: 'Dependency Unavailable',
      status: HttpStatus.SERVICE_UNAVAILABLE,
      detail: message,
      instance,
      code: 'DEPENDENCY_UNAVAILABLE',
      message,
      category: 'dependency',
      requestId,
      retryable: true,
    };
  }

  const message = 'An unexpected internal error occurred while processing the request';
  return {
    type: 'urn:aura:syncnotes:problem:internal',
    title: 'Internal Server Error',
    status: HttpStatus.INTERNAL_SERVER_ERROR,
    detail: message,
    instance,
    code: 'INTERNAL_SERVER_ERROR',
    message,
    category: 'internal',
    requestId,
    retryable: false,
  };
}

@Catch()
export class SyncnotesProblemDetailsFilter implements ExceptionFilter {
  private readonly logger = new Logger(SyncnotesProblemDetailsFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const http = host.switchToHttp();
    const request = http.getRequest<Request>();
    const response = http.getResponse<Response>();

    const rawRequestId =
      request.headers?.['x-request-id'] ??
      request.headers?.['x-correlation-id'];

    const problem = buildSyncnotesProblemDetails({
      exception,
      instance: request.path || request.url || '/api/v1/syncnotes',
      requestId: rawRequestId,
    });

    if (problem.status >= 500 && !(exception instanceof HttpException)) {
      this.logger.error(
        exception instanceof Error
          ? `${exception.name}: ${exception.message}`
          : 'Unhandled SyncNotes exception',
        exception instanceof Error ? exception.stack : undefined,
      );
    }

    response
      .status(problem.status)
      .setHeader('Content-Type', PROBLEM_DETAILS_CONTENT_TYPE)
      .setHeader('X-Request-Id', problem.requestId)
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
        category: 'validation',
        title: 'Validation Failed',
        retryable: false,
      };
    case HttpStatus.PAYLOAD_TOO_LARGE:
      return {
        category: 'validation',
        title: 'Payload Too Large',
        retryable: false,
      };
    case HttpStatus.UNSUPPORTED_MEDIA_TYPE:
      return {
        category: 'validation',
        title: 'Unsupported Media Type',
        retryable: false,
      };
    case HttpStatus.UNAUTHORIZED:
      return {
        category: 'authentication',
        title: 'Authentication Required',
        retryable: false,
      };
    case HttpStatus.FORBIDDEN:
      return {
        category: 'authorization',
        title: 'Access Denied',
        retryable: false,
      };
    case HttpStatus.NOT_FOUND:
      return {
        category: 'not_found',
        title: 'Resource Not Found',
        retryable: false,
      };
    case HttpStatus.CONFLICT:
      return {
        category: 'conflict',
        title:
          code === 'IDEMPOTENCY_KEY_CONFLICT'
            ? 'Idempotency Conflict'
            : code === 'VERSION_CONFLICT'
              ? 'Version Conflict'
              : 'Conflict',
        retryable: false,
      };
    case HttpStatus.TOO_MANY_REQUESTS:
      return {
        category: 'rate_limit',
        title: 'Rate Limited',
        retryable: true,
      };
    case HttpStatus.SERVICE_UNAVAILABLE:
      return {
        category: 'dependency',
        title:
          code === 'SOURCE_UNAVAILABLE'
            ? 'Source Unavailable'
            : 'Dependency Unavailable',
        retryable: true,
      };
    case HttpStatus.GATEWAY_TIMEOUT:
      return {
        category: 'timeout',
        title: 'Processing Deadline Exceeded',
        retryable: true,
      };
    default:
      if (status >= 400 && status < 500) {
        return {
          category: 'validation',
          title: 'Request Error',
          retryable: false,
        };
      }
      return {
        category: 'internal',
        title: 'Internal Server Error',
        retryable: false,
      };
  }
}

function defaultCodeForStatus(status: number): string {
  switch (status) {
    case HttpStatus.BAD_REQUEST:
    case HttpStatus.UNPROCESSABLE_ENTITY:
      return 'INVALID_INPUT';
    case HttpStatus.UNAUTHORIZED:
      return 'AUTHENTICATION_REQUIRED';
    case HttpStatus.FORBIDDEN:
      return 'ACCESS_DENIED';
    case HttpStatus.NOT_FOUND:
      return 'RESOURCE_NOT_FOUND';
    case HttpStatus.CONFLICT:
      return 'CONFLICT';
    case HttpStatus.PAYLOAD_TOO_LARGE:
      return 'FILE_TOO_LARGE';
    case HttpStatus.UNSUPPORTED_MEDIA_TYPE:
      return 'UNSUPPORTED_FORMAT';
    case HttpStatus.TOO_MANY_REQUESTS:
      return 'RATE_LIMITED';
    case HttpStatus.SERVICE_UNAVAILABLE:
      return 'DEPENDENCY_UNAVAILABLE';
    case HttpStatus.GATEWAY_TIMEOUT:
      return 'PROCESSING_DEADLINE_EXCEEDED';
    default:
      return 'INTERNAL_SERVER_ERROR';
  }
}

function defaultMessageForStatus(status: number): string {
  switch (status) {
    case HttpStatus.BAD_REQUEST:
    case HttpStatus.UNPROCESSABLE_ENTITY:
      return 'Request input failed validation';
    case HttpStatus.UNAUTHORIZED:
      return 'Valid requester identity is required';
    case HttpStatus.FORBIDDEN:
      return 'The requesting user is not authorized for this resource';
    case HttpStatus.NOT_FOUND:
      return 'The requested resource was not found';
    case HttpStatus.CONFLICT:
      return 'The request conflicts with the current resource state';
    case HttpStatus.PAYLOAD_TOO_LARGE:
      return 'The payload exceeds the configured maximum size';
    case HttpStatus.UNSUPPORTED_MEDIA_TYPE:
      return 'The media type or file format is not supported';
    case HttpStatus.TOO_MANY_REQUESTS:
      return 'Too many requests; retry later';
    case HttpStatus.SERVICE_UNAVAILABLE:
      return 'A required dependency is temporarily unavailable';
    case HttpStatus.GATEWAY_TIMEOUT:
      return 'The operation exceeded its processing deadline';
    default:
      return 'An unexpected internal error occurred while processing the request';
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
  return normalized.slice(0, MAX_DETAIL_LENGTH);
}

function sanitizeInstancePath(rawPath: string): string {
  const withoutQuery = rawPath.split('?')[0]?.trim() ?? '';
  if (withoutQuery.length === 0) {
    return '/api/v1/syncnotes';
  }
  return withoutQuery.startsWith('/') ? withoutQuery : `/${withoutQuery}`;
}

function resolveRequestId(raw?: string | string[]): string {
  const candidate = Array.isArray(raw) ? raw[0] : raw;
  if (typeof candidate === 'string') {
    const trimmed = candidate.trim();
    if (
      trimmed.length > 0 &&
      trimmed.length <= MAX_REQUEST_ID_LENGTH &&
      !hasControlCharacters(trimmed)
    ) {
      return trimmed;
    }
  }
  return `req-${randomUUID()}`;
}

function hasControlCharacters(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code < 0x20 || code === 0x7f) {
      return true;
    }
  }
  return false;
}
