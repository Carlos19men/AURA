/** Execution mode of the actor identity resolution adapter. */
export const AuthContextMode = {
  LOCAL_DOUBLE: 'local_double',
  PLATFORM_AUTH: 'platform_auth',
} as const;

export type AuthContextMode =
  (typeof AuthContextMode)[keyof typeof AuthContextMode];

/** Execution mode of the document storage adapter. */
export const StorageMode = {
  LOCAL_DOUBLE: 'local_double',
  PLATFORM_STORAGE: 'platform_storage',
} as const;

export type StorageMode = (typeof StorageMode)[keyof typeof StorageMode];

/** Permission scopes recognized by SyncAcademia endpoints. */
export const SyncacademiaScope = {
  READ: 'syncacademia:read',
  WRITE: 'syncacademia:write',
  ADMIN: 'syncacademia:admin',
} as const;

export type SyncacademiaScope =
  (typeof SyncacademiaScope)[keyof typeof SyncacademiaScope];

/** Authorized business purposes for SyncAcademia schedule imports. */
export const ScheduleImportPurpose = {
  ACADEMIC_SCHEDULE_IMPORT: 'academic_schedule_import',
} as const;

export type ScheduleImportPurpose =
  (typeof ScheduleImportPurpose)[keyof typeof ScheduleImportPurpose];

/** Public operation statuses exposed by SyncAcademia import endpoints. */
export const ScheduleOperationResponseStatus = {
  QUEUED: 'queued',
  PROCESSING: 'processing',
  NEEDS_INPUT: 'needs_input',
  SUCCEEDED: 'succeeded',
  FAILED: 'failed',
} as const;

export type ScheduleOperationResponseStatus =
  (typeof ScheduleOperationResponseStatus)[keyof typeof ScheduleOperationResponseStatus];

/** Logical ingestion channels handled by the async SyncAcademia runner. */
export const ImportJobChannel = {
  PDF_SCHEDULE: 'pdf_schedule',
  CANVAS_SYNC: 'canvas_sync',
} as const;

export type ImportJobChannel =
  (typeof ImportJobChannel)[keyof typeof ImportJobChannel];

/** Terminal outcomes produced by an asynchronous import job executor. */
export const ImportExecutionOutcome = {
  SUCCEEDED: 'succeeded',
  NEEDS_INPUT: 'needs_input',
  FAILED: 'failed',
} as const;

export type ImportExecutionOutcome =
  (typeof ImportExecutionOutcome)[keyof typeof ImportExecutionOutcome];

/** Extraction status recorded for every field in a schedule draft. */
export const ExtractedFieldStatus = {
  EXTRACTED: 'extracted',
  MISSING: 'missing',
  AMBIGUOUS: 'ambiguous',
} as const;

export type ExtractedFieldStatus =
  (typeof ExtractedFieldStatus)[keyof typeof ExtractedFieldStatus];

/** Severity assigned to issues discovered during digital PDF extraction. */
export const ExtractionIssueSeverity = {
  INFO: 'info',
  WARNING: 'warning',
  ERROR: 'error',
} as const;

export type ExtractionIssueSeverity =
  (typeof ExtractionIssueSeverity)[keyof typeof ExtractionIssueSeverity];

/** Stable issue codes emitted when lines or fields cannot be parsed cleanly. */
export const ExtractionIssueCode = {
  OCR_REQUIRED_NOT_EXECUTED: 'OCR_REQUIRED_NOT_EXECUTED',
  NO_EXTRACTABLE_TEXT: 'NO_EXTRACTABLE_TEXT',
  ILLEGIBLE_TEXT_LINE: 'ILLEGIBLE_TEXT_LINE',
  AMBIGUOUS_SCHEDULE_LINE: 'AMBIGUOUS_SCHEDULE_LINE',
  INVALID_TIME_RANGE: 'INVALID_TIME_RANGE',
  CROSSES_MIDNIGHT: 'CROSSES_MIDNIGHT',
  UNKNOWN_WEEKDAY: 'UNKNOWN_WEEKDAY',
  MISSING_PERIOD_CONTEXT: 'MISSING_PERIOD_CONTEXT',
} as const;

export type ExtractionIssueCode =
  (typeof ExtractionIssueCode)[keyof typeof ExtractionIssueCode];

/** Lifecycle state distinguishing an unconfirmed draft from ready-to-review. */
export const ImportDraftLifecycle = {
  NEEDS_INPUT: 'needs_input',
  DRAFT_READY: 'draft_ready',
} as const;

export type ImportDraftLifecycle =
  (typeof ImportDraftLifecycle)[keyof typeof ImportDraftLifecycle];

/** Stable blocking reasons that prevent automatic schedule confirmation. */
export const DraftBlockingReason = {
  MISSING_SUBJECT_ID: 'MISSING_SUBJECT_ID',
  MISSING_PERIOD: 'MISSING_PERIOD',
  MISSING_WEEKDAY: 'MISSING_WEEKDAY',
  INVALID_OR_MISSING_TIME: 'INVALID_OR_MISSING_TIME',
  AMBIGUOUS_VALUE: 'AMBIGUOUS_VALUE',
  TIME_CONFLICT: 'TIME_CONFLICT',
  DUPLICATE_CLASS: 'DUPLICATE_CLASS',
  OCR_REQUIRED: 'OCR_REQUIRED',
  NO_CLASSES_EXTRACTED: 'NO_CLASSES_EXTRACTED',
} as const;

export type DraftBlockingReason =
  (typeof DraftBlockingReason)[keyof typeof DraftBlockingReason];

/** Conflict categories detected deterministically between draft class items. */
export const DraftConflictType = {
  TIME_OVERLAP: 'TIME_OVERLAP',
  DUPLICATE_CLASS: 'DUPLICATE_CLASS',
} as const;

export type DraftConflictType =
  (typeof DraftConflictType)[keyof typeof DraftConflictType];

/** Detected PDF content kind without performing text extraction. */
export const PdfDocumentKind = {
  DIGITAL: 'digital',
  SCANNED: 'scanned',
} as const;

export type PdfDocumentKind =
  (typeof PdfDocumentKind)[keyof typeof PdfDocumentKind];

/** Stable machine-readable reasons recorded when rejecting a PDF input. */
export const PdfValidationRejectionReason = {
  UNSUPPORTED_DECLARED_FORMAT: 'unsupported_declared_format',
  UNSUPPORTED_STORED_FORMAT: 'unsupported_stored_format',
  INVALID_EXTENSION: 'invalid_extension',
  FAKE_PDF_SIGNATURE: 'fake_pdf_signature',
  FILE_TOO_LARGE: 'file_too_large',
  EMPTY_DOCUMENT: 'empty_document',
  CORRUPT_PDF_STRUCTURE: 'corrupt_pdf_structure',
  ENCRYPTED_PDF: 'encrypted_pdf',
  INVALID_PAGE_COUNT: 'invalid_page_count',
  PAGE_LIMIT_EXCEEDED: 'page_limit_exceeded',
  SCANNED_PDF_DISABLED: 'scanned_pdf_disabled',
  MISSING_REQUIRED_METADATA: 'missing_required_metadata',
} as const;

export type PdfValidationRejectionReason =
  (typeof PdfValidationRejectionReason)[keyof typeof PdfValidationRejectionReason];

/** Public lowercase institutional resource kinds exposed by GET /recursos. */
export const AcademicResourceKind = {
  LABORATORY: 'laboratory',
  LIBRARY: 'library',
  STUDY_ROOM: 'study_room',
} as const;

export type AcademicResourceKind =
  (typeof AcademicResourceKind)[keyof typeof AcademicResourceKind];

/** Source validation scopes declared in the SyncAcademia OpenAPI contract. */
export const ResourceValidationScope = {
  PROJECT_REVIEW: 'project_review',
  INSTITUTIONAL_DOCUMENT: 'institutional_document',
} as const;

export type ResourceValidationScope =
  (typeof ResourceValidationScope)[keyof typeof ResourceValidationScope];

/** Public reference kinds supported by administrative reference endpoints. */
export const ReferenceKind = {
  RESOURCE: 'resource',
  EVALUATION: 'evaluation',
  ACADEMIC_DATE: 'academic_date',
} as const;

export type ReferenceKind = (typeof ReferenceKind)[keyof typeof ReferenceKind];

/** Public lifecycle states exposed for academic evaluations. */
export const AcademicEvaluationState = {
  SCHEDULED: 'scheduled',
  CANCELLED: 'cancelled',
} as const;

export type AcademicEvaluationState =
  (typeof AcademicEvaluationState)[keyof typeof AcademicEvaluationState];

/** Delivery modality values for draft and confirmed schedule classes. */
export const ScheduleClassModality = {
  IN_PERSON: 'in_person',
  ONLINE: 'online',
  HYBRID: 'hybrid',
  UNKNOWN: 'unknown',
} as const;

export type ScheduleClassModality =
  (typeof ScheduleClassModality)[keyof typeof ScheduleClassModality];

/** Machine-readable reasons returned when confirmation verification fails. */
export const ConfirmationRejectionReason = {
  EXPIRED: 'CONFIRMATION_EXPIRED',
  OPERATION_MISMATCH: 'CONFIRMATION_OPERATION_MISMATCH',
  RESOURCE_MISMATCH: 'CONFIRMATION_RESOURCE_MISMATCH',
  ACTOR_MISMATCH: 'CONFIRMATION_ACTOR_MISMATCH',
  INVALID: 'CONFIRMATION_INVALID',
} as const;

export type ConfirmationRejectionReason =
  (typeof ConfirmationRejectionReason)[keyof typeof ConfirmationRejectionReason];
