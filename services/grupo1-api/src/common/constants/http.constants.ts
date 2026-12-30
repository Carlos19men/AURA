import { HttpStatus } from '@nestjs/common';

/** Standard HTTP header names used across API modules. */
export const HttpHeader = {
  AUTHORIZATION: 'authorization',
  IDEMPOTENCY_KEY: 'Idempotency-Key',
  IDEMPOTENCY_KEY_LOWER: 'idempotency-key',
  CONFIRMATION_ID: 'X-Confirmation-Id',
  CONFIRMATION_ID_LOWER: 'x-confirmation-id',
  REQUEST_ID: 'X-Request-Id',
  REQUEST_ID_LOWER: 'x-request-id',
  CORRELATION_ID_LOWER: 'x-correlation-id',
} as const;

export type HttpHeader = (typeof HttpHeader)[keyof typeof HttpHeader];

/** Common MIME types used across Group 1 HTTP contracts and fixtures. */
export const MimeType = {
  APPLICATION_PDF: 'application/pdf',
  IMAGE_PNG: 'image/png',
  PROBLEM_JSON: 'application/problem+json',
} as const;

export type MimeType = (typeof MimeType)[keyof typeof MimeType];

/** Standard operational health status values. */
export const HealthStatus = {
  OK: 'ok',
} as const;

export type HealthStatus = (typeof HealthStatus)[keyof typeof HealthStatus];

/** Completeness markers used in standard `{ data, meta }` API envelopes. */
export const ResponseCompleteness = {
  COMPLETE: 'complete',
  PARTIAL: 'partial',
} as const;

export type ResponseCompleteness =
  (typeof ResponseCompleteness)[keyof typeof ResponseCompleteness];

/** RFC 7807 Problem Details default constants. */
export const ProblemDefaults = {
  TYPE: 'about:blank',
  INSTANCE_PREFIX: '/requests/',
  FALLBACK_CODE_PREFIX: 'HTTP_',
  DETAIL_SEPARATOR: '; ',
} as const;

/** Security scheme name registered in the OpenAPI document builder. */
export const SWAGGER_BEARER_AUTH_NAME = 'platformBearer';

/** Maximum character length for header-based correlation and idempotency keys. */
export const MAX_HEADER_ID_LENGTH = 128;

/** Number of bytes in one kibibyte. */
export const BYTES_PER_KIB = 1024;

/** Number of bytes in one mebibyte. */
export const BYTES_PER_MIB = BYTES_PER_KIB * BYTES_PER_KIB;

/** Pattern matching a Bearer token inside an HTTP Authorization header. */
export const BEARER_TOKEN_PATTERN = /^Bearer\s+(.+)$/i;

/** Pattern matching a canonical RFC 4122 UUID (versions 1 through 5). */
export const UUID_V1_TO_V5_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/** HTTP status codes considered transient and retryable by default. */
export const RETRYABLE_HTTP_STATUS_CODES: ReadonlySet<number> = new Set<number>(
  [
    HttpStatus.TOO_MANY_REQUESTS,
    HttpStatus.SERVICE_UNAVAILABLE,
    HttpStatus.GATEWAY_TIMEOUT,
  ],
);
