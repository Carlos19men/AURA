import {
  ReferenceKind,
  ResourceKind,
  ValidationScope,
} from './domain/syncacademia.enums.js';

/** Route segments exposed by the SyncAcademia resource catalog controller. */
export const ResourceCatalogRoute = {
  RESOURCES: 'recursos',
  REFERENCES_BY_ID: 'referencias/:referenceId',
} as const;

/** Stable OpenAPI operationIds for resource catalog endpoints. */
export const ResourceCatalogOperationId = {
  UPSERT_REFERENCE: 'syncacademia_mantener_referencia',
  LIST_RESOURCES: 'syncacademia_consultar_recursos',
} as const;

/** Standard institutional time zone required for weekly resource windows. */
export const CARACAS_TIME_ZONE = 'America/Caracas';

/** ISO day-of-week lower bound (1 = Monday). */
export const MIN_DAY_OF_WEEK = 1;

/** ISO day-of-week upper bound (7 = Sunday). */
export const MAX_DAY_OF_WEEK = 7;

/** Minimum allowed capacity value when resource capacity is provided. */
export const MIN_RESOURCE_CAPACITY = 1;

/** Minimum allowed `expectedVersion` for reference upserts (0 creates). */
export const MIN_EXPECTED_VERSION = 0;

/** Minimum allowed `version` for persisted source/reference records. */
export const MIN_RECORD_VERSION = 1;

/** Default page size returned by the resource catalog query endpoint. */
export const DEFAULT_RESOURCES_LIMIT = 20;

/** Minimum page size accepted by the resource catalog query endpoint. */
export const MIN_RESOURCES_LIMIT = 1;

/** Maximum page size accepted by the resource catalog query endpoint. */
export const MAX_RESOURCES_LIMIT = 100;

/** Review age threshold in days after which a stale warning is emitted. */
export const STALE_REVIEW_THRESHOLD_DAYS = 30;

/** Number of milliseconds in one calendar day. */
export const MS_PER_DAY = 86_400_000;

/** Number of milliseconds in one hour. */
export const MS_PER_HOUR = 3_600_000;

/** Retention window in hours for administrative idempotency records. */
export const IDEMPOTENCY_TTL_HOURS = 24;

/** Maximum length for free-text names, campuses, locations, and titles. */
export const MAX_TEXT_FIELD_LENGTH = 256;

/** Maximum length for filter query strings. */
export const MAX_QUERY_TEXT_LENGTH = 128;

/** Maximum length for opaque pagination cursors. */
export const MAX_CURSOR_LENGTH = 512;

/** Source string of the 24-hour HH:mm local time validation pattern. */
export const LOCAL_TIME_PATTERN_SOURCE = '^([01][0-9]|2[0-3]):[0-5][0-9]$';

/** Regular expression validating 24-hour HH:mm local times. */
export const LOCAL_TIME_PATTERN = /^([01][0-9]|2[0-3]):[0-5][0-9]$/;

/** Source string of the ISO calendar date YYYY-MM-DD validation pattern. */
export const ISO_DATE_PATTERN_SOURCE = '^\\d{4}-\\d{2}-\\d{2}$';

/** Regular expression validating ISO calendar dates (YYYY-MM-DD). */
export const ISO_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

/** Regular expression validating synthetic local confirmation headers. */
export const CONFIRMATION_ID_PATTERN = /^conf-[A-Za-z0-9._-]{1,120}$/;

/** Canonical enum value lists for decorators and Swagger metadata. */
export const RESOURCE_KIND_VALUES = [
  ResourceKind.LABORATORY,
  ResourceKind.LIBRARY,
  ResourceKind.STUDY_ROOM,
] as const;

export const REFERENCE_KIND_VALUES = [
  ReferenceKind.RESOURCE,
  ReferenceKind.EVALUATION,
  ReferenceKind.ACADEMIC_DATE,
] as const;

export const VALIDATION_SCOPE_VALUES = [
  ValidationScope.PROJECT_REVIEW,
  ValidationScope.INSTITUTIONAL_DOCUMENT,
] as const;

/** Business warnings surfaced on resource catalog responses. */
export const ResourceCatalogWarning = {
  EXTRAORDINARY_ACTIVITIES:
    'Confirmar presencialmente actividades extraordinarias.',
  EXPIRED_RESOURCES_EXCLUDED:
    'Se excluyeron recursos con vigencia vencida de las recomendaciones actuales.',
  STALE_REVIEW:
    'Uno o más recursos superan 30 días desde su última revisión; actualización pendiente.',
  EXPIRED_REFERENCE_REGISTERED:
    'La referencia registrada ya se encuentra vencida y no se recomendará como actual.',
  LOCAL_CONFIRMATION_DOUBLE:
    'CONFIRMATION_DOUBLE_ACTIVE: X-Confirmation-Id verified through local double ' +
    '(local_double); platform confirmation service is not connected.',
} as const;

/** Static error detail messages for resource catalog failures. */
export const ResourceCatalogErrorDetail = {
  MISSING_IDEMPOTENCY_KEY:
    'Idempotency-Key header is required and must be 1 to 128 characters.',
  MISSING_CONFIRMATION_ID:
    'X-Confirmation-Id header is required and must be 1 to 128 characters.',
  INVALID_CONFIRMATION_ID:
    'The provided X-Confirmation-Id could not be verified.',
  INVALID_CURSOR: 'The provided pagination cursor is malformed.',
  UNSUPPORTED_REFERENCE_KIND:
    'Only resource references are supported by this operation.',
  REFERENCE_ID_MISMATCH:
    'Path referenceId must match record.resourceId.',
  ON_SITE_CONFIRMATION_REQUIRED:
    'requiresOnSiteConfirmation must be true for catalog resources.',
  INVALID_CAPACITY: 'capacity must be a positive integer when provided.',
  INVALID_WEEKLY_WINDOW_DAY: 'dayOfWeek must be an integer between 1 and 7.',
  INVALID_WEEKLY_WINDOW_TIME:
    'Weekly window times must use HH:mm format with startLocalTime before endLocalTime.',
  INVALID_WEEKLY_WINDOW_TIME_ZONE:
    'Weekly window timeZone must be America/Caracas.',
  DUPLICATE_WEEKLY_WINDOW: 'Duplicate weekly windows are not allowed.',
  INVALID_VALIDITY_DATE:
    'Validity dates must be valid calendar dates in YYYY-MM-DD format.',
  INVALID_VALIDITY_RANGE:
    'validFrom must be earlier than or equal to validUntil.',
  INVALID_EXCEPTION_RANGE:
    'Each known exception must have startAt strictly earlier than endAt.',
  INSTITUTIONAL_DOCUMENT_REQUIRED:
    'institutional_document validationScope requires a verifiable documentId.',
  INSTITUTIONAL_DOCUMENT_UNVERIFIED:
    'The referenced institutional document could not be verified in storage.',
  REFERENCE_ALREADY_EXISTS:
    'A resource reference with this referenceId already exists.',
  REFERENCE_NOT_FOUND: 'The referenced resource does not exist.',
  VERSION_CONFLICT:
    'expectedVersion does not match the current persisted resource version.',
  IDEMPOTENCY_CONFLICT:
    'Idempotency-Key was already used with a different request payload or actor.',
} as const;

/** Static validation messages for resource catalog request DTOs. */
export const ResourceCatalogValidationMessage = {
  EXPECTED_VERSION_MUST_BE_INT: 'expectedVersion must be an integer.',
  EXPECTED_VERSION_MIN: 'expectedVersion must not be less than 0.',
  REFERENCE_KIND_INVALID:
    'kind must be one of: resource, evaluation, academic_date.',
  RESOURCE_KIND_INVALID:
    'kind must be one of: laboratory, library, study_room.',
  STRING_REQUIRED: 'Field must be a non-empty string.',
  STRING_MUST_BE_STRING: 'Field must be a string.',
  STRING_MAX_LENGTH: 'Field exceeds the maximum allowed length.',
  CAPACITY_INVALID: 'capacity must be a positive integer.',
  ARRAY_MUST_BE_STRING_ARRAY: 'Field must be an array of strings.',
  ARRAY_REQUIRED: 'Field must be an array.',
  DAY_OF_WEEK_INVALID: 'dayOfWeek must be an integer between 1 and 7.',
  LOCAL_TIME_INVALID: 'Time must match 24-hour HH:mm format.',
  TIME_ZONE_INVALID: 'timeZone must be America/Caracas.',
  DATE_TIME_INVALID: 'Timestamp must be a valid ISO 8601 date-time string.',
  DATE_INVALID: 'Date must match YYYY-MM-DD format.',
  BOOLEAN_REQUIRED: 'Field must be a boolean value.',
  VERSION_MIN: 'version must be an integer greater than or equal to 1.',
  VALIDATION_SCOPE_INVALID:
    'validationScope must be project_review or institutional_document.',
  LIMIT_INVALID: 'limit must be an integer between 1 and 100.',
  OBJECT_REQUIRED: 'record must be a valid resource object.',
} as const;

/** English OpenAPI summaries and descriptions for resource catalog routes. */
export const ResourceCatalogSwaggerText = {
  UPSERT_SUMMARY:
    'Create or update an orientative university resource reference.',
  UPSERT_DESCRIPTION:
    'Administrative endpoint requiring syncacademia:admin scope, ' +
    'Idempotency-Key, and verifiable X-Confirmation-Id. expectedVersion=0 ' +
    'creates a new resource; expectedVersion>0 updates the matching version. ' +
    'Reservations and real-time occupancy are out of scope and rejected.',
  LIST_SUMMARY:
    'List currently valid laboratories, libraries, and study rooms.',
  LIST_DESCRIPTION:
    'Returns orientative resources filtered by kind, campus, and capability ' +
    '(combined with AND). Expired references are excluded from current ' +
    'recommendations and warnings always instruct on-site confirmation.',
  REFERENCE_ID_PARAM_DESCRIPTION:
    'Business identifier of the resource reference (must match record.resourceId).',
  IDEMPOTENCY_HEADER_DESCRIPTION:
    'Required deduplication key (1-128 characters) scoped to actor, resource, ' +
    'and request payload for 24 hours.',
  CONFIRMATION_HEADER_DESCRIPTION:
    'Required verifiable confirmation reference (local double accepts conf-<id>).',
  UPSERT_OK_DESCRIPTION: 'Resource reference created or updated.',
  LIST_OK_DESCRIPTION: 'Paginated list of currently valid orientative resources.',
  BAD_REQUEST_DESCRIPTION:
    'Malformed payload, invalid cursor, missing Idempotency-Key, or disallowed ' +
    'out-of-scope field.',
  UNAUTHORIZED_DESCRIPTION: 'Missing or invalid Bearer authentication context.',
  FORBIDDEN_DESCRIPTION:
    'Missing required scope or unverifiable X-Confirmation-Id.',
  NOT_FOUND_DESCRIPTION:
    'Referenced resource does not exist for update (expectedVersion > 0).',
  CONFLICT_DESCRIPTION:
    'Version mismatch, duplicate creation, or Idempotency-Key conflict.',
  UNPROCESSABLE_ENTITY_DESCRIPTION:
    'Domain validation failed (dates, weekly windows, capacity, source scope, ' +
    'or requiresOnSiteConfirmation).',
  KIND_QUERY_DESCRIPTION: 'Optional resource kind filter.',
  CAMPUS_QUERY_DESCRIPTION: 'Optional campus filter (case-insensitive match).',
  CAPABILITY_QUERY_DESCRIPTION: 'Optional documented capability filter.',
  LIMIT_QUERY_DESCRIPTION: 'Maximum number of items per page (1-100, default 20).',
  CURSOR_QUERY_DESCRIPTION: 'Opaque pagination cursor from a previous response.',
} as const;

/** Reusable OpenAPI example values for resource catalog DTOs. */
export const ResourceCatalogSwaggerExample = {
  RESOURCE_ID: 'lab-001',
  RESOURCE_NAME: 'Laboratorio de Computación 1',
  CAMPUS: 'Guayana',
  LOCATION: 'Edificio de Ingeniería, Piso 2',
  CAPACITY: 30,
  CAPABILITY: 'pc-linux',
  CONDITION: 'Confirmar con el encargado antes de ingresar.',
  SOURCE_ID: 'src-lab-seed-001',
  SOURCE_TITLE: 'Catálogo semilla Laboratorios',
  DOCUMENT_ID: 'doc-lab-catalog-2026',
  REVIEWED_AT: '2026-12-15T10:00:00.000Z',
  VALID_FROM: '2026-01-01',
  VALID_UNTIL: '2027-12-31',
  UPDATED_AT: '2026-12-15T10:00:00.000Z',
  REQUEST_ID: 'req-sa13-001',
  DAY_OF_WEEK: 1,
  START_TIME: '08:00',
  END_TIME: '16:00',
} as const;

/** Reference metadata persisted for resource source origin tracking. */
export const RESOURCE_SOURCE_ORIGIN = 'admin_resource_catalog';

/** Initial version assigned to newly created references. */
export const INITIAL_REFERENCE_VERSION = 1;

/** Number of bytes/characters limit for default cursor encoding check. */
export const CURSOR_ENCODING = 'base64url';
