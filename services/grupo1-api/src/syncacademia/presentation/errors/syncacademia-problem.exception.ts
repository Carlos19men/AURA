import { HttpException, HttpStatus } from '@nestjs/common';
import {
  ERROR_MESSAGES,
  type ErrorCode,
} from '../../syncacademia.constants.js';

/** Options accepted when constructing a SyncAcademia RFC 7807 problem error. */
export interface SyncacademiaProblemOptions {
  status: HttpStatus;
  code: ErrorCode;
  detail?: string;
  title?: string;
  retryable?: boolean;
}

/**
 * SyncAcademia HTTP exception aligned with the RFC 7807 Problem schema
 * published in the OpenAPI contract.
 */
export class SyncacademiaProblemException extends HttpException {
  readonly code: ErrorCode;
  readonly title: string;
  readonly detail: string;
  readonly retryable: boolean;

  constructor(options: SyncacademiaProblemOptions) {
    const title = options.title ?? options.code;
    const detail = options.detail ?? ERROR_MESSAGES[options.code];
    const retryable = options.retryable ?? false;

    super(
      {
        code: options.code,
        title,
        detail,
        retryable,
      },
      options.status,
    );

    this.code = options.code;
    this.title = title;
    this.detail = detail;
    this.retryable = retryable;
  }
}
