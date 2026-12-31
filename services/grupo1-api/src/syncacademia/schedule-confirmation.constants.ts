import {
  ConfirmationRejectionReason,
  ScheduleClassModality,
} from './domain/syncacademia.enums.js';
import { ACADEMIC_TIMEZONE } from './syncacademia.constants.js';

/** Route segments exposed for reviewing and confirming schedule imports. */
export const ScheduleConfirmationRoute = {
  IMPORT_BY_ID: 'importaciones/:importId',
  CONFIRM_IMPORT: 'importaciones/:importId/confirmacion',
} as const;

/** Route parameter names used by schedule review and confirmation endpoints. */
export const ScheduleConfirmationParam = {
  IMPORT_ID: 'importId',
} as const;

/** OpenAPI operationIds published in the SyncAcademia contract. */
export const ScheduleConfirmationOperationId = {
  GET_IMPORT_DRAFT: 'syncacademia_consultar_extraccion',
  CONFIRM_SCHEDULE: 'syncacademia_confirmar_horario',
} as const;

/** Minimum number of classes required to confirm an academic load. */
export const MIN_CONFIRMED_CLASSES = 1;

/** Maximum number of classes accepted in a single confirmation request. */
export const MAX_CONFIRMED_CLASSES = 100;

/** Minimum version number exposed by ImportDraft, ConfirmationRequest, and AcademicLoad. */
export const MIN_SCHEDULE_VERSION = 1;

/** Expiration window in hours for an unconfirmed schedule import draft. */
export const SCHEDULE_REVIEW_EXPIRY_HOURS = 24;

/** Retention window in hours for schedule confirmation idempotency keys. */
export const SCHEDULE_IDEMPOTENCY_TTL_HOURS = 24;

/** Number of milliseconds in one hour. */
export const SCHEDULE_MS_PER_HOUR = 3_600_000;

/** Maximum character length for optional free-text fields on schedule classes. */
export const MAX_CLASS_TEXT_LENGTH = 256;

/** Fallback class title used when an extracted draft class lacks subject and course text. */
export const DEFAULT_UNTITLED_CLASS_TITLE = 'Untitled class';

/** Fallback document identifier used only if a legacy source has no documentId. */
export const UNKNOWN_DOCUMENT_ID = 'unknown-document';

/** Resource kind recorded in ImportOperation.metadata.resultRefs upon confirmation. */
export const ACADEMIC_LOAD_RESULT_KIND = 'academic_load';

/** Synthetic local confirmation prefix treated as expired by the local verifier double. */
export const EXPIRED_CONFIRMATION_PREFIX = 'conf-expired-';

/** Allowed class modality values in draft and confirmation payloads. */
export const SCHEDULE_CLASS_MODALITIES = [
  ScheduleClassModality.IN_PERSON,
  ScheduleClassModality.ONLINE,
  ScheduleClassModality.HYBRID,
  ScheduleClassModality.UNKNOWN,
] as const;

/** Allowed timezone constant for schedule classes. */
export const SCHEDULE_ALLOWED_TIMEZONES = [ACADEMIC_TIMEZONE] as const;

/** Business warnings surfaced on draft review and confirmation responses. */
export const ScheduleConfirmationWarning = {
  PREVIOUS_LOAD_REPLACED:
    'PREVIOUS_LOAD_REPLACED: Confirmed schedule replaced the previous active ' +
    'academic load for this period and incremented its version.',
  LOCAL_CONFIRMATION_DOUBLE:
    'CONFIRMATION_DOUBLE_ACTIVE: X-Confirmation-Id verified through local double ' +
    '(local_double); platform confirmation service is not connected.',
} as const;

/** Static error detail messages without interpolated personal data. */
export const ScheduleConfirmationErrorDetail = {
  INVALID_IMPORT_ID: 'importId must be a valid RFC 4122 UUID.',
  IMPORT_NOT_FOUND: 'The requested schedule import does not exist.',
  IMPORT_OWNERSHIP_DENIED:
    'The schedule import does not belong to the authenticated actor.',
  DRAFT_NOT_READY:
    'The schedule import is still processing and its draft is not ready yet.',
  DRAFT_UNAVAILABLE:
    'No reviewable schedule draft is available for this import operation.',
  IMPORT_ALREADY_CONFIRMED:
    'The schedule import has already been confirmed and cannot be confirmed again.',
  IMPORT_NOT_CONFIRMABLE:
    'Only schedule imports in needs_input state can be confirmed.',
  IMPORT_EXPIRED:
    'The schedule import draft has expired and can no longer be confirmed.',
  MISSING_IDEMPOTENCY_KEY:
    'Idempotency-Key header is required and must be 1 to 128 characters.',
  MISSING_CONFIRMATION_ID:
    'X-Confirmation-Id header is required and must be 1 to 128 characters.',
  CONFIRMATION_INVALID:
    'The provided X-Confirmation-Id could not be verified.',
  CONFIRMATION_EXPIRED:
    'The provided X-Confirmation-Id has expired.',
  CONFIRMATION_OPERATION_MISMATCH:
    'The provided X-Confirmation-Id belongs to a different operation.',
  CONFIRMATION_RESOURCE_MISMATCH:
    'The provided X-Confirmation-Id belongs to a different import.',
  CONFIRMATION_ACTOR_MISMATCH:
    'The provided X-Confirmation-Id belongs to a different actor.',
  MISSING_PERIOD_CONTEXT:
    'The schedule import is missing its target academic period context.',
  PERIOD_NOT_OPEN:
    'The academic period is closed or archived and cannot be confirmed.',
  VERSION_CONFLICT:
    'expectedVersion does not match the next version of the period academic load.',
  IDEMPOTENCY_CONFLICT:
    'Idempotency-Key was already used with a different confirmation payload or actor.',
  EMPTY_CLASSES: 'At least one class is required to confirm the academic load.',
  TOO_MANY_CLASSES:
    'A confirmation request cannot contain more than 100 classes.',
  MISSING_REQUIRED_CLASS_FIELD:
    'One or more required class fields are missing or empty.',
  INVALID_CLASS_FIELD_LENGTH:
    'One or more class fields exceed the maximum allowed length.',
  INVALID_DAY_OF_WEEK: 'dayOfWeek must be an integer between 1 and 7.',
  INVALID_LOCAL_TIME:
    'Class times must use HH:mm format with startLocalTime strictly before endLocalTime.',
  INVALID_TIME_ZONE: 'timeZone must be America/Caracas.',
  INVALID_DATE_FORMAT:
    'Class dates must be valid calendar dates in YYYY-MM-DD format.',
  INVALID_DATE_RANGE: 'startsOn must be earlier than or equal to endsOn.',
  CLASS_DATE_OUTSIDE_PERIOD:
    'Class startsOn and endsOn dates must fall within the target academic period.',
  INVALID_MODALITY:
    'modality must be one of: in_person, online, hybrid, unknown.',
  DUPLICATE_CONFIRMED_CLASS:
    'Duplicate class entries are not allowed in the same confirmation request.',
} as const;

/** Maps confirmation verifier rejection reasons to static HTTP error details. */
export const CONFIRMATION_REJECTION_DETAIL: Record<
  ConfirmationRejectionReason,
  string
> = {
  [ConfirmationRejectionReason.EXPIRED]:
    ScheduleConfirmationErrorDetail.CONFIRMATION_EXPIRED,
  [ConfirmationRejectionReason.OPERATION_MISMATCH]:
    ScheduleConfirmationErrorDetail.CONFIRMATION_OPERATION_MISMATCH,
  [ConfirmationRejectionReason.RESOURCE_MISMATCH]:
    ScheduleConfirmationErrorDetail.CONFIRMATION_RESOURCE_MISMATCH,
  [ConfirmationRejectionReason.ACTOR_MISMATCH]:
    ScheduleConfirmationErrorDetail.CONFIRMATION_ACTOR_MISMATCH,
  [ConfirmationRejectionReason.INVALID]:
    ScheduleConfirmationErrorDetail.CONFIRMATION_INVALID,
};

/** Static validation error messages for schedule confirmation request DTOs. */
export const ScheduleConfirmationValidationMessage = {
  EXPECTED_VERSION_INT: 'expectedVersion must be an integer.',
  EXPECTED_VERSION_MIN: 'expectedVersion must not be less than 1.',
  CLASSES_ARRAY: 'classes must be an array.',
  CLASSES_MIN_SIZE: 'classes must contain at least 1 item.',
  CLASSES_MAX_SIZE: 'classes must contain at most 100 items.',
  STRING_REQUIRED: 'Field must be a non-empty string.',
  STRING_TYPE: 'Field must be a string.',
  STRING_MAX_LENGTH: 'Field exceeds the maximum allowed length.',
  DAY_OF_WEEK_INVALID: 'dayOfWeek must be an integer between 1 and 7.',
  LOCAL_TIME_INVALID: 'Time must match 24-hour HH:mm format.',
  TIME_ZONE_INVALID: 'timeZone must be America/Caracas.',
  DATE_INVALID: 'Date must match YYYY-MM-DD format.',
  MODALITY_INVALID:
    'modality must be one of: in_person, online, hybrid, unknown.',
} as const;

/** English OpenAPI summaries and descriptions for draft review and confirmation routes. */
export const ScheduleConfirmationSwaggerText = {
  GET_DRAFT_SUMMARY: 'Review an extracted schedule draft before confirmation.',
  GET_DRAFT_DESCRIPTION:
    'Returns the unconfirmed ImportDraft owned by the authenticated student, ' +
    'including extracted classes, review issues, and the version expected to ' +
    'confirm the personal academic load. Reading this draft never creates or ' +
    'modifies the active academic load.',
  CONFIRM_SUMMARY: 'Confirm a corrected schedule draft as a versioned academic load.',
  CONFIRM_DESCRIPTION:
    'Validates explicit confirmation authorization (X-Confirmation-Id), ' +
    'idempotency (Idempotency-Key), optimistic concurrency (expectedVersion), ' +
    'and corrected class invariants (ISO weekday, startLocalTime < endLocalTime, ' +
    'period bounds, and America/Caracas timezone). Transitions the import ' +
    'operation to succeeded and replaces any previous active load for the same ' +
    'period with a version increment warning.',
  IMPORT_ID_PARAM_DESCRIPTION:
    'UUID identifier of the schedule import operation (importId).',
  IDEMPOTENCY_HEADER_DESCRIPTION:
    'Required deduplication key (1-128 characters) scoped to actor, import, ' +
    'and confirmation payload for 24 hours.',
  CONFIRMATION_HEADER_DESCRIPTION:
    'Required verifiable confirmation reference scoped to this operation and ' +
    'import (presence alone is not sufficient).',
  GET_DRAFT_OK_DESCRIPTION: 'Unconfirmed schedule draft ready for review.',
  CONFIRM_OK_DESCRIPTION: 'Confirmed personal academic load with version.',
  BAD_REQUEST_DESCRIPTION:
    'Malformed importId, missing required header, invalid payload shape, or ' +
    'disallowed extra properties.',
  UNAUTHORIZED_DESCRIPTION: 'Missing or invalid Bearer authentication context.',
  FORBIDDEN_DESCRIPTION:
    'Foreign import owner, missing scope, or unverifiable/expired/mismatched ' +
    'X-Confirmation-Id.',
  NOT_FOUND_DESCRIPTION: 'Referenced schedule import does not exist.',
  CONFLICT_DESCRIPTION:
    'Stale expectedVersion, already confirmed or non-ready import, or ' +
    'Idempotency-Key reused with different payload.',
  UNPROCESSABLE_ENTITY_DESCRIPTION:
    'Invalid or empty required class fields, invalid time/date order, period ' +
    'mismatch or closed period, unsupported timezone, or expired draft.',
  DRAFT_VERSION_DESCRIPTION:
    'Version that will be assigned to the academic load when confirmed (or ' +
    'the already confirmed version if succeeded).',
  LOAD_ID_DESCRIPTION: 'Unique UUID identifier of the confirmed academic load.',
  LOAD_VERSION_DESCRIPTION:
    'Sequential version number of the confirmed academic load for the period.',
  LOAD_CONFIRMED_AT_DESCRIPTION:
    'ISO 8601 timestamp recorded when the academic load was confirmed.',
} as const;

/** Reusable OpenAPI example values for schedule draft and confirmation DTOs. */
export const ScheduleConfirmationSwaggerExample = {
  IMPORT_ID: '00000000-0000-4000-8000-000000000201',
  LOAD_ID: '00000000-0000-4000-8000-000000000301',
  PERIOD_ID: 'period-2026-1',
  DOCUMENT_ID: 'doc-horario-2026-01',
  SUBJECT_ID: 'subject-calculo-1',
  COURSE_OFFERING_ID: 'offering-calculo-1-2026-1-a',
  CLASS_TITLE: 'Cálculo I',
  DAY_OF_WEEK: 2,
  START_TIME: '10:00',
  END_TIME: '12:00',
  STARTS_ON: '2026-01-12',
  ENDS_ON: '2026-06-30',
  ROOM: 'Aula 201',
  TEACHER: 'Prof. García',
  CONFIRMED_AT: '2026-12-30T14:00:00.000Z',
  ISSUE_PATH: 'classes[0].subjectId',
  ISSUE_MESSAGE:
    'subjectId could not be resolved explicitly and blocks confirmation.',
} as const;
