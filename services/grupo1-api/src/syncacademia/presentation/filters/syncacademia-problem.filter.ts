import {
  type ArgumentsHost,
  Catch,
  type ExceptionFilter,
  HttpException,
  HttpStatus,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import type { Request, Response } from 'express';
import {
  HttpHeader,
  MAX_HEADER_ID_LENGTH,
  MimeType,
  ProblemDefaults,
  RETRYABLE_HTTP_STATUS_CODES,
} from '../../../common/constants/http.constants.js';
import { ErrorCode } from '../../syncacademia.constants.js';
import { SyncacademiaProblemException } from '../errors/syncacademia-problem.exception.js';

interface RequestWithContext extends Request {
  requestId?: string;
}

interface ProblemFields {
  code: string;
  title: string;
  detail: string;
  retryable: boolean;
}

const DEFAULT_CODE_BY_STATUS: Record<number, ErrorCode> = {
  [HttpStatus.BAD_REQUEST]: ErrorCode.BAD_REQUEST,
  [HttpStatus.UNAUTHORIZED]: ErrorCode.AUTHENTICATION_REQUIRED,
  [HttpStatus.FORBIDDEN]: ErrorCode.ACCESS_DENIED,
  [HttpStatus.NOT_FOUND]: ErrorCode.RESOURCE_NOT_FOUND,
  [HttpStatus.CONFLICT]: ErrorCode.VERSION_OR_IDEMPOTENCY_CONFLICT,
  [HttpStatus.PAYLOAD_TOO_LARGE]: ErrorCode.FILE_TOO_LARGE,
  [HttpStatus.UNSUPPORTED_MEDIA_TYPE]: ErrorCode.UNSUPPORTED_FORMAT,
  [HttpStatus.UNPROCESSABLE_ENTITY]: ErrorCode.INVALID_OR_INSUFFICIENT_INPUT,
  [HttpStatus.TOO_MANY_REQUESTS]: ErrorCode.RATE_LIMITED,
  [HttpStatus.SERVICE_UNAVAILABLE]: ErrorCode.DEPENDENCY_UNAVAILABLE,
  [HttpStatus.GATEWAY_TIMEOUT]: ErrorCode.PROCESSING_DEADLINE_EXCEEDED,
};

/**
 * Formats HTTP exceptions thrown within SyncAcademia according to the RFC 7807
 * Problem Details schema published in the OpenAPI contract.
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
        .type(MimeType.PROBLEM_JSON)
        .json({
          type: ProblemDefaults.TYPE,
          title: exception.title,
          status,
          detail: exception.detail,
          instance: `${ProblemDefaults.INSTANCE_PREFIX}${requestId}`,
          code: exception.code,
          requestId,
          retryable: exception.retryable,
        });
      return;
    }

    const exceptionResponse = exception.getResponse();
    const defaultCode =
      DEFAULT_CODE_BY_STATUS[status] ??
      `${ProblemDefaults.FALLBACK_CODE_PREFIX}${String(status)}`;
    const fields = this.extractFields(
      exceptionResponse,
      exception.message,
      defaultCode,
      status,
    );

    response
      .status(status)
      .type(MimeType.PROBLEM_JSON)
      .json({
        type: ProblemDefaults.TYPE,
        title: fields.title,
        status,
        detail: fields.detail,
        instance: `${ProblemDefaults.INSTANCE_PREFIX}${requestId}`,
        code: fields.code,
        requestId,
        retryable: fields.retryable,
      });
  }

  private resolveRequestId(request: RequestWithContext): string {
    if (
      typeof request.requestId === 'string' &&
      request.requestId.trim().length > 0
    ) {
      return request.requestId.trim();
    }

    const header = request.headers[HttpHeader.REQUEST_ID_LOWER];
    const isValidHeader =
      typeof header === 'string' &&
      header.trim().length > 0 &&
      header.trim().length <= MAX_HEADER_ID_LENGTH;
    if (isValidHeader) {
      return header.trim();
    }

    return randomUUID();
  }

  private extractFields(
    payload: string | object,
    fallbackMessage: string,
    defaultCode: string,
    status: number,
  ): ProblemFields {
    const isRetryableStatus = RETRYABLE_HTTP_STATUS_CODES.has(status);

    if (typeof payload === 'string') {
      return {
        code: defaultCode,
        title: defaultCode,
        detail: payload,
        retryable: isRetryableStatus,
      };
    }

    const record = payload as Record<string, unknown>;
    const code = this.readNonEmptyString(record.code) ?? defaultCode;
    const title = this.readNonEmptyString(record.title) ?? code;
    const detail = this.resolveDetail(record, fallbackMessage);
    const retryable =
      typeof record.retryable === 'boolean'
        ? record.retryable
        : isRetryableStatus;

    return { code, title, detail, retryable };
  }

  private resolveDetail(
    record: Record<string, unknown>,
    fallbackMessage: string,
  ): string {
    const explicitDetail = this.readNonEmptyString(record.detail);
    if (explicitDetail) {
      return explicitDetail;
    }

    if (Array.isArray(record.message)) {
      return record.message
        .filter((item): item is string => typeof item === 'string')
        .join(ProblemDefaults.DETAIL_SEPARATOR);
    }

    return this.readNonEmptyString(record.message) ?? fallbackMessage;
  }

  private readNonEmptyString(value: unknown): string | undefined {
    if (typeof value !== 'string') {
      return undefined;
    }
    const trimmed = value.trim();
    return trimmed.length > 0 ? trimmed : undefined;
  }
}
