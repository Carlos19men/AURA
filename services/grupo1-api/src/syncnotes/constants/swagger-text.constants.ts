import {
  DEFAULT_LIST_MATERIALS_LIMIT,
  MAX_LIST_MATERIALS_LIMIT,
  MIN_LIST_MATERIALS_LIMIT,
} from './domain.constants.js';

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
