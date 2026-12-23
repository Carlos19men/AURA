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
  IMPORT_PROCESSING_FAILED: 'IMPORT_PROCESSING_FAILED',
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
