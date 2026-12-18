import { HttpException, HttpStatus } from '@nestjs/common';

export interface SyncacademiaProblemOptions {
  status: HttpStatus;
  code: string;
  detail: string;
  title?: string;
  retryable?: boolean;
}

/**
 * Excepción de dominio de SyncAcademia alineada al esquema Problem (RFC 7807) del contrato OpenAPI.
 */
export class SyncacademiaProblemException extends HttpException {
  readonly code: string;
  readonly title: string;
  readonly detail: string;
  readonly retryable: boolean;

  constructor(options: SyncacademiaProblemOptions) {
    const title = options.title ?? options.code;
    super(
      {
        code: options.code,
        title,
        detail: options.detail,
        retryable: options.retryable ?? false,
      },
      options.status,
    );
    this.code = options.code;
    this.title = title;
    this.detail = options.detail;
    this.retryable = options.retryable ?? false;
  }
}
