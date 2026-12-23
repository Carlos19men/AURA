import {
  SYNCNOTES_EVENT_PRODUCER,
  SYNCNOTES_EVENT_SCHEMA_VERSION,
  SYNCNOTES_MATERIAL_EVENT_TYPES,
} from '../domain-events.types.js';
import { MILLISECONDS_PER_HOUR } from '../../infrastructure/syncnotes.config.js';

/** Maximum allowed length for event identifier strings. */
export const MAX_EVENT_IDENTIFIER_LENGTH = 128;

/** Number of hours retained in the default deduplication window. */
export const DEFAULT_DEDUPE_WINDOW_HOURS = 24;

/** Default deduplication window duration in milliseconds. */
export const DEFAULT_DEDUPE_WINDOW_MS =
  DEFAULT_DEDUPE_WINDOW_HOURS * MILLISECONDS_PER_HOUR;

/** Default maximum number of event IDs kept in the deduplicator cache. */
export const DEFAULT_MAX_DEDUPE_ENTRIES = 10_000;

/** Minimum valid positive safe integer for resource versions. */
export const MIN_RESOURCE_VERSION = 1;

/** Number of hex characters sliced from the SHA-256 digest for event IDs. */
export const EVENT_ID_DIGEST_LENGTH = 32;

/** Hash algorithm used to derive deterministic event identifiers. */
export const EVENT_ID_HASH_ALGORITHM = 'sha256';

/** Text encoding used when hashing deterministic event payloads. */
export const EVENT_ID_HASH_ENCODING = 'utf8';

/** Digest output format for deterministic event identifiers. */
export const EVENT_ID_DIGEST_ENCODING = 'hex';

/** Prefix prepended to deterministic SyncNotes event IDs. */
export const EVENT_ID_PREFIX = 'evt-sn-';

/** Prefix prepended to generated correlation IDs. */
export const CORRELATION_ID_PREFIX = 'corr-';

/** Separator between event type and resource ID in version scope keys. */
export const VERSION_SCOPE_SEPARATOR = '::';

/** Upper bound (exclusive) for ASCII control characters. */
export const ASCII_CONTROL_CHAR_LIMIT = 0x20;

/** ASCII code point for the DEL control character. */
export const ASCII_DEL_CHAR_CODE = 0x7f;

/** Event type identifiers emitted by SyncNotes material transitions. */
export const SyncnotesEventType = {
  MATERIAL_INDEXED: 'syncnotes.material.indexado.v1',
  MATERIAL_AUDIENCE_UPDATED: 'syncnotes.material.audiencia-actualizada.v1',
  MATERIAL_RETIRED: 'syncnotes.material.retirado.v1',
} as const;

/** Machine-readable deduplication decision reasons. */
export const DeduplicationReason = {
  DUPLICATE_EVENT_ID: 'duplicate_event_id',
  STALE_RESOURCE_VERSION: 'stale_resource_version',
  ACCEPTED: 'accepted',
} as const;

/** Error codes thrown during domain event validation. */
export const DomainEventErrorCode = {
  INVALID_EVENT_ENVELOPE: 'INVALID_EVENT_ENVELOPE',
  UNEXPECTED_EVENT_FIELD: 'UNEXPECTED_EVENT_FIELD',
  UNSUPPORTED_EVENT_TYPE: 'UNSUPPORTED_EVENT_TYPE',
  PROHIBITED_EVENT_CONTENT: 'PROHIBITED_EVENT_CONTENT',
} as const;

/** Canonical field names used in validation errors and envelope checks. */
export const EventFieldName = {
  EVENT_ID: 'eventId',
  RESOURCE_ID: 'resourceId',
  CORRELATION_ID: 'correlationId',
  OWNER_ID: 'ownerId',
  OPERATION_ID: 'operationId',
  DATA_OWNER_ID: 'data.ownerId',
  DATA_OPERATION_ID: 'data.operationId',
} as const;

/** Validation error messages for SyncNotes domain event envelopes. */
export const DOMAIN_EVENT_ERROR_MESSAGES = {
  ENVELOPE_NOT_PLAIN_OBJECT: 'Domain event envelope must be a plain object',
  unexpectedEnvelopeField: (key: string): string =>
    `Unexpected field "${key}" in SyncNotes domain event envelope; only AsyncAPI contract fields are allowed`,
  UNSUPPORTED_EVENT_TYPE:
    'Event type must be a supported syncnotes.material.*.v1 event name',
  INVALID_PRODUCER: `Event producer must be "${SYNCNOTES_EVENT_PRODUCER}"`,
  INVALID_SCHEMA_VERSION: `Event schemaVersion must be ${SYNCNOTES_EVENT_SCHEMA_VERSION}`,
  INVALID_RESOURCE_VERSION:
    'Event resourceVersion must be a positive safe integer (>= 1)',
  INVALID_OCCURRED_AT:
    'Event occurredAt must be a valid ISO-8601 date-time string',
  DATA_NOT_PLAIN_OBJECT:
    'Event data must be a plain object with ownerId and operationId',
  unexpectedDataField: (key: string): string =>
    `Unexpected field "data.${key}" in SyncNotes domain event payload; private content and extra metadata are prohibited`,
  MISSING_DATA_FIELDS:
    'Event data must explicitly include both ownerId and operationId (string or null)',
  binaryContentInField: (fieldName: string): string =>
    `Binary content is prohibited in event field "${fieldName}"`,
  nonEmptyStringField: (fieldName: string): string =>
    `Event field "${fieldName}" must be a non-empty string`,
  controlCharsInField: (fieldName: string): string =>
    `Event field "${fieldName}" contains prohibited control or multiline characters`,
  maxLengthExceededInField: (fieldName: string): string =>
    `Event field "${fieldName}" exceeds maximum safe identifier length (${MAX_EVENT_IDENTIFIER_LENGTH})`,
  prohibitedContentInField: (fieldName: string, matchedRule: string): string =>
    `Event field "${fieldName}" contains prohibited sensitive content (${matchedRule})`,
  whitespaceInField: (fieldName: string): string =>
    `Event field "${fieldName}" must be an identifier reference without whitespace or free text`,
} as const;

/** Allowed root-level keys in a SyncNotes domain event envelope. */
export const ALLOWED_ENVELOPE_KEYS: ReadonlySet<string> = new Set([
  'eventId',
  'type',
  'producer',
  'occurredAt',
  'schemaVersion',
  'resourceId',
  'resourceVersion',
  'correlationId',
  'data',
]);

/** Allowed keys inside the `data` payload of a SyncNotes domain event. */
export const ALLOWED_DATA_KEYS: ReadonlySet<string> = new Set([
  EventFieldName.OWNER_ID,
  EventFieldName.OPERATION_ID,
]);

/** Allowed SyncNotes material event type names. */
export const ALLOWED_EVENT_TYPES: ReadonlySet<string> = new Set(
  SYNCNOTES_MATERIAL_EVENT_TYPES,
);

/** Matches ISO-8601 date-time strings with optional fractional seconds. */
export const ISO_DATE_TIME_REGEX =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?(?:Z|[+-]\d{2}:\d{2})$/;

/** Matches any whitespace character inside identifier fields. */
export const WHITESPACE_REGEX = /\s/;

/** Rule entry describing a prohibited sensitive or binary content pattern. */
export interface ProhibitedContentPattern {
  readonly reason: string;
  readonly pattern: RegExp;
}

/** Patterns rejected inside SyncNotes domain event identifiers and payloads. */
export const PROHIBITED_CONTENT_PATTERNS: ReadonlyArray<ProhibitedContentPattern> =
  [
    {
      reason: 'authorization header or bearer token',
      pattern: /(?:^|\s)(?:bearer|basic)\s+[a-z0-9._~+/-]{8,}/i,
    },
    {
      reason: 'JWT token',
      pattern:
        /\beyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/,
    },
    {
      reason: 'credential or secret assignment',
      pattern:
        /\b(?:password|passwd|secret|token|access_token|refresh_token|api_key|apikey|client_secret|authorization)\s*[:=]\s*\S+/i,
    },
    {
      reason: 'known API key or cloud credential prefix',
      pattern:
        /\b(?:sk-[A-Za-z0-9_-]{12,}|ghp_[A-Za-z0-9]{12,}|glpat-[A-Za-z0-9_-]{12,}|xox[baprs]-[A-Za-z0-9-]{10,}|AIza[0-9A-Za-z_-]{16,}|ya29\.[0-9A-Za-z._-]{12,}|AKIA[0-9A-Z]{16})\b/,
    },
    {
      reason: 'private key PEM block',
      pattern: /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----/i,
    },
    {
      reason: 'embedded credentials in URI',
      pattern: /[a-z][a-z0-9+.-]*:\/\/[^/\s:@]+:[^/\s@]+@/i,
    },
    {
      reason: 'inline base64 data URI',
      pattern: /data:[a-z0-9.+/-]+;base64,/i,
    },
    {
      reason: 'raw PDF document signature',
      pattern: /%PDF-\d\.\d/i,
    },
    {
      reason: 'raw ZIP/XLSX binary signature',
      pattern: /PK\u0003\u0004/,
    },
  ];
