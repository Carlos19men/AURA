import { type ArgumentsHost, Catch, type ExceptionFilter, HttpException, Logger } from '@nestjs/common';
import { type ApiRequest, type ApiResponse, requestIdOf } from './http.js';

const PROBLEMS = {
  AUTHENTICATION_REQUIRED: { status: 401, retryable: false, detail: 'Falta una credencial válida para este servicio.' },
  ACCESS_DENIED: { status: 403, retryable: false, detail: 'La identidad no tiene permiso para esta operación.' },
  EXTERNAL_AUTHORIZATION_REQUIRED: { status: 403, retryable: false, detail: 'Falta la autorización del proveedor externo.' },
  RESOURCE_NOT_FOUND: { status: 404, retryable: false, detail: 'El recurso no existe o no es visible para esta identidad.' },
  VERSION_OR_IDEMPOTENCY_CONFLICT: { status: 409, retryable: false, detail: 'La versión o la clave de idempotencia no corresponde a esta solicitud.' },
  STATE_CONFLICT: { status: 409, retryable: false, detail: 'El estado actual del recurso no admite la operación.' },
  PAYLOAD_TOO_LARGE: { status: 413, retryable: false, detail: 'La entrada supera el tamaño máximo.' },
  INVALID_OR_INSUFFICIENT_INPUT: { status: 422, retryable: false, detail: 'La entrada es inválida o insuficiente.' },
  RATE_LIMITED: { status: 429, retryable: true, detail: 'Se superó la frecuencia permitida.' },
  INTERNAL_ERROR: { status: 500, retryable: true, detail: 'Error interno. Informar al Grupo 2 con el requestId.' },
  DEPENDENCY_UNAVAILABLE: { status: 503, retryable: true, detail: 'Una dependencia no está disponible.' },
  PROCESSING_DEADLINE_EXCEEDED: { status: 504, retryable: true, detail: 'Se agotó el plazo de la llamada.' },
} as const;

export type ProblemCode = keyof typeof PROBLEMS;

export interface FieldError {
  path: string;
  message: string;
}

export class ProblemException extends Error {
  constructor(
    readonly code: ProblemCode,
    readonly options: { errors?: FieldError[]; retryAfterSeconds?: number } = {},
  ) {
    super(code);
  }
}

const CODE_BY_HTTP_STATUS: Record<number, ProblemCode> = {
  404: 'RESOURCE_NOT_FOUND',
  413: 'PAYLOAD_TOO_LARGE',
};

function toProblem(exception: unknown): ProblemException {
  if (exception instanceof ProblemException) return exception;
  if (!(exception instanceof HttpException) || exception.getStatus() >= 500) return new ProblemException('INTERNAL_ERROR');
  return new ProblemException(CODE_BY_HTTP_STATUS[exception.getStatus()] ?? 'INVALID_OR_INSUFFICIENT_INPUT');
}

@Catch()
export class ProblemFilter implements ExceptionFilter {
  private readonly logger = new Logger(ProblemFilter.name);

  catch(exception: unknown, host: ArgumentsHost) {
    const http = host.switchToHttp();
    const response = http.getResponse<ApiResponse>();
    const requestId = requestIdOf(http.getRequest<ApiRequest>());
    const { code, options } = toProblem(exception);
    const { status, retryable, detail } = PROBLEMS[code];

    // The message can carry user data, so only the type and the request id are logged.
    if (code === 'INTERNAL_ERROR') {
      this.logger.error(`requestId=${requestId} type=${exception instanceof Error ? exception.name : typeof exception}`);
    }
    response.setHeader('X-Request-Id', requestId);
    if (status === 401) response.setHeader('WWW-Authenticate', 'Bearer');
    if (options.retryAfterSeconds !== undefined) response.setHeader('Retry-After', String(options.retryAfterSeconds));
    response.status(status).type('application/problem+json').send(
      JSON.stringify({
        type: 'about:blank',
        title: code,
        status,
        detail,
        instance: `/requests/${encodeURIComponent(requestId)}`,
        code,
        requestId,
        retryable,
        ...(options.errors ? { errors: options.errors } : {}),
      }),
    );
  }
}

/** What a log may say about a failure. Its message can carry user data. */
export function failureType(error: unknown) {
  if (error instanceof ProblemException) return error.code;
  return error instanceof Error ? error.name : typeof error;
}
