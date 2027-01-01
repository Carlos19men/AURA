import { HttpStatus } from '@nestjs/common';
import {
  BYTES_PER_KIB,
  MimeType,
} from '../../common/constants/http.constants.js';

/** Base HTTP path of the SyncNotes controller. */
export const SYNCNOTES_BASE_PATH = 'api/v1/syncnotes';

/** Route segments exposed under SyncNotes (English controller paths). */
export const SyncnotesRoute = {
  MATERIALS: 'materials',
  MATERIAL_BY_ID: 'materials/:materialId',
  MATERIAL_CONTENT: 'materials/:materialId/content',
  MATERIAL_IMPORT: 'materials/import',
  MATERIAL_PERMISSIONS: 'materials/:materialId/permissions',
  MATERIAL_PERMISSION_BY_GRANTEE:
    'materials/:materialId/permissions/:granteeId',
  CONSULTATIONS: 'consultas',
  OPERATION_BY_ID: 'operations/:operationId',
} as const;

/** Spanish contract route aliases matching contracts/grupo1/syncnotes.openapi.json. */
export const SyncnotesContractRoute = {
  MATERIALS: 'materiales',
  MATERIAL_BY_ID: 'materiales/:materialId',
  MATERIAL_CONTENT: 'materiales/:materialId/contenido',
  OPERATION_BY_ID: 'operaciones/:operationId',
} as const;

/** Custom HTTP header names used by SyncNotes endpoints. */
export const SyncnotesHeader = {
  OWNER_ID: 'x-owner-id',
  SYNCNOTES_SCOPE: 'x-syncnotes-scope',
  SCOPES: 'x-scopes',
  CONFIRMATION_ID: 'x-confirmation-id',
  CORRELATION_ID: 'x-correlation-id',
  REQUEST_ID: 'x-request-id',
  IDEMPOTENCY_KEY: 'idempotency-key',
  CONTENT_TYPE: 'Content-Type',
  X_REQUEST_ID: 'X-Request-Id',
} as const;

/** HTTP query and route parameter names exposed by SyncNotes endpoints. */
export const SyncnotesParam = {
  MATERIAL_ID: 'materialId',
  GRANTEE_ID: 'granteeId',
  OPERATION_ID: 'operationId',
  OWNER_ID: 'ownerId',
  SUBJECT_ID: 'subjectId',
  PERIOD_ID: 'periodId',
  FORMAT: 'format',
  SOURCE_TYPE: 'sourceType',
  DOCUMENT_ID: 'documentId',
  SEARCH: 'search',
  ACCESS_ROLE: 'accessRole',
  VERSION_STATUS: 'versionStatus',
  SORT_BY: 'sortBy',
  SORT_ORDER: 'sortOrder',
  LIMIT: 'limit',
  CURSOR: 'cursor',
  VERSION_ID: 'versionId',
  VERSION_NUMBER: 'versionNumber',
  EXPECTED_VERSION: 'expectedVersion',
  CONFIRM: 'confirm',
} as const;

/** MIME types accepted by SyncNotes import requests. */
export const SYNCNOTES_XLSX_MIME_TYPE =
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
export const SYNCNOTES_MARKDOWN_MIME_TYPE = 'text/markdown';

/** Content-Type header value for RFC 9457 Problem Details responses. */
export const PROBLEM_DETAILS_CONTENT_TYPE =
  `${MimeType.PROBLEM_JSON}; charset=utf-8`;

/** JSON content type key used in OpenAPI response definitions. */
export const JSON_CONTENT_TYPE = 'application/json';

/** Minimum technical file size in bytes (1 KiB). */
export const MIN_IMPORT_FILE_SIZE_BYTES = BYTES_PER_KIB;

/** Reusable HTTP status constants referenced by Swagger metadata. */
export const SyncnotesHttpStatus = {
  PAYLOAD_TOO_LARGE: HttpStatus.PAYLOAD_TOO_LARGE,
  UNSUPPORTED_MEDIA_TYPE: HttpStatus.UNSUPPORTED_MEDIA_TYPE,
  CONFLICT: HttpStatus.CONFLICT,
} as const;
