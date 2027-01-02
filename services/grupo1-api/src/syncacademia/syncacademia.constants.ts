import { MimeType } from '../common/constants/http.constants.js';
import {
  ScheduleImportPurpose,
  ScheduleOperationResponseStatus,
} from './domain/syncacademia.enums.js';

/** Logical module name reported in health responses. */
export const SYNCACADEMIA_MODULE_NAME = 'syncacademia';

/** Environment variable overriding the SyncAcademia service identifier. */
export const SYNCACADEMIA_SERVICE_NAME_ENV = 'SYNCACADEMIA_SERVICE_NAME';

/** Default service identifier matching the SyncAcademia OpenAPI contract. */
export const DEFAULT_SYNCACADEMIA_SERVICE_NAME = 'g1.syncacademia';

/** Base HTTP path of the SyncAcademia controller. */
export const SYNCACADEMIA_BASE_PATH = 'api/v1/syncacademia';

/** Route segments exposed under SyncAcademia (kept in Spanish per contract). */
export const SyncacademiaRoute = {
  SCHEDULE_IMPORTS: 'importaciones/horario',
  OPERATIONS: 'operaciones',
  OPERATION_BY_ID: 'operaciones/:operationId',
  RESOURCES: 'recursos',
  CATALOG: 'catalogo',
} as const;

/** Route parameter names used by SyncAcademia HTTP endpoints. */
export const SyncacademiaParam = {
  OPERATION_ID: 'operationId',
} as const;

/** Base relative path used to build operation status polling URLs. */
export const SYNCACADEMIA_OPERATIONS_BASE_PATH =
  `/${SYNCACADEMIA_BASE_PATH}/${SyncacademiaRoute.OPERATIONS}`;

/** Metadata key storing required SyncAcademia scopes on route handlers. */
export const REQUIRE_SYNCACADEMIA_SCOPES_KEY = 'syncacademia:required_scopes';

/** Registered name of the safe document reference class-validator decorator. */
export const SAFE_DOCUMENT_REFERENCE_VALIDATOR_NAME = 'isSafeDocumentReference';

/** String source of the opaque document identifier regular expression. */
export const SAFE_DOCUMENT_ID_PATTERN_SOURCE =
  '^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$';

/** Regular expression validating opaque document references. */
export const SAFE_DOCUMENT_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/;

/** Regular expression detecting arbitrary URL schemes in document references. */
export const UNSAFE_DOCUMENT_SCHEME_PATTERN =
  /^(https?|ftp|file|data|javascript|blob):/i;

/** Substrings that indicate URLs, paths, or directory traversal in references. */
export const UNSAFE_DOCUMENT_TOKENS = ['//', '://', '..', '/', '\\'] as const;

/** Minimum length for SyncAcademia string identifiers. */
export const MIN_IDENTIFIER_LENGTH = 1;

/** Maximum length for SyncAcademia identifiers and MIME format strings. */
export const MAX_IDENTIFIER_LENGTH = 128;

/** Maximum length for declared import purpose strings. */
export const MAX_PURPOSE_LENGTH = 64;

/** Default maximum allowed schedule PDF file size in mebibytes. */
export const MAX_SCHEDULE_PDF_SIZE_MIB = 20;

/** Default minimum allowed number of pages in a schedule PDF. */
export const DEFAULT_MIN_SCHEDULE_PDF_PAGES = 1;

/** Default maximum allowed number of pages in a schedule PDF. */
export const DEFAULT_MAX_SCHEDULE_PDF_PAGES = 50;

/** Default policy allowing scanned PDFs destined for OCR processing. */
export const DEFAULT_ALLOW_SCANNED_PDF = true;

/** Environment variable names configuring SyncAcademia PDF validation limits. */
export const SyncacademiaPdfEnv = {
  MAX_SIZE_MIB: 'SYNCACADEMIA_MAX_PDF_SIZE_MIB',
  MAX_PAGES: 'SYNCACADEMIA_MAX_PDF_PAGES',
  MIN_PAGES: 'SYNCACADEMIA_MIN_PDF_PAGES',
  ALLOW_SCANNED_PDF: 'SYNCACADEMIA_ALLOW_SCANNED_PDF',
} as const;

/** Regular expression matching strict unsigned base-10 integer env values. */
export const POSITIVE_INTEGER_PATTERN = /^\d+$/;

/** Byte encoding used to scan PDF structural markers without text decoding. */
export const PDF_BUFFER_ENCODING: BufferEncoding = 'latin1';

/** Structured log event emitted when a PDF candidate is rejected. */
export const PDF_VALIDATION_REJECTED_EVENT = 'pdf_validation_rejected';

/** Structural tokens used for non-extracting PDF validation and classification. */
export const PdfStructureToken = {
  HEADER_PREFIX: '%PDF-',
  EOF_MARKER: '%%EOF',
  OBJ_MARKER: ' obj',
  ENDOBJ_MARKER: 'endobj',
  ENCRYPT_KEY_PATTERN: /\/Encrypt\s+(?:\d+\s+\d+\s+R|<<)/,
  PAGE_TYPE_PATTERN: /\/Type\s*\/Page\b(?!s)/g,
  IMAGE_SUBTYPE_PATTERN: /\/Subtype\s*\/Image\b/,
  TEXT_OPERATOR_PATTERN: /\bBT\b[\s\S]{0,2048}?\bET\b/,
  FONT_KEY_PATTERN: /\/Font\b/,
} as const;

/** Number of trailing bytes scanned for the PDF end-of-file marker. */
export const PDF_EOF_SCAN_TAIL_BYTES = 1024;

/** Boolean string literals recognized when parsing environment flags. */
export const EnvBooleanLiteral = {
  TRUE: ['true', '1', 'yes'] as readonly string[],
  FALSE: ['false', '0', 'no'] as readonly string[],
} as const;

/** Allowed import purposes for the schedule import endpoint. */
export const SYNCACADEMIA_SCHEDULE_IMPORT_PURPOSES = [
  ScheduleImportPurpose.ACADEMIC_SCHEDULE_IMPORT,
] as const;

/** Allowed declared MIME formats for the schedule import endpoint. */
export const SYNCACADEMIA_ALLOWED_SCHEDULE_FORMATS = [
  MimeType.APPLICATION_PDF,
] as const;

/** Allowed public statuses on the accepted schedule import response. */
export const SCHEDULE_OPERATION_RESPONSE_STATUSES = [
  ScheduleOperationResponseStatus.QUEUED,
  ScheduleOperationResponseStatus.PROCESSING,
] as const;

/** All public statuses returned when polling an import operation. */
export const IMPORT_OPERATION_PUBLIC_STATUSES = [
  ScheduleOperationResponseStatus.QUEUED,
  ScheduleOperationResponseStatus.PROCESSING,
  ScheduleOperationResponseStatus.NEEDS_INPUT,
  ScheduleOperationResponseStatus.SUCCEEDED,
  ScheduleOperationResponseStatus.FAILED,
] as const;

/** Milestone percentages persisted as an import operation advances. */
export const ImportProgress = {
  QUEUED: 0,
  PROCESSING: 50,
  COMPLETED: 100,
} as const;

/** Structured log events emitted during asynchronous import processing. */
export const ImportJobLogEvent = {
  SCHEDULED: 'import_job_scheduled',
  STARTED: 'import_job_started',
  COMPLETED: 'import_job_completed',
  FAILED: 'import_job_failed',
  RECOVERED: 'import_job_recovered',
} as const;

/** Structured log events emitted during digital PDF class extraction. */
export const ExtractionLogEvent = {
  COMPLETED: 'digital_pdf_extraction_completed',
  OCR_REQUIRED: 'digital_pdf_extraction_ocr_required',
} as const;

/** Structured log events emitted when building an ImportDraft for review. */
export const DraftLogEvent = {
  BUILT: 'import_draft_built',
} as const;

/** Confidence floor below which extracted fields require human review. */
export const REVIEW_CONFIDENCE_THRESHOLD = 0.7;

/** Prefix used for deterministic synthetic draft and item identifiers. */
export const DRAFT_ID_PREFIX = 'draft-';

/** Prefix used for individual class rows inside an ImportDraft. */
export const DRAFT_ITEM_ID_PREFIX = 'draft-item-';

/** Canonical field names reported in missingFields and blocking issues. */
export const DraftFieldName = {
  SUBJECT_ID: 'subjectId',
  COURSE_OFFERING_ID: 'courseOfferingId',
  PERIOD: 'period',
  DAY_OF_WEEK_ISO: 'dayOfWeekIso',
  START_TIME: 'startTime',
  END_TIME: 'endTime',
  CLASSROOM: 'classroom',
  INSTRUCTOR: 'instructor',
} as const;

/** Static human-readable messages for ImportDraft blocking issues/conflicts. */
export const DraftIssueMessage = {
  MISSING_SUBJECT_ID:
    'subjectId could not be resolved explicitly and blocks confirmation.',
  MISSING_PERIOD: 'Academic period is missing and blocks confirmation.',
  MISSING_WEEKDAY: 'ISO weekday is missing or ambiguous and blocks confirmation.',
  INVALID_OR_MISSING_TIME:
    'Start or end time is missing or invalid and blocks confirmation.',
  LOW_CONFIDENCE_VALUE:
    'Field confidence is below the review threshold and requires verification.',
  TIME_CONFLICT:
    'Two draft classes overlap on the same ISO weekday and require review.',
  DUPLICATE_CLASS:
    'Duplicate class entry detected in draft; automatic resolution is disabled.',
  NO_CLASSES_EXTRACTED:
    'No class drafts were extracted; manual review or input is required.',
} as const;

/** Canonical academic timezone used when normalizing schedule times. */
export const ACADEMIC_TIMEZONE = 'America/Caracas';

/** Minimum and maximum values for time parsing and ISO weekday checks. */
export const ScheduleTimeBounds = {
  HOURS_MAX: 23,
  MINUTES_MAX: 59,
  MINUTES_PER_HOUR: 60,
  MIN_ISO_WEEKDAY: 1,
  MAX_ISO_WEEKDAY: 7,
} as const;

/** Confidence scores assigned to extracted, ambiguous, and missing fields. */
export const ExtractionConfidence = {
  HIGH: 0.95,
  MEDIUM: 0.85,
  AMBIGUOUS: 0.4,
  NONE: 0,
} as const;

/** Threshold for flagging a PDF text line as containing illegible characters. */
export const ILLEGIBLE_NON_PRINTABLE_RATIO = 0.25;

/** Mapping from normalized Spanish/English weekday tokens to ISO 1..7. */
export const ISO_WEEKDAY_BY_TOKEN: Readonly<Record<string, number>> = {
  lunes: 1,
  lun: 1,
  monday: 1,
  mon: 1,
  martes: 2,
  mar: 2,
  tuesday: 2,
  tue: 2,
  miercoles: 3,
  mie: 3,
  wednesday: 3,
  wed: 3,
  jueves: 4,
  jue: 4,
  thursday: 4,
  thu: 4,
  viernes: 5,
  vie: 5,
  friday: 5,
  fri: 5,
  sabado: 6,
  sab: 6,
  saturday: 6,
  sat: 6,
  domingo: 7,
  dom: 7,
  sunday: 7,
  sun: 7,
};

/** Regular expressions used to read uncompressed PDF text stream operators. */
export const DigitalPdfPattern = {
  OBJECT_BLOCK: /(\d+)\s+\d+\s+obj\b([\s\S]*?)endobj/g,
  TEXT_BLOCK: /\bBT\b([\s\S]*?)\bET\b/g,
  TJ_LITERAL: /\(((?:\\.|[^\\()])*)\)\s*Tj\b/g,
  TJ_ARRAY: /\[((?:\\.|[^[\]])*)\]\s*TJ\b/g,
  PAREN_STRING: /\(((?:\\.|[^\\()])*)\)/g,
  PAGE_OBJECT: /\/Type\s*\/Page\b(?!s)/,
  PERIOD_HEADER: /\b(?:PERIODO|PERIOD)\s*[:=-]?\s*([0-9]{4}-[1-4A-Z0-9]+)\b/i,
  TIME_RANGE: /\b(\d{1,2}):(\d{2})\s*(?:-|–|a|to)\s*(\d{1,2}):(\d{2})\b/i,
  FIELD_SEPARATOR: /\s*\|\s*/,
  LABELED_FIELD: /^([a-záéíóúñ\s]+?)\s*:\s*(.+)$/i,
} as const;

/** Normalized label aliases recognized inside structured schedule lines. */
export const ScheduleFieldLabel = {
  SUBJECT: ['materia', 'subject', 'asignatura'] as readonly string[],
  COURSE: ['curso', 'course', 'codigo', 'code'] as readonly string[],
  SECTION: ['seccion', 'section', 'sec'] as readonly string[],
  DAY: ['dia', 'day'] as readonly string[],
  TIME: ['hora', 'horario', 'time'] as readonly string[],
  PERIOD: ['periodo', 'period'] as readonly string[],
  CLASSROOM: ['aula', 'salon', 'room', 'classroom'] as readonly string[],
  INSTRUCTOR: ['docente', 'profesor', 'instructor', 'teacher'] as readonly string[],
} as const;

/** Static human-readable messages for digital PDF extraction issues. */
export const ExtractionIssueMessage = {
  OCR_REQUIRED_NOT_EXECUTED:
    'Scanned PDF requires OCR processing; digital extraction was skipped.',
  NO_EXTRACTABLE_TEXT: 'No extractable text lines were found in the PDF.',
  ILLEGIBLE_TEXT_LINE:
    'Line contains illegible or corrupted characters and was not parsed.',
  AMBIGUOUS_SCHEDULE_LINE:
    'Line could not be mapped unambiguously to a schedule class draft.',
  INVALID_TIME_RANGE:
    'Time range is missing or outside the valid 24-hour clock bounds.',
  CROSSES_MIDNIGHT:
    'Schedule time range crosses midnight in America/Caracas local time.',
  UNKNOWN_WEEKDAY: 'Weekday token could not be mapped to an ISO weekday (1-7).',
  MISSING_PERIOD_CONTEXT:
    'Academic period was not found in the document and was left missing.',
} as const;

/** Default warning emitted when an async executor double simulates work. */
export const LOCAL_EXECUTOR_DOUBLE_WARNING =
  'EXECUTOR_DOUBLE_ACTIVE: Deferred import executed via controlled local ' +
  'double; real extraction and Canvas transport are not connected yet.';

/** Default warning emitted when an import requires human disambiguation. */
export const IMPORT_NEEDS_INPUT_WARNING =
  'NEEDS_INPUT: Ambiguous or incomplete academic data detected; no changes ' +
  'were confirmed.';

/** Machine-readable error codes emitted by internal schedule document storage reads. */
export const ScheduleStorageErrorCode = {
  DOCUMENT_STORAGE_UNAVAILABLE: 'DOCUMENT_STORAGE_UNAVAILABLE',
  DOCUMENT_CONTENT_UNAVAILABLE: 'DOCUMENT_CONTENT_UNAVAILABLE',
  DOCUMENT_PURPOSE_DENIED: 'DOCUMENT_PURPOSE_DENIED',
  DOCUMENT_INTEGRITY_FAILED: 'DOCUMENT_INTEGRITY_FAILED',
} as const;

export type ScheduleStorageErrorCode =
  (typeof ScheduleStorageErrorCode)[keyof typeof ScheduleStorageErrorCode];

/** Default error code recorded when an async executor fails unexpectedly. */
export const IMPORT_EXECUTION_ERROR_CODE = 'IMPORT_PROCESSING_FAILED';

/** Default static error detail when an async executor throws unexpectedly. */
export const IMPORT_EXECUTION_ERROR_DETAIL =
  'Asynchronous import processing failed before confirming academic data.';

/** Default detail when ambiguous input prevents automatic confirmation. */
export const IMPORT_AMBIGUOUS_INPUT_DETAIL =
  'Imported content requires manual review before confirming academic data.';

/** Prefix used when generating synthetic result reference IDs in doubles. */
export const SYNTHETIC_RESULT_REF_PREFIX = 'res-academia-';

/** Resource kind reported in synthetic schedule result references. */
export const IMPORT_RESULT_KIND_SCHEDULE = 'academic_schedule';

/** Resource kind reported in synthetic Canvas sync result references. */
export const IMPORT_RESULT_KIND_CANVAS = 'canvas_sync';

/** Default file extension recorded for PDF schedule sources. */
export const PDF_FILE_EXTENSION = '.pdf';

/** File extension used for PNG image fixtures. */
export const PNG_FILE_EXTENSION = '.png';

/** Origin tag persisted in schedule source traceability metadata. */
export const SCHEDULE_SOURCE_ORIGIN = 'student_pdf_reference';

/** Initial source version persisted when queueing a schedule import operation. */
export const INITIAL_SOURCE_VERSION = 1;

/** Stable, machine-readable error codes exposed by the SyncAcademia API. */
export const ErrorCode = {
  BAD_REQUEST: 'BAD_REQUEST',
  AUTHENTICATION_REQUIRED: 'AUTHENTICATION_REQUIRED',
  ACCESS_DENIED: 'ACCESS_DENIED',
  RESOURCE_NOT_FOUND: 'RESOURCE_NOT_FOUND',
  VERSION_OR_IDEMPOTENCY_CONFLICT: 'VERSION_OR_IDEMPOTENCY_CONFLICT',
  FILE_TOO_LARGE: 'FILE_TOO_LARGE',
  UNSUPPORTED_FORMAT: 'UNSUPPORTED_FORMAT',
  INVALID_OR_INSUFFICIENT_INPUT: 'INVALID_OR_INSUFFICIENT_INPUT',
  RATE_LIMITED: 'RATE_LIMITED',
  DEPENDENCY_UNAVAILABLE: 'DEPENDENCY_UNAVAILABLE',
  PROCESSING_DEADLINE_EXCEEDED: 'PROCESSING_DEADLINE_EXCEEDED',
} as const;

export type ErrorCode = (typeof ErrorCode)[keyof typeof ErrorCode];

/** Default human-readable message for every SyncAcademia error code. */
export const ERROR_MESSAGES: Record<ErrorCode, string> = {
  [ErrorCode.BAD_REQUEST]: 'The request payload or parameters are invalid.',
  [ErrorCode.AUTHENTICATION_REQUIRED]:
    'Valid Bearer authentication context is required.',
  [ErrorCode.ACCESS_DENIED]:
    'The authenticated actor is not authorized to access this resource.',
  [ErrorCode.RESOURCE_NOT_FOUND]: 'The requested resource does not exist.',
  [ErrorCode.VERSION_OR_IDEMPOTENCY_CONFLICT]:
    'Idempotency-Key was already used with different schedule import parameters.',
  [ErrorCode.FILE_TOO_LARGE]:
    'Schedule PDF exceeds the maximum allowed file size.',
  [ErrorCode.UNSUPPORTED_FORMAT]:
    'Only application/pdf schedule documents are supported.',
  [ErrorCode.INVALID_OR_INSUFFICIENT_INPUT]:
    'The provided academic input is invalid or insufficient.',
  [ErrorCode.RATE_LIMITED]: 'Too many requests were sent in a short period.',
  [ErrorCode.DEPENDENCY_UNAVAILABLE]:
    'An upstream dependency is temporarily unavailable.',
  [ErrorCode.PROCESSING_DEADLINE_EXCEEDED]:
    'The operation exceeded the allowed processing deadline.',
};

/** Scenario-specific static error details without interpolated personal data. */
export const SyncacademiaErrorDetail = {
  MISSING_ACTOR_CONTEXT: 'Authenticated actor context is missing.',
  BEARER_AUTH_REQUIRED: 'Valid Bearer authentication context is required.',
  INVALID_AUTH_TOKEN: 'The authentication token is invalid or unrecognized.',
  INSUFFICIENT_SCOPES:
    'Authenticated actor lacks required SyncAcademia permissions.',
  INVALID_IDEMPOTENCY_KEY:
    'Idempotency-Key must be a non-empty string up to 128 characters.',
  UNSAFE_DOCUMENT_REFERENCE:
    'documentId must be an authorized opaque reference and must not be an ' +
    'arbitrary URL or path.',
  UNSUPPORTED_PURPOSE: 'The declared schedule import purpose is not supported.',
  UNSUPPORTED_DECLARED_FORMAT:
    'Only application/pdf schedule documents are supported.',
  UNSUPPORTED_STORED_FORMAT: 'Stored document format is not application/pdf.',
  UNSUPPORTED_FILE_EXTENSION:
    'Only documents with the .pdf extension are supported.',
  FAKE_PDF_SIGNATURE:
    'Document binary signature does not match a valid PDF header.',
  EMPTY_PDF_DOCUMENT: 'Document payload is empty and cannot be validated.',
  CORRUPT_PDF_STRUCTURE:
    'The PDF structure is corrupt, truncated, or unreadable.',
  ENCRYPTED_PDF_NOT_ALLOWED:
    'Password-protected or encrypted PDF documents are not supported.',
  INVALID_PDF_PAGE_COUNT:
    'The PDF page count does not meet the minimum required pages.',
  PDF_PAGE_LIMIT_EXCEEDED:
    'The PDF exceeds the maximum allowed page count.',
  SCANNED_PDF_NOT_ALLOWED:
    'Scanned PDF documents requiring OCR are currently disabled.',
  MISSING_DOCUMENT_METADATA:
    'Required document metadata is missing for validation.',
  DOCUMENT_NOT_FOUND: 'The referenced document does not exist.',
  DOCUMENT_STORAGE_UNAVAILABLE:
    'The platform document storage service is temporarily unavailable.',
  DOCUMENT_CONTENT_UNAVAILABLE:
    'Authorized schedule PDF content is unavailable.',
  DOCUMENT_INTEGRITY_FAILED:
    'Retrieved schedule PDF failed integrity or purpose verification.',
  DOCUMENT_OWNERSHIP_DENIED:
    'The document does not belong to the authenticated actor.',
  OPERATION_NOT_FOUND: 'The requested import operation does not exist.',
  OPERATION_OWNERSHIP_DENIED:
    'The import operation does not belong to the authenticated actor.',
  INVALID_OPERATION_ID: 'operationId must be a valid RFC 4122 UUID.',
  DOCUMENT_PURPOSE_DENIED:
    'The document reference is not authorized for this purpose.',
  SCHEDULE_PDF_TOO_LARGE:
    'Schedule PDF exceeds the maximum allowed file size.',
  ACADEMIC_PERIOD_NOT_FOUND: 'The referenced academic period does not exist.',
  ACADEMIC_PERIOD_INACTIVE:
    'The academic period is closed or archived and cannot receive schedule ' +
    'imports.',
  DOCUMENT_PERIOD_MISMATCH:
    'Declared periodId does not match the period metadata of the authorized ' +
    'document.',
  IDEMPOTENCY_KEY_CONFLICT:
    'Idempotency-Key was already used with different schedule import ' +
    'parameters.',
  INVALID_RESOURCE_QUERY:
    'One or more resource query parameters are invalid or unsupported.',
  INVALID_RESOURCE_CURSOR:
    'The provided pagination cursor is malformed, expired, or does not match ' +
    'the current resource filters.',
} as const;

/** Static validation error messages used by SyncAcademia request DTOs. */
export const ValidationMessage = {
  DOCUMENT_ID_MUST_BE_STRING: 'documentId must be a string.',
  DOCUMENT_ID_REQUIRED: 'documentId must not be empty.',
  DOCUMENT_ID_MAX_LENGTH:
    'documentId must be shorter than or equal to 128 characters.',
  UNSAFE_DOCUMENT_REFERENCE:
    SyncacademiaErrorDetail.UNSAFE_DOCUMENT_REFERENCE,
  PERIOD_ID_MUST_BE_STRING: 'periodId must be a string.',
  PERIOD_ID_REQUIRED: 'periodId must not be empty.',
  PERIOD_ID_MAX_LENGTH:
    'periodId must be shorter than or equal to 128 characters.',
  PURPOSE_MUST_BE_STRING: 'purpose must be a string.',
  PURPOSE_REQUIRED: 'purpose must not be empty.',
  PURPOSE_MAX_LENGTH: 'purpose must be shorter than or equal to 64 characters.',
  DECLARED_FORMAT_MUST_BE_STRING: 'declaredFormat must be a string.',
  DECLARED_FORMAT_REQUIRED: 'declaredFormat must not be empty.',
  DECLARED_FORMAT_MAX_LENGTH:
    'declaredFormat must be shorter than or equal to 128 characters.',
  METADATA_MUST_BE_OBJECT: 'metadata must be an object.',
} as const;

/** Warning included in response metadata when the local storage double is active. */
export const LOCAL_STORAGE_DOUBLE_WARNING =
  'STORAGE_DOUBLE_ACTIVE: Reference verified through controlled local double ' +
  '(local_double); real platform storage and extraction were not executed.';

/** Warning stating that uploaded PDFs are not institutionally certified sources. */
export const UNVERIFIED_SOURCE_WARNING =
  'UNVERIFIED_SOURCE: Uploaded PDF is user-provided and is not an ' +
  'institutionally certified academic document.';

/** Warning indicating that a valid scanned PDF will require OCR processing. */
export const SCANNED_PDF_OCR_WARNING =
  'OCR_REQUIRED: Scanned PDF detected without an embedded text layer; OCR ' +
  'processing will be required during extraction.';

/** Constants used by controlled local authentication and storage doubles. */
export const LocalDoubleDefaults = {
  SERVICE_ID: 'platform-local-double',
  CORRELATION_ID_PREFIX: 'corr-',
  SYNTHETIC_TOKEN_PREFIX: 'local:',
  SYNTHETIC_TOKEN_DELIMITER: ':',
  SYNTHETIC_SCOPE_DELIMITER: ',',
  SYNTHETIC_TOKEN_PARTS: 3,
  SAFE_ACTOR_ID_PATTERN: /^[A-Za-z0-9._-]{1,64}$/,
  SAFE_SCOPE_PATTERN: /^[a-z0-9:_-]{1,64}$/,
  STORAGE_SOURCE_CHANNEL: 'platform_upload_double',
  RESTRICTED_FIXTURE_PURPOSE: 'study_notes_import',
  OVERSIZED_FIXTURE_PDF_MIB: 25,
} as const;

/** Swagger tag grouping SyncAcademia endpoints. */
export const SYNCACADEMIA_SWAGGER_TAG = 'SyncAcademia';

/** Warning code emitted when a resource has no verified institutional source. */
export const RESOURCE_UNVERIFIED_SOURCE_WARNING = 'UNVERIFIED_SOURCE';

/** Default fallback values for institutional resource catalog mapping. */
export const ResourceCatalogDefaults = {
  DEFAULT_LIMIT: 20,
  MIN_LIMIT: 1,
  MAX_LIMIT: 100,
  MAX_FILTER_LENGTH: 128,
  MAX_CURSOR_LENGTH: 512,
  DEFAULT_CAMPUS: 'No especificado',
  DEFAULT_LOCATION: 'No especificada',
  UNVERIFIED_SOURCE_TITLE: 'Sin fuente verificada',
  CURSOR_SECRET_ENV: 'SYNCACADEMIA_CURSOR_SECRET',
  CURSOR_FALLBACK_SECRET: 'syncacademia-resources-cursor-v1',
  CURSOR_VERSION: 1,
} as const;

/** Default fallback subject returned when a student has no registered subjects. */
export const AcademicCatalogDefaults = {
  GENERAL_SUBJECT_ID: 'subject-general',
  GENERAL_SUBJECT_NAME: 'General (sin materia)',
} as const;

/** Stable OpenAPI operationIds published in the SyncAcademia contract. */
export const SyncacademiaOperationId = {
  IMPORT_SCHEDULE: 'syncacademia_importar_horario',
  GET_OPERATION_STATUS: 'syncacademia_obtener_operacion',
  LIST_RESOURCES: 'syncacademia_consultar_recursos',
  LIST_CATALOG: 'syncacademia_consultar_catalogo',
} as const;

/** English OpenAPI summaries and descriptions for SyncAcademia endpoints. */
export const SyncacademiaSwaggerText = {
  HEALTH_SUMMARY: 'Check whether the SyncAcademia module is loaded.',
  HEALTH_OK_DESCRIPTION: 'Operational status of the SyncAcademia module.',
  IMPORT_SUMMARY:
    'Register a PDF schedule import request using an authorized documentId.',
  IMPORT_DESCRIPTION:
    'Validates actor identity from the authenticated context, document ' +
    'existence, ownership, academic period, purpose, configurable file size ' +
    'and page limits, MIME/extension, binary PDF signature, corruption, ' +
    'encryption, and digital vs. scanned (OCR candidate) classification ' +
    'without executing extraction or persisting invalid inputs. Uploaded PDFs ' +
    'are never treated as institutionally certified documents. Note: missing ' +
    'periodId currently returns 400 Bad Request pending contractual review of ' +
    'the needs_input alternative.',
  IDEMPOTENCY_HEADER_DESCRIPTION:
    'Optional deduplication key (1-128 characters) to replay identical ' +
    'requests or detect parameter conflicts.',
  REQUEST_ID_HEADER_DESCRIPTION:
    'Optional request correlation identifier (1-128 characters).',
  VALID_PDF_EXAMPLE_SUMMARY: 'Valid PDF schedule import request',
  ACCEPTED_DESCRIPTION:
    'Digital or scanned PDF validated and queued; warnings indicate ' +
    'non-certified user origin and whether OCR is required. Poll statusUrl ' +
    'while extraction has not yet started.',
  BAD_REQUEST_DESCRIPTION:
    'Malformed payload, missing periodId (pending needs_input review), ' +
    'arbitrary URL in documentId, or disallowed property (such as studentId).',
  UNAUTHORIZED_DESCRIPTION:
    'Missing or invalid Bearer authentication context.',
  FORBIDDEN_DESCRIPTION:
    'Foreign document owner, unauthorized purpose, or insufficient ' +
    'permissions.',
  NOT_FOUND_DESCRIPTION:
    'Referenced document or academic period does not exist.',
  CONFLICT_DESCRIPTION:
    'Idempotency-Key conflict with different schedule import parameters.',
  PAYLOAD_TOO_LARGE_DESCRIPTION:
    'Schedule PDF exceeds the environment-configured maximum file size limit.',
  UNSUPPORTED_MEDIA_TYPE_DESCRIPTION:
    'Declared/stored MIME format is not application/pdf, extension is not ' +
    '.pdf, or binary header fails PDF signature validation (fake MIME).',
  UNPROCESSABLE_ENTITY_DESCRIPTION:
    'Unsupported import purpose, closed/archived/mismatched academic period, ' +
    'empty/corrupt/encrypted PDF, page count outside configured bounds, ' +
    'missing required metadata, or scanned PDF when OCR ingestion is disabled.',
  DOCUMENT_ID_DESCRIPTION:
    'Authorized opaque identifier of the PDF document in storage. Rejects ' +
    'arbitrary URLs and file paths.',
  PERIOD_ID_DESCRIPTION: 'Identifier or code of the target academic period.',
  PURPOSE_DESCRIPTION: 'Authorized business purpose of the schedule import.',
  DECLARED_FORMAT_DESCRIPTION:
    'Declared MIME format of the schedule document.',
  METADATA_DESCRIPTION:
    'Optional client-declared metadata containing no credentials or secrets.',
  OPERATION_ID_DESCRIPTION:
    'Unique identifier of the registered asynchronous import operation.',
  OPERATION_STATUS_DESCRIPTION:
    'Current processing state of the import operation.',
  STATUS_URL_DESCRIPTION:
    'Relative path used to poll the status of the operation.',
  GET_OPERATION_SUMMARY:
    'Retrieve the persisted status and metadata of an import operation.',
  GET_OPERATION_DESCRIPTION:
    'Returns the recoverable state of a queued, processing, needs_input, ' +
    'succeeded, or failed import operation owned by the authenticated actor. ' +
    'Only succeeded operations set confirmed to true and populate resultRefs.',
  OPERATION_ID_PARAM_DESCRIPTION:
    'UUID identifier returned in the 202 Accepted response.',
  GET_OPERATION_OK_DESCRIPTION:
    'Persisted operation state, progress, correlation, source metadata, ' +
    'warnings, and terminal resultRefs when succeeded.',
  OPERATION_PROGRESS_DESCRIPTION:
    'Coarse processing progress percentage from 0 to 100.',
  OPERATION_CONFIRMED_DESCRIPTION:
    'True only when processing succeeded and academic data was confirmed.',
  OPERATION_RESULT_REFS_DESCRIPTION:
    'References to confirmed academic outputs; empty on non-succeeded states.',
  OPERATION_CHANNEL_DESCRIPTION:
    'Ingestion channel processed by the async runner (PDF or Canvas sync).',
  OPERATION_CORRELATION_DESCRIPTION:
    'Correlation identifier preserved from request reception to completion.',
  OPERATION_SOURCE_VERSION_DESCRIPTION:
    'Version number of the source record linked to this operation.',
  OPERATION_DRAFT_SUMMARY_DESCRIPTION:
    'Optional summary of ambiguity, conflicts, and review blockers for the draft.',
  DRAFT_LIFECYCLE_DESCRIPTION:
    'Draft lifecycle state distinguishing needs_input from draft_ready.',
  DRAFT_CAN_CONFIRM_DESCRIPTION:
    'True only when no mandatory blockers (such as unresolved subjectId) exist.',
  DRAFT_REQUIRES_REVIEW_DESCRIPTION:
    'True when manual review or input is required before any confirmation.',
  LIST_RESOURCES_SUMMARY:
    'List guidance-only institutional academic resources.',
  LIST_RESOURCES_DESCRIPTION:
    'Returns paginated guidance-only institutional resources (laboratories, ' +
    'libraries, and study rooms) with active weekly availability windows in ' +
    'America/Caracas, conditions, mandatory on-site confirmation notice, ' +
    'and source traceability. Requires valid delegated Bearer identity with ' +
    'syncacademia:read scope.',
  LIST_RESOURCES_OK_DESCRIPTION:
    'Paginated institutional resources envelope with completeness and warnings.',
  LIST_RESOURCES_BAD_REQUEST_DESCRIPTION:
    'Invalid kind, campus, capability, limit, cursor, or disallowed query parameter.',
  LIST_CATALOG_SUMMARY:
    'List academic periods and subjects visible to the caller.',
  LIST_CATALOG_DESCRIPTION:
    'Returns the academic periods and the authenticated caller own subjects ' +
    'with stable SyncNotes-compatible identifiers and human-readable names. ' +
    'Requires valid delegated Bearer identity with syncacademia:read scope.',
  LIST_CATALOG_OK_DESCRIPTION:
    'Academic periods and caller subjects envelope.',
  CATALOG_PERIOD_ID_DESCRIPTION:
    'Stable academic period identifier accepted by SyncNotes imports.',
  CATALOG_PERIOD_NAME_DESCRIPTION: 'Human-readable academic period name.',
  CATALOG_PERIOD_STATUS_DESCRIPTION: 'Lifecycle status of the academic period.',
  CATALOG_SUBJECT_ID_DESCRIPTION:
    'Stable subject identifier accepted by SyncNotes imports.',
  CATALOG_SUBJECT_NAME_DESCRIPTION: 'Human-readable subject name.',
} as const;

/** Reusable OpenAPI example values for SyncAcademia DTO properties. */
export const SyncacademiaSwaggerExample = {
  DOCUMENT_ID: 'doc-horario-2026-01',
  PERIOD_ID: '2026-1',
  METADATA_FILE_NAME: 'horario-2026-1.pdf',
  OPERATION_ID: '00000000-0000-4000-8000-000000000201',
  STATUS_URL:
    '/api/v1/syncacademia/operaciones/00000000-0000-4000-8000-000000000201',
  REQUEST_ID: 'req-sa04-001',
  GENERATED_AT: '2026-12-18T14:00:00.000Z',
  PROBLEM_INSTANCE: '/requests/req-sa04-001',
  BAD_REQUEST_STATUS: 400,
} as const;
