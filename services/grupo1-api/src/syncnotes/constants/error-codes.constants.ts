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
  IMPORT_INTERRUPTED_BY_RESTART: 'IMPORT_INTERRUPTED_BY_RESTART',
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
  MARKDOWN_DOCUMENT_UNAVAILABLE: 'MARKDOWN_DOCUMENT_UNAVAILABLE',
  MARKDOWN_EXTRACTION_FAILED: 'MARKDOWN_EXTRACTION_FAILED',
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
  CANNOT_SHARE_WITH_SELF: 'CANNOT_SHARE_WITH_SELF',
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
  UNSUPPORTED_PDF_XLSX: 'Only PDF, XLSX, and Markdown documents are supported',
  ASYNC_IMPORT_FAILED: 'Asynchronous import processing failed',
  IMPORT_INTERRUPTED_BY_RESTART:
    'Operation was interrupted by a service restart and can be retried',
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
  MARKDOWN_DOCUMENT_UNAVAILABLE:
    'No Markdown document reader was provided',
  MARKDOWN_EXTRACTION_FAILED: 'Markdown content extraction failed',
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
  CANNOT_SHARE_WITH_SELF: 'A material cannot be shared with its own owner',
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
