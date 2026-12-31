import { AcademicEvaluationState } from './domain/syncacademia.enums.js';

/** Minimum allowed percentage weight for an evaluation when present. */
export const MIN_WEIGHT_PERCENT = 0;

/** Maximum allowed percentage weight for an evaluation when present. */
export const MAX_WEIGHT_PERCENT = 100;

/** Canonical enum values for evaluation states in DTOs and Swagger. */
export const EVALUATION_STATE_VALUES = [
  AcademicEvaluationState.SCHEDULED,
  AcademicEvaluationState.CANCELLED,
] as const;

/** Source origin labels persisted in `academic_sources.metadata`. */
export const ReferenceSourceOrigin = {
  EVALUATION: 'admin_evaluation_reference',
  ACADEMIC_DATE: 'admin_academic_date_reference',
} as const;

/** Missing-field identifiers surfaced inside `meta.missingFields`. */
export const ReferenceMissingField = {
  WEIGHT_PERCENT: 'weightPercent',
  SOURCE_DOCUMENT_ID: 'source.documentId',
  SOURCE_VALID_UNTIL: 'source.validUntil',
} as const;

/** Business warnings surfaced on evaluation and academic date writes. */
export const AcademicReferenceWarning = {
  UNVERIFIED_MANUAL_SOURCE:
    'UNVERIFIED_MANUAL_SOURCE: La referencia se registró sin respaldo documental institucional certificado.',
  EXPIRED_REFERENCE_REGISTERED:
    'La referencia registrada ya se encuentra vencida y no se recomendará como actual.',
  LOCAL_CONFIRMATION_DOUBLE:
    'CONFIRMATION_DOUBLE_ACTIVE: X-Confirmation-Id verified through local double ' +
    '(local_double); platform confirmation service is not connected.',
} as const;

/** Static error detail messages for evaluation and academic date reference writes. */
export const AcademicReferenceErrorDetail = {
  UNSUPPORTED_REFERENCE_KIND:
    'Unsupported reference kind. Expected resource, evaluation, or academic_date.',
  EVALUATION_ID_MISMATCH:
    'Path referenceId must match record.evaluationId.',
  ACADEMIC_DATE_ID_MISMATCH:
    'Path referenceId must match record.academicDateId.',
  INVALID_DUE_AT: 'dueAt must be a valid ISO 8601 date-time string.',
  INVALID_WEIGHT_PERCENT:
    'weightPercent must be null or a finite number between 0 and 100.',
  INVALID_EVALUATION_STATE:
    'state must be one of: scheduled, cancelled.',
  EVALUATION_VERSION_MISMATCH:
    'record.version must match expectedVersion + 1.',
  INVALID_DATE_RANGE:
    'startAt and endAt must be valid ISO 8601 date-time strings with startAt earlier than or equal to endAt.',
  EMPTY_REQUIRED_FIELD:
    'Required text fields must be non-empty strings.',
  INVALID_REVIEWED_AT:
    'source.reviewedAt must be a valid ISO 8601 date-time string.',
  INVALID_SOURCE_VERSION:
    'source.version must be an integer greater than or equal to 1.',
  INSTITUTIONAL_DOCUMENT_REQUIRED:
    'institutional_document validationScope requires a verifiable documentId.',
  INSTITUTIONAL_DOCUMENT_UNVERIFIED:
    'The referenced institutional document could not be verified in storage.',
  REFERENCE_ALREADY_EXISTS:
    'A reference with this referenceId already exists.',
  REFERENCE_NOT_FOUND:
    'The referenced evaluation or academic date does not exist.',
  VERSION_CONFLICT:
    'expectedVersion does not match the current persisted reference version.',
  IDEMPOTENCY_CONFLICT:
    'Idempotency-Key was already used with a different request payload or actor.',
  MISSING_IDEMPOTENCY_KEY:
    'Idempotency-Key header is required and must be 1 to 128 characters.',
  MISSING_CONFIRMATION_ID:
    'X-Confirmation-Id header is required and must be 1 to 128 characters.',
  INVALID_CONFIRMATION_ID:
    'The provided X-Confirmation-Id could not be verified.',
  INVALID_REFERENCE_RECORD:
    'record does not match the required schema for the specified kind.',
} as const;

/** Static validation messages for evaluation and academic date DTOs. */
export const AcademicReferenceValidationMessage = {
  STATE_INVALID: 'state must be scheduled or cancelled.',
  WEIGHT_INVALID: 'weightPercent must be null or a number between 0 and 100.',
  BOOLEAN_REQUIRED: 'Field must be a boolean value.',
  UNKNOWN_KIND: 'kind must be one of: resource, evaluation, academic_date.',
} as const;
