import { MimeType } from '../../common/constants/http.constants.js';
import {
  SYNCNOTES_MARKDOWN_MIME_TYPE,
  SYNCNOTES_XLSX_MIME_TYPE,
} from './http.constants.js';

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

/** Default service metadata returned by the SyncNotes health endpoint. */
export const SyncnotesHealthDefaults = {
  SERVICE_NAME: 'g1.syncnotes',
  MODULE: 'syncnotes',
} as const;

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
  MD: 'md',
  XLS: 'xls',
  XLSM: 'xlsm',
} as const;

/** Supported and rejected spreadsheet/document file extension literals. */
export const SyncnotesExtension = {
  PDF: '.pdf',
  XLSX: '.xlsx',
  MD: '.md',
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
  SYNCNOTES_MARKDOWN_MIME_TYPE,
] as const;

/** Allowed file extensions for material import requests. */
export const SYNCNOTES_ALLOWED_EXTENSIONS = ['.pdf', '.xlsx', '.md'] as const;

/** Supported source formats for listing filters. */
export const SYNCNOTES_MATERIAL_FORMATS = ['pdf', 'xlsx', 'md'] as const;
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
