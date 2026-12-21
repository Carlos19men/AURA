import { randomUUID } from 'node:crypto';
import { Catch, HttpException, type ArgumentsHost, type ExceptionFilter } from '@nestjs/common';
import type { ServerResponse } from 'node:http';

export class Fault extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
  ) {
    super(code);
  }
}

@Catch()
export class ProblemFilter implements ExceptionFilter {
  catch(error: unknown, host: ArgumentsHost) {
    const response = host.switchToHttp().getResponse<ServerResponse>();
    const status =
      error instanceof Fault
        ? error.status
        : error instanceof HttpException
          ? error.getStatus()
          : error instanceof RangeError
            ? 422
            : 503;
    const code =
      error instanceof Fault ? error.code : status === 503 ? 'SERVICE_UNAVAILABLE' : 'INVALID_REQUEST';
    response.writeHead(status, { 'Content-Type': 'application/problem+json', 'Cache-Control': 'no-store' });
    response.end(
      JSON.stringify({
        type: 'about:blank',
        title: code.replaceAll('_', ' '),
        status,
        code,
        requestId: randomUUID(),
      }),
    );
  }
}

export function success<T>(
  data: T,
  warnings: string[] = [],
  missingFields: string[] = [],
  requestId: string = randomUUID(),
) {
  return {
    data,
    meta: {
      requestId,
      generatedAt: new Date().toISOString(),
      completeness: missingFields.length ? 'partial' : 'complete',
      warnings,
      missingFields,
    },
  };
}

export function validId(id: string) {
  return /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(id);
}
