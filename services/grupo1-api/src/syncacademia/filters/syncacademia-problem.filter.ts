import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { Request, Response } from 'express';
import { SyncacademiaProblemException } from '../errors/syncacademia-problem.exception.js';

interface RequestWithContext extends Request {
  requestId?: string;
}

const DEFAULT_CODE_BY_STATUS: Record<number, string> = {
  [HttpStatus.BAD_REQUEST]: 'BAD_REQUEST',
  [HttpStatus.UNAUTHORIZED]: 'AUTHENTICATION_REQUIRED',
  [HttpStatus.FORBIDDEN]: 'ACCESS_DENIED',
  [HttpStatus.NOT_FOUND]: 'RESOURCE_NOT_FOUND',
  [HttpStatus.CONFLICT]: 'VERSION_OR_IDEMPOTENCY_CONFLICT',
  [HttpStatus.PAYLOAD_TOO_LARGE]: 'FILE_TOO_LARGE',
  [HttpStatus.UNSUPPORTED_MEDIA_TYPE]: 'UNSUPPORTED_FORMAT',
  [HttpStatus.UNPROCESSABLE_ENTITY]: 'INVALID_OR_INSUFFICIENT_INPUT',
  [HttpStatus.TOO_MANY_REQUESTS]: 'RATE_LIMITED',
  [HttpStatus.SERVICE_UNAVAILABLE]: 'DEPENDENCY_UNAVAILABLE',
  [HttpStatus.GATEWAY_TIMEOUT]: 'PROCESSING_DEADLINE_EXCEEDED',
};

/**
 * Formatea las excepciones HTTP de SyncAcademia según el esquema Problem (RFC 7807) de OpenAPI.
 */
@Catch(HttpException)
export class SyncacademiaProblemExceptionFilter implements ExceptionFilter {
  catch(exception: HttpException, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const request = ctx.getRequest<RequestWithContext>();
    const response = ctx.getResponse<Response>();

    const status = exception.getStatus();
    const requestId = this.resolveRequestId(request);

    if (exception instanceof SyncacademiaProblemException) {
      response
        .status(status)
        .type('application/problem+json')
        .json({
          type: 'about:blank',
          title: exception.title,
          status,
          detail: exception.detail,
          instance: `/requests/${requestId}`,
          code: exception.code,
          requestId,
          retryable: exception.retryable,
        });
      return;
    }

    const exceptionResponse = exception.getResponse();
    const defaultCode =
      DEFAULT_CODE_BY_STATUS[status] ?? `HTTP_${String(status)}`;
    const { code, title, detail, retryable } = this.extractFields(
      exceptionResponse,
      exception.message,
      defaultCode,
      status,
    );

    response
      .status(status)
      .type('application/problem+json')
      .json({
        type: 'about:blank',
        title,
        status,
        detail,
        instance: `/requests/${requestId}`,
        code,
        requestId,
        retryable,
      });
  }

  private resolveRequestId(request: RequestWithContext): string {
    if (
      typeof request.requestId === 'string' &&
      request.requestId.trim().length > 0
    ) {
      return request.requestId.trim();
    }
    const header = request.headers['x-request-id'];
    if (
      typeof header === 'string' &&
      header.trim().length > 0 &&
      header.trim().length <= 128
    ) {
      return header.trim();
    }
    return randomUUID();
  }

  private extractFields(
    payload: string | object,
    fallbackMessage: string,
    defaultCode: string,
    status: number,
  ): { code: string; title: string; detail: string; retryable: boolean } {
    if (typeof payload === 'string') {
      return {
        code: defaultCode,
        title: defaultCode,
        detail: payload,
        retryable: status === 429 || status === 503 || status === 504,
      };
    }

    const record = payload as Record<string, unknown>;
    const code =
      typeof record.code === 'string' && record.code.trim().length > 0
        ? record.code.trim()
        : defaultCode;
    const title =
      typeof record.title === 'string' && record.title.trim().length > 0
        ? record.title.trim()
        : code;

    let detail = fallbackMessage;
    if (typeof record.detail === 'string' && record.detail.trim().length > 0) {
      detail = record.detail;
    } else if (Array.isArray(record.message)) {
      detail = record.message
        .filter((item): item is string => typeof item === 'string')
        .join('; ');
    } else if (
      typeof record.message === 'string' &&
      record.message.trim().length > 0
    ) {
      detail = record.message;
    }

    const retryable =
      typeof record.retryable === 'boolean'
        ? record.retryable
        : status === 429 || status === 503 || status === 504;

    return { code, title, detail, retryable };
  }
}
