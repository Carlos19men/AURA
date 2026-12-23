import { HttpStatus } from '@nestjs/common';
import {
  BYTES_PER_KIB,
  MAX_HEADER_ID_LENGTH,
  MimeType,
} from '../common/constants/http.constants.js';

/** Base HTTP path of the SyncNotes controller. */
export const SYNCNOTES_BASE_PATH = 'api/v1/syncnotes';

/** Route segments exposed under SyncNotes (Spanish segments preserved per contract). */
export const SyncnotesRoute = {
  MATERIALS: 'materials',
  MATERIAL_BY_ID: 'materials/:materialId',
  MATERIAL_CONTENT: 'materials/:materialId/content',
  MATERIAL_IMPORT: 'materials/import',
  CONSULTATIONS: 'consultas',
  OPERATION_BY_ID: 'operations/:operationId',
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

/** Content-Type header value for RFC 9457 Problem Details responses. */
export const PROBLEM_DETAILS_CONTENT_TYPE =
  `${MimeType.PROBLEM_JSON}; charset=utf-8`;

/** JSON content type key used in OpenAPI response definitions. */
export const JSON_CONTENT_TYPE = 'application/json';

/** RFC 9457 Problem Details constants for SyncNotes. */
export const SyncnotesProblemDefaults = {
  TYPE_PREFIX: 'urn:aura:syncnotes:problem:',
  REQUEST_ID_PREFIX: 'req-',
  DEFAULT_INSTANCE: `/${SYNCNOTES_BASE_PATH}`,
  MAX_REQUEST_ID_LENGTH: MAX_HEADER_ID_LENGTH,
  MAX_DETAIL_LENGTH: 500,
  MIN_STATUS: 400,
  MAX_STATUS: 599,
  SERVER_ERROR_THRESHOLD: 500,
  CONTROL_CHAR_MAX: 0x20,
  DEL_CHAR_CODE: 0x7f,
  PRISMA_INIT_ERROR_NAME: 'PrismaClientInitializationError',
} as const;

/** Allowed problem categories exposed in SyncNotes Problem Details responses. */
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

/** Problem category union type derived from {@link SYNCNOTES_PROBLEM_CATEGORIES}. */
export type SyncnotesProblemCategory =
  (typeof SYNCNOTES_PROBLEM_CATEGORIES)[number];

/** Named problem category constants. */
export const SyncnotesProblemCategory = {
  VALIDATION: 'validation',
  AUTHENTICATION: 'authentication',
  AUTHORIZATION: 'authorization',
  NOT_FOUND: 'not_found',
  CONFLICT: 'conflict',
  RATE_LIMIT: 'rate_limit',
  DEPENDENCY: 'dependency',
  TIMEOUT: 'timeout',
  INTERNAL: 'internal',
} as const;

/** Problem Details titles returned for SyncNotes errors. */
export const SyncnotesProblemTitle = {
  VALIDATION_FAILED: 'Validation Failed',
  PAYLOAD_TOO_LARGE: 'Payload Too Large',
  UNSUPPORTED_MEDIA_TYPE: 'Unsupported Media Type',
  AUTHENTICATION_REQUIRED: 'Authentication Required',
  ACCESS_DENIED: 'Access Denied',
  RESOURCE_NOT_FOUND: 'Resource Not Found',
  IDEMPOTENCY_CONFLICT: 'Idempotency Conflict',
  VERSION_CONFLICT: 'Version Conflict',
  CONFLICT: 'Conflict',
  RATE_LIMITED: 'Rate Limited',
  SOURCE_UNAVAILABLE: 'Source Unavailable',
  DEPENDENCY_UNAVAILABLE: 'Dependency Unavailable',
  PROCESSING_DEADLINE_EXCEEDED: 'Processing Deadline Exceeded',
  REQUEST_ERROR: 'Request Error',
  INTERNAL_SERVER_ERROR: 'Internal Server Error',
} as const;

/** Prisma error codes indicating a temporary persistence dependency outage. */
export const PRISMA_UNAVAILABLE_ERROR_CODES: ReadonlySet<string> = new Set([
  'P1000',
  'P1001',
  'P1002',
  'P1008',
  'P1017',
  'P2024',
]);

/** Stable, machine-readable error codes used by SyncNotes presentation layer. */
export const SyncnotesErrorCode = {
  INVALID_INPUT: 'INVALID_INPUT',
  AUTHENTICATION_REQUIRED: 'AUTHENTICATION_REQUIRED',
  ACCESS_DENIED: 'ACCESS_DENIED',
  RESOURCE_NOT_FOUND: 'RESOURCE_NOT_FOUND',
  CONFLICT: 'CONFLICT',
  IDEMPOTENCY_KEY_CONFLICT: 'IDEMPOTENCY_KEY_CONFLICT',
  VERSION_CONFLICT: 'VERSION_CONFLICT',
  FILE_TOO_LARGE: 'FILE_TOO_LARGE',
  UNSUPPORTED_FORMAT: 'UNSUPPORTED_FORMAT',
  RATE_LIMITED: 'RATE_LIMITED',
  SOURCE_UNAVAILABLE: 'SOURCE_UNAVAILABLE',
  DEPENDENCY_UNAVAILABLE: 'DEPENDENCY_UNAVAILABLE',
  PROCESSING_DEADLINE_EXCEEDED: 'PROCESSING_DEADLINE_EXCEEDED',
  INTERNAL_SERVER_ERROR: 'INTERNAL_SERVER_ERROR',
  MATERIAL_NOT_AUTHORIZED: 'MATERIAL_NOT_AUTHORIZED',
  OPERATION_NOT_AUTHORIZED: 'OPERATION_NOT_AUTHORIZED',
  IMPORT_PROCESSING_FAILED: 'IMPORT_PROCESSING_FAILED',
  MATERIAL_NOT_FOUND: 'MATERIAL_NOT_FOUND',
  MATERIAL_NOT_ACTIVE: 'MATERIAL_NOT_ACTIVE',
  MATERIAL_VERSION_NOT_FOUND: 'MATERIAL_VERSION_NOT_FOUND',
  CONTENT_BLOCK_NOT_FOUND: 'CONTENT_BLOCK_NOT_FOUND',
  OPERATION_NOT_FOUND: 'OPERATION_NOT_FOUND',
  MATERIAL_REVOKED: 'MATERIAL_REVOKED',
  MATERIAL_ARCHIVED: 'MATERIAL_ARCHIVED',
  DOCUMENT_NOT_AUTHORIZED: 'DOCUMENT_NOT_AUTHORIZED',
  IMPORT_NOT_REGISTERED: 'IMPORT_NOT_REGISTERED',
  INVALID_IMPORT_SOURCE: 'INVALID_IMPORT_SOURCE',
  INVALID_IMPORT_METADATA: 'INVALID_IMPORT_METADATA',
  MATERIAL_NOT_PDF: 'MATERIAL_NOT_PDF',
  MATERIAL_NOT_XLSX: 'MATERIAL_NOT_XLSX',
  LEGACY_XLS_NOT_SUPPORTED: 'LEGACY_XLS_NOT_SUPPORTED',
  MACROS_NOT_ALLOWED: 'MACROS_NOT_ALLOWED',
  CORRUPTED_DOCUMENT: 'CORRUPTED_DOCUMENT',
  DOCUMENT_PROTECTED: 'DOCUMENT_PROTECTED',
  MISSING_ACADEMIC_ASSOCIATION: 'MISSING_ACADEMIC_ASSOCIATION',
  PDF_DOCUMENT_UNAVAILABLE: 'PDF_DOCUMENT_UNAVAILABLE',
  PDF_EXTRACTION_FAILED: 'PDF_EXTRACTION_FAILED',
  XLSX_DOCUMENT_UNAVAILABLE: 'XLSX_DOCUMENT_UNAVAILABLE',
  XLSX_EXTRACTION_FAILED: 'XLSX_EXTRACTION_FAILED',
  SOURCE_VERSION_PROCESSING: 'SOURCE_VERSION_PROCESSING',
  SOURCE_VERSION_NOT_FOUND: 'SOURCE_VERSION_NOT_FOUND',
  NORMALIZATION_UNSUPPORTED_SOURCE: 'NORMALIZATION_UNSUPPORTED_SOURCE',
  NORMALIZATION_SOURCE_FAILED: 'NORMALIZATION_SOURCE_FAILED',
  NORMALIZATION_IDEMPOTENCY_CONFLICT: 'NORMALIZATION_IDEMPOTENCY_CONFLICT',
  NORMALIZATION_INSUFFICIENT_CONTENT: 'NORMALIZATION_INSUFFICIENT_CONTENT',
  NORMALIZATION_FAILED: 'NORMALIZATION_FAILED',
  NORMALIZED_VERSION_NOT_FOUND: 'NORMALIZED_VERSION_NOT_FOUND',
  MATERIAL_MISMATCH: 'MATERIAL_MISMATCH',
  INVALID_IDEMPOTENCY_KEY: 'INVALID_IDEMPOTENCY_KEY',
  INVALID_PURPOSE: 'INVALID_PURPOSE',
  INVALID_DOCUMENT_REFERENCE: 'INVALID_DOCUMENT_REFERENCE',
  INVALID_FILE_NAME: 'INVALID_FILE_NAME',
  MEDIA_TYPE_EXTENSION_MISMATCH: 'MEDIA_TYPE_EXTENSION_MISMATCH',
  INVALID_FILE_SIZE: 'INVALID_FILE_SIZE',
  FILE_TOO_SMALL: 'FILE_TOO_SMALL',
  INVALID_METADATA: 'INVALID_METADATA',
  INVALID_VERSION_SELECTOR: 'INVALID_VERSION_SELECTOR',
  CURSOR_ACTOR_MISMATCH: 'CURSOR_ACTOR_MISMATCH',
  CURSOR_STATE_MISMATCH: 'CURSOR_STATE_MISMATCH',
  INVALID_FILTER: 'INVALID_FILTER',
  INVALID_LIMIT: 'INVALID_LIMIT',
  INVALID_CURSOR: 'INVALID_CURSOR',
  CONFIRMATION_REQUIRED: 'CONFIRMATION_REQUIRED',
  INVALID_CONFIRMATION_ID: 'INVALID_CONFIRMATION_ID',
  EXPECTED_VERSION_REQUIRED: 'EXPECTED_VERSION_REQUIRED',
  INVALID_EXPECTED_VERSION: 'INVALID_EXPECTED_VERSION',
  IDEMPOTENCY_KEY_REQUIRED: 'IDEMPOTENCY_KEY_REQUIRED',
} as const;

/** Default human-readable English error messages for SyncNotes HTTP responses. */
export const SyncnotesErrorMessage = {
  INVALID_INPUT: 'Request input failed validation',
  AUTHENTICATION_REQUIRED: 'Valid requester identity is required',
  ACCESS_DENIED: 'The requesting user is not authorized for this resource',
  RESOURCE_NOT_FOUND: 'The requested resource was not found',
  CONFLICT: 'The request conflicts with the current resource state',
  FILE_TOO_LARGE: 'The payload exceeds the configured maximum size',
  UNSUPPORTED_FORMAT: 'The media type or file format is not supported',
  RATE_LIMITED: 'Too many requests; retry later',
  DEPENDENCY_UNAVAILABLE: 'A required dependency is temporarily unavailable',
  PERSISTENCE_UNAVAILABLE:
    'SyncNotes persistence dependency is temporarily unavailable',
  PROCESSING_DEADLINE_EXCEEDED: 'The operation exceeded its processing deadline',
  INTERNAL_SERVER_ERROR:
    'An unexpected internal error occurred while processing the request',
  CONFLICTING_ACTOR_IDENTIFIERS: 'Conflicting actor identifiers provided',
  UNHANDLED_EXCEPTION: 'Unhandled SyncNotes exception',
  UNSUPPORTED_PDF_XLSX: 'Only PDF and XLSX documents are supported',
  ASYNC_IMPORT_FAILED: 'Asynchronous import processing failed',
  MATERIAL_NOT_FOUND: 'Study material was not found',
  MATERIAL_NOT_OWNED: 'The material does not belong to the requesting user',
  MATERIAL_NOT_AUTHORIZED_ACCESS:
    'The requesting user is not authorized to access this material',
  OPERATION_NOT_OWNED: 'The operation does not belong to the requesting user',
  RETIRE_OWNER_ONLY:
    'Only the material owner is authorized to retire this material',
  ACTOR_IDENTITY_REQUIRED:
    'A valid requesting user identity is required; client scopes alone do ' +
    'not grant access',
  MATERIAL_VERSION_NOT_FOUND: 'Material version was not found',
  CONTENT_BLOCK_NOT_FOUND: 'Content block was not found',
  OPERATION_NOT_FOUND: 'Processing operation was not found',
  MATERIAL_REVOKED:
    'This study material has been revoked and is no longer accessible',
  MATERIAL_ARCHIVED:
    'This study material is archived and is no longer accessible',
  DOCUMENT_NOT_OWNED: 'The document does not belong to the requesting user',
  IMPORT_NOT_REGISTERED: 'Import was not registered',
  IDEMPOTENCY_DIFFERENT_WRITE:
    'Idempotency-Key was already used for a different write operation',
  IDEMPOTENCY_DIFFERENT_IMPORT:
    'Idempotency-Key was already used for a different import request',
  IDEMPOTENCY_DIFFERENT_RETIRE:
    'Idempotency-Key was already used for a different retirement request',
  IDEMPOTENCY_USED_BY_OPERATION:
    'Idempotency-Key was already used by an existing processing operation',
  RETIRE_CONCURRENT_STATE_CHANGE:
    'Material could not be retired due to a concurrent state change',
  MATERIAL_NOT_ACTIVE_PDF: 'Material is not active for PDF extraction',
  MATERIAL_NOT_ACTIVE_XLSX: 'Material is not active for XLSX extraction',
  MATERIAL_NOT_ACTIVE_NORM:
    'Material is not active for content normalization',
  INVALID_IMPORT_SOURCE_MISSING: 'Persisted material source is missing',
  INVALID_IMPORT_SOURCE_REF_MISSING:
    'Persisted material source reference is missing',
  INVALID_IMPORT_METADATA:
    'Persisted material source metadata is missing or invalid',
  MATERIAL_NOT_PDF: 'Material source is not a validated PDF document',
  MATERIAL_NOT_XLSX: 'Material source is not a validated XLSX workbook',
  LEGACY_XLS_NOT_SUPPORTED:
    'Legacy .xls workbooks are not supported; only .xlsx is allowed',
  MACROS_NOT_ALLOWED: 'Macro-enabled workbooks are not allowed',
  WORKBOOK_MACROS_NOT_ALLOWED: 'Workbooks containing macros are not allowed',
  CORRUPTED_DOCUMENT: 'Corrupted documents cannot be extracted',
  DOCUMENT_PROTECTED:
    'Encrypted or password-protected documents are not supported',
  MISSING_ACADEMIC_ASSOCIATION:
    'Study material must preserve subjectId and periodId association before ' +
    'XLSX extraction',
  PDF_BINARY_UNAVAILABLE:
    'No PDF binary content or authorized document reader was provided',
  PDF_READ_FAILED:
    'Authorized PDF content could not be read from document storage',
  PDF_EXTRACTION_FAILED: 'PDF content extraction failed',
  PDF_PERSIST_FAILED: 'Unexpected error while persisting PDF extraction',
  XLSX_BINARY_UNAVAILABLE:
    'No XLSX binary content or authorized document reader was provided',
  XLSX_READ_FAILED:
    'Authorized XLSX content could not be read from document storage',
  XLSX_EXTRACTION_FAILED: 'XLSX content extraction failed',
  XLSX_PERSIST_FAILED: 'Unexpected error while persisting XLSX extraction',
  SOURCE_VERSION_PROCESSING:
    'Source extraction version is still processing and cannot be normalized ' +
    'yet',
  NORMALIZATION_UNSUPPORTED_SOURCE:
    'Unable to determine a supported source format (pdf or xlsx) for ' +
    'normalization',
  NORMALIZATION_SOURCE_FAILED:
    'Source extraction version failed and produced no blocks',
  MATERIAL_MISMATCH:
    'Extraction result materialId does not match the target study material',
  SOURCE_VERSION_NOT_FOUND: 'Source extraction version was not found',
  SOURCE_VERSION_WRONG_MATERIAL:
    'Source extraction version does not belong to this material',
  NO_EXTRACTED_VERSION_AVAILABLE:
    'No extracted material version is available for normalization',
  NORMALIZED_VERSION_NOT_FOUND: 'Normalized material version was not found',
  NO_NORMALIZED_VERSION_FOR_MATERIAL:
    'No normalized version was found for this study material',
  NORMALIZATION_IDEMPOTENCY_CONFLICT:
    'Idempotency key was already used for a different normalization payload',
  NORMALIZATION_FAILED: 'Content normalization could not be completed',
  NORMALIZATION_DEFAULT_FAILED: 'Content normalization failed',
  NORMALIZATION_PERSIST_FAILED:
    'Unexpected error while persisting normalized fragments',
  INVALID_IDEMPOTENCY_KEY:
    'Idempotency key must be a non-empty string up to 128 characters',
  REQUEST_BODY_MUST_BE_OBJECT: 'Request body must be a JSON object',
  FILE_SIZE_REQUIRED: 'fileSize is required',
  INVALID_PURPOSE: 'The import purpose is not supported',
  INVALID_DOCUMENT_REFERENCE_URL:
    'documentId must be a document reference, not a URL',
  INVALID_DOCUMENT_REFERENCE: 'documentId is not a valid document reference',
  INVALID_FILE_NAME: 'fileName must be a valid file name without path segments',
  MEDIA_TYPE_MUST_BE_STRING: 'mediaType must be a string',
  EXTENSION_MUST_BE_STRING: 'extension must be a string',
  MEDIA_TYPE_NOT_EMPTY: 'mediaType must not be empty when provided',
  EXTENSION_NOT_EMPTY: 'extension must not be empty when provided',
  MEDIA_TYPE_EXTENSION_MISMATCH:
    'mediaType and extension must refer to the same document format',
  FILE_NAME_EXTENSION_MISMATCH:
    'fileName extension must match the declared mediaType and extension',
  INVALID_FILE_SIZE: 'fileSize must be a positive integer representing bytes',
  METADATA_MUST_BE_OBJECT: 'metadata must be a JSON object',
  METADATA_TITLE_NON_EMPTY:
    'metadata.title must be a non-empty string when provided',
  METADATA_VISIBILITY_PRIVATE:
    'Imported materials must start with private visibility',
  METADATA_CORRUPTED_BOOLEAN: 'metadata.corrupted must be a boolean',
  CORRUPTED_DOCUMENT_IMPORT: 'Corrupted documents cannot be imported',
  METADATA_HAS_MACROS_BOOLEAN: 'metadata.hasMacros must be a boolean',
  MACROS_NOT_ALLOWED_IMPORT: 'Documents containing macros are not allowed',
  METADATA_SHEET_COUNT_MIN:
    'metadata.sheetCount must be an integer greater than or equal to 1',
  METADATA_SHEET_NAMES_NON_EMPTY:
    'metadata.sheetNames must be a non-empty array of sheet names',
  METADATA_SHEET_COUNT_MISMATCH:
    'metadata.sheetCount must match metadata.sheetNames length',
  METADATA_PAGE_COUNT_MIN:
    'metadata.pageCount must be an integer greater than or equal to 1',
  VERSION_ID_NOT_STRING: 'versionId must be a single non-empty string',
  VERSION_NUMBER_INVALID: 'versionNumber must be a positive integer',
  VERSION_SELECTOR_MUTUALLY_EXCLUSIVE:
    'Specify either versionId or versionNumber, not both',
  CURSOR_ACTOR_MISMATCH:
    'Cursor is bound to a different user and cannot be reused',
  CURSOR_STATE_MISMATCH:
    'Cursor does not match the requested filters or sort order',
  INVALID_CURSOR: 'Pagination cursor is invalid or tampered',
  CONFIRMATION_SINGLE_TRUE:
    'Explicit retirement confirmation must be a single true value',
  CONFIRMATION_MUST_BE_TRUE:
    'Explicit retirement confirmation is required ' +
    '(confirm must be true when provided)',
  CONFIRMATION_HEADER_REQUIRED:
    'Explicit retirement confirmation header X-Confirmation-Id is required',
  CONFIRMATION_ID_NOT_STRING:
    'X-Confirmation-Id header must be a single non-empty string',
  CONFIRMATION_HEADER_EMPTY:
    'Explicit retirement confirmation header X-Confirmation-Id must not be ' +
    'empty',
  EXPECTED_VERSION_REQUIRED:
    'expectedVersion query parameter is required and must be a positive ' +
    'integer',
  EXPECTED_VERSION_INVALID: 'expectedVersion must be a positive integer',
  EXPECTED_VERSION_MIN: 'expectedVersion must be a positive integer (>= 1)',
  IDEMPOTENCY_KEY_REQUIRED:
    'Idempotency-Key header is required for write operations',
} as const;

/** Typed builders for SyncNotes error messages with interpolated values. */
export const SyncnotesErrorMessageBuilder = {
  versionIdLength: (maxLength: number): string =>
    `versionId must be between 1 and ${maxLength} characters`,
  filterNotString: (field: string): string =>
    `${field} must be a single non-empty string`,
  filterLength: (field: string, maxLength: number): string =>
    `${field} must be between 1 and ${maxLength} characters`,
  filterAllowedValues: (field: string, allowed: readonly string[]): string =>
    `${field} must be one of: ${allowed.join(', ')}`,
  limitRange: (min: number, max: number): string =>
    `limit must be an integer between ${min} and ${max}`,
  confirmationIdLength: (maxLength: number): string =>
    `X-Confirmation-Id must be between 1 and ${maxLength} printable characters`,
  idempotencyKeyNotString: (maxLength: number): string =>
    'Idempotency-Key must be a single non-empty string up to ' +
    `${maxLength} characters`,
  idempotencyKeyInvalid: (maxLength: number): string =>
    'Idempotency-Key must be a non-empty string up to ' +
    `${maxLength} printable characters`,
} as const;

/** Canonical operation name literals used in idempotency payloads. */
export const SyncnotesOperationName = {
  IMPORT: 'import',
} as const;

/** Material version status literals exposed in DTOs. */
export const SyncnotesVersionStatusValue = {
  PROCESSING: 'processing',
  READY: 'ready',
  FAILED: 'failed',
} as const;

/** Limits and cryptographic defaults for material list cursors and filters. */
export const SyncnotesMaterialListLimits = {
  CURSOR_VERSION: 1,
  CURSOR_IV_BYTES: 12,
  CURSOR_AUTH_TAG_BYTES: 16,
  MAX_CURSOR_LENGTH: 2048,
  MAX_IDENTIFIER_FILTER_LENGTH: 128,
  MAX_SEARCH_FILTER_LENGTH: 200,
  FALLBACK_CURSOR_SECRET: 'syncnotes-local-opaque-cursor-secret-v1',
  CURSOR_KEY_PREFIX: 'syncnotes-material-list-cursor:',
} as const;

/** Validation bounds for material retirement requests. */
export const SyncnotesRetirementLimits = {
  MAX_CONFIRMATION_ID_LENGTH: 128,
  MAX_IDEMPOTENCY_KEY_LENGTH: 128,
  MIN_CONCURRENCY_VERSION: 1,
} as const;

/** Default explanatory texts returned by logical material retirement. */
export const SyncnotesRetirementText = {
  PURGE_POLICY_SUMMARY:
    'Logical retirement applied immediately (status REVOKED). Physical purge ' +
    'of internal records and external originals is not performed by this ' +
    'endpoint and remains pending platform custody and retention policy.',
  DERIVED_PRODUCTS_NOTE:
    'Derived study products (guides/transcriptions) are not enabled in this ' +
    'phase; any future derived product referencing this material must remain ' +
    'blocked while status is REVOKED.',
} as const;

/** Maximum length for truncated extraction and normalization error messages. */
export const MAX_ERROR_MESSAGE_LENGTH = 500;

/** Default service metadata returned by the SyncNotes health endpoint. */
export const SyncnotesHealthDefaults = {
  SERVICE_NAME: 'g1.syncnotes',
  MODULE: 'syncnotes',
} as const;

/** Prisma error code for unique constraint violations. */
export const PRISMA_UNIQUE_CONSTRAINT_ERROR_CODE = 'P2002';

/** Default worksheet name fallback when XLSX metadata omits one. */
export const DEFAULT_XLSX_SHEET_NAME = 'Sheet1';

/** Correlation ID prefixes generated when callers omit one. */
export const SyncnotesCorrelationPrefix = {
  DEFAULT: 'corr-',
  RETIRE: 'corr-retire-',
} as const;

/** Prefix used to construct automatic normalization idempotency keys. */
export const NORMALIZATION_IDEMPOTENCY_KEY_PREFIX = 'normalize:';

/** Hash algorithm used for content checksums in SyncNotes extraction. */
export const SYNCNOTES_CHECKSUM_ALGORITHM = 'sha256';

/** Fallback message when a caught persistence error is not an Error instance. */
export const UNKNOWN_ERROR_MESSAGE = 'unknown error';

/** Substring identifying macro-enabled Office spreadsheet MIME types. */
export const XLSX_MACRO_ENABLED_MEDIA_TOKEN = 'macroenabled';

/** Legacy XLS MIME types explicitly rejected by SyncNotes XLSX extraction. */
export const LEGACY_XLS_MEDIA_TYPES: ReadonlySet<string> = new Set([
  'application/vnd.ms-excel',
  'application/msexcel',
  'application/x-msexcel',
]);

/** Supported and rejected spreadsheet/document format literals. */
export const SyncnotesFormat = {
  PDF: 'pdf',
  XLSX: 'xlsx',
  XLS: 'xls',
  XLSM: 'xlsm',
} as const;

/** Supported and rejected spreadsheet/document file extension literals. */
export const SyncnotesExtension = {
  PDF: '.pdf',
  XLSX: '.xlsx',
  XLS: '.xls',
  XLSM: '.xlsm',
} as const;

/** Sort direction literals used in Prisma queries and cursors. */
export const SyncnotesSortOrder = {
  ASC: 'asc',
  DESC: 'desc',
} as const;

/** Effective access role literals exposed in SyncNotes responses. */
export const SyncnotesAccessRole = {
  OWNER: 'OWNER',
  VIEWER: 'VIEWER',
} as const;

/** Result reference kind literals used in operation status responses. */
export const SyncnotesResultRefKind = {
  MATERIAL: 'material',
} as const;

/** Extraction/normalization pipeline status literals. */
export const SyncnotesPipelineStatus = {
  EXTRACTED: 'extracted',
  NORMALIZED: 'normalized',
  INSUFFICIENT_CONTENT: 'insufficient_content',
  FAILED: 'failed',
} as const;

/** DTO operation status literals. */
export const SyncnotesOperationStatusValue = {
  QUEUED: 'queued',
  PROCESSING: 'processing',
  SUCCEEDED: 'succeeded',
  FAILED: 'failed',
} as const;

/** Lowercase revoked state literal aligned with the OpenAPI contract. */
export const SyncnotesMaterialState = {
  REVOKED: 'revoked',
} as const;

/** Supported normalized content block kind literals. */
export const SyncnotesNormalizedKind = {
  HEADING: 'heading',
  PARAGRAPH: 'paragraph',
  CODE: 'code',
  MATH: 'math',
  TABLE: 'table',
} as const;

/** Allowed import purposes declared in material import requests. */
export const SYNCNOTES_IMPORT_PURPOSES = [
  'study',
  'private_study',
  'academic_notes',
  'course_material',
] as const;

/** Allowed MIME types for material import requests. */
export const SYNCNOTES_ALLOWED_MEDIA_TYPES = [
  MimeType.APPLICATION_PDF,
  SYNCNOTES_XLSX_MIME_TYPE,
] as const;

/** Allowed file extensions for material import requests. */
export const SYNCNOTES_ALLOWED_EXTENSIONS = ['.pdf', '.xlsx'] as const;

/** Supported source formats for listing filters. */
export const SYNCNOTES_MATERIAL_FORMATS = ['pdf', 'xlsx'] as const;
export type SyncnotesMaterialFormat =
  (typeof SYNCNOTES_MATERIAL_FORMATS)[number];

/** Supported material source types. */
export const SYNCNOTES_MATERIAL_SOURCE_TYPES = [
  'UPLOAD',
  'EXTERNAL_REFERENCE',
] as const;
export type SyncnotesMaterialSourceType =
  (typeof SYNCNOTES_MATERIAL_SOURCE_TYPES)[number];

/** Access role filter values accepted when listing materials. */
export const SYNCNOTES_MATERIAL_ACCESS_ROLES = ['owner', 'viewer'] as const;
export type SyncnotesMaterialAccessRoleFilter =
  (typeof SYNCNOTES_MATERIAL_ACCESS_ROLES)[number];

/** Allowed version lifecycle statuses. */
export const SYNCNOTES_MATERIAL_VERSION_STATUSES = [
  'processing',
  'ready',
  'failed',
] as const;
export type SyncnotesMaterialVersionStatus =
  (typeof SYNCNOTES_MATERIAL_VERSION_STATUSES)[number];

/** Allowed sort fields when listing materials. */
export const SYNCNOTES_MATERIAL_SORT_FIELDS = [
  'createdAt',
  'updatedAt',
  'title',
] as const;
export type SyncnotesMaterialSortField =
  (typeof SYNCNOTES_MATERIAL_SORT_FIELDS)[number];

/** Allowed sort directions when listing materials. */
export const SYNCNOTES_MATERIAL_SORT_ORDERS = ['asc', 'desc'] as const;
export type SyncnotesMaterialSortOrder =
  (typeof SYNCNOTES_MATERIAL_SORT_ORDERS)[number];

/** Allowed content block types persisted for study materials. */
export const SYNCNOTES_CONTENT_BLOCK_TYPES = [
  'TEXT',
  'CODE',
  'FORMULA',
  'TABLE',
] as const;
export type SyncnotesContentBlockType =
  (typeof SYNCNOTES_CONTENT_BLOCK_TYPES)[number];

/** Allowed answer statuses returned by consultation endpoints. */
export const SYNCNOTES_CONSULTATION_ANSWER_STATUSES = [
  'answered',
  'insufficient_evidence',
] as const;
export type SyncnotesConsultationAnswerStatus =
  (typeof SYNCNOTES_CONSULTATION_ANSWER_STATUSES)[number];

/** Allowed asynchronous processing operation statuses. */
export const SYNCNOTES_OPERATION_STATUSES = [
  'queued',
  'processing',
  'succeeded',
  'failed',
] as const;
export type SyncnotesOperationStatus =
  (typeof SYNCNOTES_OPERATION_STATUSES)[number];

/** Material lifecycle statuses persisted in Prisma. */
export const SYNCNOTES_MATERIAL_STATUSES = [
  'ACTIVE',
  'ARCHIVED',
  'REVOKED',
] as const;
export type SyncnotesMaterialStatus =
  (typeof SYNCNOTES_MATERIAL_STATUSES)[number];

/** Material visibility enum values for Swagger metadata. */
export const SYNCNOTES_MATERIAL_VISIBILITIES = ['PRIVATE', 'SHARED'] as const;

/** Active-only material status values for Swagger metadata. */
export const SYNCNOTES_ACTIVE_MATERIAL_STATUS = ['ACTIVE'] as const;

/** Revoked-only material status values for Swagger metadata. */
export const SYNCNOTES_REVOKED_MATERIAL_STATUS = ['REVOKED'] as const;

/** Lowercase revoked state aligned with OpenAPI Withdrawn contract. */
export const SYNCNOTES_REVOKED_MATERIAL_STATE = ['revoked'] as const;

/** Queued-only operation status value for accepted import responses. */
export const SYNCNOTES_QUEUED_OPERATION_STATUS = ['queued'] as const;

/** Effective access role enum values for Swagger metadata. */
export const SYNCNOTES_ACCESS_ROLES = ['OWNER', 'VIEWER'] as const;

/** Operation result reference kind enum values. */
export const SYNCNOTES_RESULT_REF_KINDS = ['material'] as const;

/** Retirement purge policy mode constant. */
export const SYNCNOTES_RETIREMENT_PURGE_POLICY_MODE =
  'logical_retirement_only' as const;

/** Retirement purge policy status constant. */
export const SYNCNOTES_RETIREMENT_PURGE_POLICY_STATUS =
  'not_performed_pending_custody_policy' as const;

/** Pagination limits for listing study materials. */
export const DEFAULT_LIST_MATERIALS_LIMIT = 20;
export const MIN_LIST_MATERIALS_LIMIT = 1;
export const MAX_LIST_MATERIALS_LIMIT = 100;

/** Question and citation bounds for consultation requests. */
export const MIN_CONSULTATION_QUESTION_LENGTH = 1;
export const MAX_CONSULTATION_QUESTION_LENGTH = 2000;
export const DEFAULT_MAX_CONSULTATION_CITATIONS = 5;
export const MIN_CONSULTATION_CITATIONS = 1;
export const MAX_CONSULTATION_CITATIONS = 10;

/** Minimum technical file size in bytes (1 KiB). */
export const MIN_IMPORT_FILE_SIZE_BYTES = BYTES_PER_KIB;

/** Common field length bounds used in OpenAPI metadata. */
export const SyncnotesFieldBounds = {
  MIN_ID_LENGTH: 1,
  MAX_ID_LENGTH: 128,
  MAX_SEARCH_LENGTH: 200,
  MIN_VERSION_NUMBER: 1,
  MIN_BLOCK_COUNT: 0,
  MIN_ORDINAL: 0,
  MIN_HEADING_LEVEL: 1,
  MAX_HEADING_LEVEL: 6,
} as const;

/** Swagger tag and extension constants for SyncNotes. */
export const SYNCNOTES_SWAGGER_TAG = 'SyncNotes';

/** OpenAPI extension keys used by SyncNotes endpoints. */
export const SyncnotesSwaggerExtension = {
  AGENT: 'x-agent',
  CONFIRMATION_POLICY: 'x-confirmation-policy',
  CONFIRMATION_EXPLICIT: 'explicit',
} as const;

/** Agent aliases registered under the x-agent OpenAPI extension. */
export const SyncnotesAgentAlias = {
  CONSULT_NOTES: 'syncnotes_consultar_apuntes',
  CONSULT_CONTENT: 'syncnotes_consultar_contenido',
  RETIRE_MATERIAL: 'syncnotes_retirar_material',
} as const;

/** Reusable HTTP status constants referenced by Swagger metadata. */
export const SyncnotesHttpStatus = {
  PAYLOAD_TOO_LARGE: HttpStatus.PAYLOAD_TOO_LARGE,
  UNSUPPORTED_MEDIA_TYPE: HttpStatus.UNSUPPORTED_MEDIA_TYPE,
  CONFLICT: HttpStatus.CONFLICT,
} as const;

/** OpenAPI example values used in DTOs and controller responses. */
export const SyncnotesSwaggerExample = {
  MATERIAL_ID: '00000000-0000-4000-8000-000000000001',
  OWNER_ID: '00000000-0000-4000-8000-000000000101',
  OWNER_EXTERNAL_ID: 'student-example-01',
  OWNER_DISPLAY_NAME: 'Estudiante Ejemplo',
  SOURCE_ID: '00000000-0000-4000-8000-000000000201',
  OPERATION_ID: '00000000-0000-4000-8000-000000000010',
  VERSION_ID: '00000000-0000-4000-8000-000000000302',
  BLOCK_ID: '00000000-0000-4000-8000-000000000401',
  DOCUMENT_ID: 'document-001',
  DOCUMENT_ID_XLSX: 'document-002',
  SUBJECT_ID: 'subject-calculo-1',
  PERIOD_ID: 'period-2026-1',
  TITLE_PDF: 'Apuntes de Cálculo I',
  TITLE_XLSX: 'Tabla de ejercicios',
  SEARCH_TERM: 'Cálculo',
  FILE_NAME_PDF: 'apuntes-calculo-1.pdf',
  FILE_NAME_XLSX: 'ejercicios-calculo-1.xlsx',
  FILE_SIZE_PDF: 245760,
  FILE_SIZE_XLSX: 65536,
  PAGE_COUNT_PDF: 12,
  SHEET_COUNT_XLSX: 2,
  QUESTION_SUPPORTED: '¿Qué relaciona el teorema fundamental del cálculo?',
  QUESTION_DTO: '¿Qué explica el teorema fundamental del cálculo?',
  QUESTION_INSUFFICIENT: '¿Cuáles son las fases de la mitosis celular?',
  EXCERPT_SAMPLE:
    'El teorema fundamental del cálculo relaciona derivación e integración.',
  ANSWER_SAMPLE:
    'Según "Apuntes de Cálculo I" (page:1#block:1): ' +
    'El teorema fundamental del cálculo relaciona derivación e integración.',
  ANSWER_INSUFFICIENT:
    'Evidencia insuficiente en los materiales autorizados para responder ' +
    'la pregunta.',
  PARTIAL_LIMITATION:
    'Cobertura parcial: 1 material autorizado en el alcance no está ' +
    'disponible para consulta ("Guía Complementaria" ' +
    '[fuente en procesamiento]); la respuesta puede estar incompleta.',
  INSUFFICIENT_LIMITATION_1:
    'Los fragmentos autorizados consultados no contienen evidencia ' +
    'suficiente para responder la pregunta sin inventar información.',
  INSUFFICIENT_LIMITATION_2:
    'Información faltante en el material autorizado para los términos ' +
    'consultados: fases, mitosis, celular.',
  CREATED_AT: '2026-12-12T10:00:00.000Z',
  STARTED_AT: '2026-12-12T10:00:01.000Z',
  COMPLETED_AT: '2026-12-12T10:00:02.000Z',
  UPDATED_AT: '2026-12-12T10:05:00.000Z',
  EXPIRES_AT: '2026-12-19T10:00:00.000Z',
  VERSION_CREATED_AT: '2026-12-12T10:01:00.000Z',
  VERSION_V2_CREATED_AT: '2026-12-12T10:02:00.000Z',
  RETIRED_AT: '2026-12-14T14:30:00.000Z',
  EVENT_OCCURRED_AT: '2026-12-14T16:30:00.000Z',
  CHECKSUM_V1: 'sha256-example-checksum',
  CHECKSUM_V2: 'sha256-example-v2',
  LOCATOR_PDF: 'page:1#block:1',
  LOCATOR_READABLE: 'page 1, block 1',
  CURSOR_TOKEN: 'opaque-cursor-token-example',
  CONFIRMATION_ID: 'confirm-retire-001',
  IDEMPOTENCY_KEY_RETIRE: 'idem-retire-001',
  REQUEST_ID: 'req-00000000-0000-4000-8000-000000000001',
  EVENT_ID: 'evt-sn-8f1c9a2e4b6d0f3a7c5e1b9d2a4c6e8f',
  CORRELATION_ID: 'corr-00000000-0000-4000-8000-000000000099',
  EVENT_OPERATION_ID: '00000000-0000-4000-8000-000000000201',
  PROBLEM_TYPE_CONFLICT: 'urn:aura:syncnotes:problem:conflict',
  PROBLEM_DETAIL_IDEMPOTENCY:
    'Idempotency-Key was already used for a different import request payload',
  MATERIAL_URL:
    '/api/v1/syncnotes/materials/00000000-0000-4000-8000-000000000001',
  CONTENT_URL:
    '/api/v1/syncnotes/materials/00000000-0000-4000-8000-000000000001/content',
  CONTENT_URL_V1:
    '/api/v1/syncnotes/materials/00000000-0000-4000-8000-000000000001' +
    '/content?versionNumber=1',
  CONTENT_URL_V2:
    '/api/v1/syncnotes/materials/00000000-0000-4000-8000-000000000001' +
    '/content?versionNumber=2',
  OPERATION_URL:
    '/api/v1/syncnotes/operations/00000000-0000-4000-8000-000000000010',
  IMPORT_PATH: '/api/v1/syncnotes/materials/import',
  LANGUAGE_ES: 'es',
  KIND_PARAGRAPH: 'paragraph',
  FORMAT_PDF: 'pdf',
  EXT_PDF: '.pdf',
  EXT_XLSX: '.xlsx',
  PURPOSE_STUDY: 'study',
  PURPOSE_COURSE_MATERIAL: 'course_material',
  DERIVED_PRODUCTS_NOTE:
    'Derived study products (guides/transcriptions) are not enabled in this ' +
    'phase; any future derived product referencing this material must remain ' +
    'blocked while status is REVOKED.',
  PURGE_POLICY_SUMMARY:
    'Logical retirement applied immediately (status REVOKED). Physical purge ' +
    'of internal records and external originals is not performed by this ' +
    'endpoint and remains pending platform custody and retention policy.',
} as const;

/** English OpenAPI summaries and descriptions for SyncNotes endpoints and DTOs. */
export const SyncnotesSwaggerText = {
  HEALTH_SUMMARY: 'Check whether the SyncNotes module is loaded.',
  HEALTH_OK_DESCRIPTION: 'Operational status of the SyncNotes module.',

  OWNER_HEADER_DESC:
    'UUID or external identifier of the requester (alternative to ownerId ' +
    'query parameter). Client scopes alone do not grant access.',
  SCOPE_HEADER_DESC:
    'Optional. Client-declared scopes evaluated only as context; they never ' +
    'replace ownership or explicit VIEWER permission checks.',
  OWNER_QUERY_DESC:
    'UUID or external identifier of the requester when omitted from the ' +
    'x-owner-id header.',
  OWNER_QUERY_ALT_DESC:
    'UUID or external identifier of the requester when omitted from the ' +
    'x-owner-id header or body.',
  OWNER_QUERY_OWNER_DESC:
    'UUID or external identifier of the owning user when omitted from the ' +
    'x-owner-id header.',
  UNAUTHORIZED_DESC:
    'Missing or invalid requester identity; client scopes alone do not ' +
    'grant access.',
  FORBIDDEN_LIST_DESC:
    'Unrecognized requester, conflicting identifiers, or cursor belonging ' +
    'to another user.',
  FORBIDDEN_MATERIAL_DESC:
    'Access denied: caller lacks ownership or explicit VIEWER permission, ' +
    'sent conflicting identifiers, or material is ARCHIVED/REVOKED.',
  MATERIAL_NOT_FOUND_DESC: 'Material not found.',
  MATERIAL_ID_PARAM_DESC: 'UUID identifier of the study material.',
  SUBJECT_ID_FILTER_DESC: 'Exact filter by subject (AND-combined).',
  PERIOD_ID_FILTER_DESC: 'Exact filter by academic period (AND-combined).',
  FORMAT_FILTER_DESC: 'Filter by source format (pdf or xlsx, AND-combined).',
  SOURCE_TYPE_FILTER_DESC:
    'Filter by source origin type (UPLOAD or EXTERNAL_REFERENCE).',
  DOCUMENT_ID_FILTER_DESC: 'Exact filter by source documentId reference.',
  SEARCH_FILTER_DESC:
    'Case-insensitive search over authorized material titles.',
  ACCESS_ROLE_FILTER_DESC:
    'Filter authorized materials by effective role (owner or viewer).',
  VERSION_STATUS_FILTER_DESC:
    'Filter by version status (processing, ready, or failed).',
  SORT_BY_DESC: 'Primary stable sort field (default createdAt).',
  SORT_ORDER_DESC: 'Stable sort direction (asc or desc, default desc).',
  LIMIT_DESC:
    `Maximum items per page (${MIN_LIST_MATERIALS_LIMIT} to ` +
    `${MAX_LIST_MATERIALS_LIMIT}, default ${DEFAULT_LIST_MATERIALS_LIMIT}).`,
  CURSOR_DESC:
    'Opaque cursor returned in nextCursor by a previous page; bound to ' +
    'actor, filters, and sort order.',

  LIST_SUMMARY:
    'List authorized academic materials with AND-combined filters and ' +
    'opaque cursor pagination.',
  LIST_DESCRIPTION:
    'Applies requester authorization before evaluating filters (only ACTIVE ' +
    'materials owned by the user or explicitly shared with USER + VIEWER; ' +
    'excludes ARCHIVED and REVOKED). Combines filters with AND, sorts ' +
    'deterministically with id tie-breaking, limits results from 1 to 100 ' +
    '(default 20), and binds the opaque cursor to actor, filters, and order.',
  LIST_OK_DESC:
    'Page of authorized material cards with items, nextCursor, and hasMore.',
  LIST_UNPROCESSABLE_DESC:
    'Limit out of range (1..100), invalid filter/sort, tampered cursor, or ' +
    'mismatched filters/order for the cursor.',
  LIST_EXAMPLE_FIRST_PAGE: 'First page with more results',
  LIST_EXAMPLE_LAST_PAGE: 'Last page with no more results',

  CONSULT_SUMMARY:
    'Answer extractive questions with verifiable citations over authorized ' +
    'blocks or declare insufficient evidence.',
  CONSULT_DESCRIPTION:
    'Deterministically evaluates a 1-2000 character question strictly over ' +
    'persisted ContentBlock entries in the latest READY version of ACTIVE ' +
    'materials authorized via MaterialAccessService. Returns HTTP 200 with ' +
    'answerStatus=answered and traceable citations when supported, or ' +
    'answerStatus=insufficient_evidence with empty citations and explicit ' +
    'limitations otherwise.',
  CONSULT_OK_DESC:
    'Deterministic consultation result (answered or insufficient_evidence).',
  CONSULT_FORBIDDEN_DESC:
    'Unrecognized requester, conflicting identifiers, or unauthorized, ' +
    'archived, or revoked explicit materialId.',
  CONSULT_NOT_FOUND_DESC: 'Specific material (materialId) not found.',
  CONSULT_UNPROCESSABLE_DESC:
    'Missing, empty, or out-of-range question (1-2000 chars), or invalid ' +
    'optional filters.',
  CONSULT_UNAVAILABLE_DESC:
    'Consultation source unavailable (SOURCE_UNAVAILABLE) or persistence/' +
    'identity dependency unavailable (DEPENDENCY_UNAVAILABLE).',
  CONSULT_EXAMPLE_SUPPORTED: 'Question with supported evidence',
  CONSULT_EXAMPLE_INSUFFICIENT:
    'Question without backing in authorized material',
  CONSULT_EXAMPLE_ANSWERED: 'Answer with authorized evidence and citation',
  CONSULT_EXAMPLE_PARTIAL:
    'Answer with partial coverage and explicit limitations',
  CONSULT_EXAMPLE_NO_EVIDENCE: 'Explicit insufficient evidence declaration',

  IMPORT_SUMMARY:
    'Validate, register, and queue an authorized reference for private ' +
    'asynchronous ingestion.',
  IMPORT_DESCRIPTION:
    'Validates required metadata, PDF/XLSX format consistency, and size ' +
    'limits before persisting a queued operation processed outside the HTTP ' +
    'request. Supports idempotent deduplication via Idempotency-Key and ' +
    'emits syncnotes.material.indexado.v1 on success.',
  IMPORT_IDEMPOTENCY_DESC:
    'Idempotency key (1-128 printable chars). Reusing it with a different ' +
    'payload or actor returns HTTP 409 IDEMPOTENCY_KEY_CONFLICT.',
  IMPORT_CORRELATION_DESC:
    'Optional. Correlation identifier (alternative: x-request-id) ' +
    'propagated to the syncnotes.material.indexado.v1 domain event.',
  IMPORT_ACCEPTED_DESC:
    'Reference validated, operation persisted as queued, and scheduled for ' +
    'asynchronous processing. Poll statusUrl for progress.',
  IMPORT_FORBIDDEN_DESC:
    'Unauthorized owner or document already associated with another owner.',
  IMPORT_CONFLICT_DESC:
    'Idempotency conflict: Idempotency-Key reused with another request or ' +
    'user within the active window (IDEMPOTENCY_KEY_CONFLICT).',
  IMPORT_PAYLOAD_TOO_LARGE_DESC:
    'File size exceeds the configured maximum limit.',
  IMPORT_UNSUPPORTED_MEDIA_DESC:
    'Unsupported MIME type or file extension (only macro-free PDF and XLSX).',
  IMPORT_UNPROCESSABLE_DESC:
    'Missing metadata, invalid reference, MIME/extension mismatch, or ' +
    'invalid Idempotency-Key.',
  IMPORT_UNAVAILABLE_DESC:
    'Persistence dependency temporarily unavailable ' +
    '(DEPENDENCY_UNAVAILABLE).',

  CONTENT_SUMMARY:
    'Retrieve authorized blocks and source locators for a study material ' +
    'version.',
  CONTENT_DESCRIPTION:
    'Protected content endpoint (citation target; not exposed as a general ' +
    'chat tool). Applies MaterialAccessService authorization and returns ' +
    'metadata, served version, available versions, sources, and ordered ' +
    'blocks with preserved sourceLocator values.',
  CONTENT_VERSION_ID_DESC:
    'Optional. UUID of a specific version belonging to the authorized ' +
    'material (mutually exclusive with versionNumber).',
  CONTENT_VERSION_NUM_DESC:
    'Optional. Positive integer version number. When omitted with ' +
    'versionId, the latest READY version is served.',
  CONTENT_OK_DESC:
    'Structured material content with served version, sources, blocks, and ' +
    'traceable sourceLocator metadata.',
  CONTENT_NOT_FOUND_DESC:
    'Material not found or requested/READY version does not exist.',
  CONTENT_UNPROCESSABLE_DESC:
    'Invalid version selector (non-positive versionNumber or both ' +
    'versionId and versionNumber supplied).',
  CONTENT_EXAMPLE_PDF: 'PDF content with page locator and traceability',

  DETAIL_SUMMARY:
    'Retrieve the authorized detail card of a material with its versions ' +
    'and traceable sources.',
  DETAIL_DESCRIPTION:
    'Applies MaterialAccessService authorization (owner or explicit USER + ' +
    'VIEWER on ACTIVE material). Returns metadata, current version, ' +
    'available versions, and registered sources.',
  DETAIL_OK_DESC:
    'Complete authorized material detail with current version, available ' +
    'versions, and traceable sources.',
  DETAIL_EXAMPLE: 'Authorized material detail with versions and source',

  RETIRE_SUMMARY:
    'Logically retire a study material (status REVOKED) and immediately ' +
    'revoke all access.',
  RETIRE_DESCRIPTION:
    'Only the material owner may retire it. Requires explicit confirmation ' +
    '(X-Confirmation-Id header; confirm query flag must be true if sent) ' +
    'and optimistic concurrency check (expectedVersion >= 1). Emits ' +
    'syncnotes.material.retirado.v1 without deleting physical records.',
  RETIRE_PARAM_DESC: 'UUID identifier of the study material to retire.',
  RETIRE_EXPECTED_VERSION_DESC:
    'Expected material version for optimistic concurrency (>= 1).',
  RETIRE_CONFIRM_DESC:
    'Optional. Explicit confirmation flag; if provided it must be true.',
  RETIRE_CONFIRMATION_HEADER_DESC:
    'Explicit retirement confirmation reference (1-128 printable chars).',
  RETIRE_IDEMPOTENCY_HEADER_DESC:
    'Optional. Idempotency key (1-128 chars). Conflicting reuse returns ' +
    'HTTP 409 IDEMPOTENCY_KEY_CONFLICT.',
  RETIRE_CORRELATION_HEADER_DESC:
    'Optional. Correlation identifier (alternative: x-request-id) ' +
    'propagated to the syncnotes.material.retirado.v1 domain event.',
  RETIRE_OK_DESC:
    'Material logically retired (REVOKED) or idempotent replay confirmation.',
  RETIRE_FORBIDDEN_DESC:
    'Access denied: only the material owner may retire it.',
  RETIRE_CONFLICT_DESC:
    'Concurrency conflict (VERSION_CONFLICT) or Idempotency-Key conflict ' +
    '(IDEMPOTENCY_KEY_CONFLICT).',
  RETIRE_UNPROCESSABLE_DESC:
    'Missing or invalid confirmation, expectedVersion, or Idempotency-Key.',
  RETIRE_EXAMPLE_FIRST: 'First logical retirement (ACTIVE -> REVOKED)',
  RETIRE_EXAMPLE_REPLAY:
    'Idempotent authorized retry on already REVOKED material',

  OPERATION_SUMMARY:
    'Retrieve the persisted status of an asynchronous SyncNotes operation.',
  OPERATION_DESCRIPTION:
    'Returns the current state (queued, processing, succeeded, or failed), ' +
    'resultRefs, and expiresAt. Requires requester identity authorized as ' +
    'owner or explicit VIEWER on an ACTIVE material.',
  OPERATION_ID_PARAM_DESC: 'UUID identifier of the registered operation.',
  OPERATION_OK_DESC:
    'Persisted operation status, resultRefs, and expiresAt.',
  OPERATION_UNAUTHORIZED_DESC:
    'Missing or invalid requester identity; knowing operationId or sending ' +
    'client scopes alone does not grant access.',
  OPERATION_FORBIDDEN_DESC:
    'Operation not authorized for the requester or material is ' +
    'ARCHIVED/REVOKED.',
  OPERATION_NOT_FOUND_DESC: 'Operation not found.',
  OPERATION_EXAMPLE_QUEUED: 'Queued operation',
  OPERATION_EXAMPLE_PROCESSING: 'Operation in progress',
  OPERATION_EXAMPLE_SUCCEEDED: 'Completed operation with material reference',
  OPERATION_EXAMPLE_FAILED: 'Failed operation with structured error detail',
} as const;
