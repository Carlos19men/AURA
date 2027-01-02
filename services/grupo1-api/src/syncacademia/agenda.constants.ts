/** Route segments exposed for SyncAcademia agenda queries. */
export const AgendaRoute = {
  AGENDA: 'agenda',
} as const;

/** OpenAPI operationId published in the SyncAcademia contract for agenda queries. */
export const AgendaOperationId = {
  GET_AGENDA: 'syncacademia_consultar_agenda',
} as const;

/** Guardrails limiting agenda projection intervals and result sizes. */
export const AgendaLimits = {
  MAX_INTERVAL_DAYS: 31,
  MAX_OCCURRENCES: 1000,
  MAX_QUERY_TIMESTAMP_LENGTH: 64,
} as const;

/** Daily window bounds (in minutes from midnight, America/Caracas) for free windows. */
export const AgendaFreeWindowBounds = {
  DAY_START_MINUTES: 7 * 60,
  DAY_END_MINUTES: 21 * 60,
  MIN_GAP_MINUTES: 30,
  MINUTES_PER_HOUR: 60,
} as const;

/** Fixed UTC offset for America/Caracas (no daylight saving time). */
export const CARACAS_UTC_OFFSET = '-04:00';

/** Pattern matching ISO 8601 date-time strings that carry an explicit offset. */
export const ISO_DATETIME_WITH_OFFSET_PATTERN =
  /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,9}))?(Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/i;

/** Pattern matching ISO 8601 date-time strings that omit a timezone offset. */
export const ISO_DATETIME_WITHOUT_OFFSET_PATTERN =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?$/;

/** Canonical missing-field identifiers surfaced inside `meta.missingFields`. */
export const AgendaMissingField = {
  CLASSES: 'classes',
} as const;

/** Default source display values for student-confirmed schedule occurrences. */
export const AgendaSourceDefaults = {
  PERSONAL_SCHEDULE_SOURCE_TITLE:
    'Horario personal confirmado por el estudiante',
} as const;

/** Business warnings surfaced in agenda response metadata. */
export const AgendaWarning = {
  NO_CONFIRMED_SCHEDULE:
    'NO_CONFIRMED_SCHEDULE: No confirmed personal schedule exists for this academic period.',
  PERSONAL_SCHEDULE_SOURCE:
    'PERSONAL_SCHEDULE_SOURCE: Class occurrences come from the student-confirmed ' +
    'personal schedule and are not institutionally certified.',
  EVALUATIONS_NOT_INCLUDED:
    'EVALUATIONS_NOT_INCLUDED: Shared institutional evaluations and academic dates ' +
    'are not included in this agenda response (only synced personal Canvas ' +
    'assignments are included when connected).',
} as const;

/** Static error detail messages without interpolated personal data. */
export const AgendaErrorDetail = {
  EMPTY_PERIOD_ID: 'periodId must be a non-empty string.',
  MISSING_TIMEZONE_OFFSET:
    'from and to must be ISO 8601 date-time strings with an explicit timezone ' +
    'offset (Z or ±HH:MM).',
  INVALID_DATE_TIME: 'from and to must be valid ISO 8601 date-time strings.',
  INVALID_INTERVAL_ORDER: 'from must be strictly earlier than to.',
  INTERVAL_TOO_WIDE:
    'The requested agenda interval exceeds the maximum allowed window of 31 days.',
  PROJECTION_LIMIT_EXCEEDED:
    'The requested agenda interval produces more than 1000 class occurrences; ' +
    'narrow the interval.',
  ACADEMIC_PERIOD_NOT_FOUND: 'The referenced academic period does not exist.',
} as const;

/** Static validation error messages for GET /api/v1/syncacademia/agenda query DTO. */
export const AgendaValidationMessage = {
  PERIOD_ID_STRING: 'periodId must be a string.',
  PERIOD_ID_REQUIRED: 'periodId must not be empty.',
  PERIOD_ID_MAX_LENGTH:
    'periodId must be shorter than or equal to 128 characters.',
  FROM_STRING: 'from must be a string.',
  FROM_REQUIRED: 'from must not be empty.',
  FROM_MAX_LENGTH: 'from must be shorter than or equal to 64 characters.',
  TO_STRING: 'to must be a string.',
  TO_REQUIRED: 'to must not be empty.',
  TO_MAX_LENGTH: 'to must be shorter than or equal to 64 characters.',
} as const;

/** English OpenAPI summaries and descriptions for the agenda endpoint. */
export const AgendaSwaggerText = {
  GET_AGENDA_SUMMARY: 'Retrieve confirmed class occurrences for an interval.',
  GET_AGENDA_DESCRIPTION:
    'Materializes the authenticated student active confirmed schedule into concrete ' +
    'class occurrences overlapping the half-open [from, to) interval and bounded by ' +
    'the target academic period in America/Caracas. Excludes drafts, superseded ' +
    'versions, evaluations, and institutional academic dates. Rejects missing offsets, ' +
    'reversed ranges, intervals wider than 31 days, or projections over 1000 items ' +
    'without silent truncation.',
  GET_AGENDA_OK_DESCRIPTION:
    'Concrete class occurrences ordered by startAt, with source traceability, ' +
    'completeness, and warnings.',
  BAD_REQUEST_DESCRIPTION:
    'Missing required query parameter, invalid type, or disallowed extra parameter ' +
    '(such as studentId).',
  UNAUTHORIZED_DESCRIPTION: 'Missing or invalid Bearer authentication context.',
  FORBIDDEN_DESCRIPTION: 'Authenticated actor lacks syncacademia:read scope.',
  NOT_FOUND_DESCRIPTION: 'Referenced academic period does not exist.',
  UNPROCESSABLE_ENTITY_DESCRIPTION:
    'Blank periodId, missing timezone offset, invalid date-time, from >= to, ' +
    'interval wider than 31 days, or projection exceeding 1000 occurrences.',
  PERIOD_ID_PARAM_DESCRIPTION:
    'Identifier, code, or UUID of the target academic period.',
  FROM_PARAM_DESCRIPTION:
    'Inclusive interval start as ISO 8601 date-time with explicit timezone offset.',
  TO_PARAM_DESCRIPTION:
    'Exclusive interval end as ISO 8601 date-time with explicit timezone offset.',
  CLASSES_DESCRIPTION:
    'Concrete class occurrences overlapping [from, to), ordered by startAt.',
  EVALUATIONS_DESCRIPTION:
    'Always empty while shared evaluation lookup (SA-11/SA-12) is out of scope.',
  ACADEMIC_DATES_DESCRIPTION:
    'Always empty while institutional academic date lookup (SA-11/SA-12) is out of scope.',
} as const;

/** Reusable OpenAPI example values for agenda DTO properties. */
export const AgendaSwaggerExample = {
  PERIOD_ID: 'period-2026-1',
  FROM: '2026-01-12T00:00:00-04:00',
  TO: '2026-01-19T00:00:00-04:00',
  CLASS_ID: '00000000-0000-4000-8000-000000000401:2026-01-13',
  SUBJECT_ID: 'subject-calculo-1',
  COURSE_OFFERING_ID: 'offering-calculo-1-2026-1-a',
  CLASS_TITLE: 'Cálculo I',
  START_AT: '2026-01-13T10:00:00-04:00',
  END_AT: '2026-01-13T12:00:00-04:00',
  ROOM: 'Aula 201',
  TEACHER: 'Prof. García',
  SOURCE_ID: '00000000-0000-4000-8000-000000000101',
  DOCUMENT_ID: 'doc-horario-2026-01',
  REVIEWED_AT: '2026-01-10T14:00:00.000Z',
  VALID_FROM: '2026-01-12',
  VALID_UNTIL: '2026-06-30',
} as const;
