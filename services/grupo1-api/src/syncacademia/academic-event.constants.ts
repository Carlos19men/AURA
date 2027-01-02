import { MS_PER_HOUR } from './resource-catalog.constants.js';

/** Producer declared by `contracts/grupo1/grupo1.asyncapi.json`. */
export const ACADEMIC_EVENT_PRODUCER = 'g1.syncacademia';

/** Version of the event envelope schema. */
export const ACADEMIC_EVENT_SCHEMA_VERSION = 1;

/** Content type of every published message. */
export const ACADEMIC_EVENT_CONTENT_TYPE = 'application/json';

/** Event names declared for SyncAcademia in the Group 1 AsyncAPI contract. */
export const AcademicEventType = {
  LOAD_UPDATED: 'syncacademia.carga.actualizada.v1',
  EVALUATION_UPDATED: 'syncacademia.evaluacion.actualizada.v1',
  RESOURCE_UPDATED: 'syncacademia.recurso.actualizado.v1',
  CALENDAR_UPDATED: 'syncacademia.calendario.actualizado.v1',
} as const;

export type AcademicEventType =
  (typeof AcademicEventType)[keyof typeof AcademicEventType];

/** Prefixes of generated event and correlation identifiers. */
export const AcademicEventIdPrefix = {
  EVENT: 'evt-sa-',
  CORRELATION: 'corr-',
} as const;

/** Reasons stored when an event is not delivered. Never contains raw errors. */
export const AcademicEventFailureCode = {
  INVALID_EVENT: 'INVALID_EVENT',
  TRANSPORT_ERROR: 'TRANSPORT_ERROR',
  DELIVERY_WINDOW_EXPIRED: 'DELIVERY_WINDOW_EXPIRED',
} as const;

export type AcademicEventFailureCode =
  (typeof AcademicEventFailureCode)[keyof typeof AcademicEventFailureCode];

/** Messages raised when an envelope breaks the contract. */
export const AcademicEventErrorMessage = {
  INVALID_TYPE: 'The academic event type is not declared in the contract.',
  INVALID_IDENTIFIER: 'The academic event contains an unsafe identifier.',
  INVALID_VERSION: 'The academic event version must be a positive integer.',
  INVALID_DATE: 'The academic event date is not valid.',
} as const;

/** Log messages emitted by the event dispatcher. */
export const AcademicEventLogMessage = {
  RUN_FAILED: 'The academic event dispatch run failed.',
  DELIVERY_FAILED: 'An academic event was not delivered and will be retried.',
  EVENT_REJECTED: 'An academic event breaks the contract and was discarded.',
  EVENTS_EXPIRED: 'Academic events exhausted their delivery window.',
} as const;

/** Environment variables read by the event dispatcher and its transport. */
export const AcademicEventEnv = {
  DISPATCH_INTERVAL_MS: 'SYNCACADEMIA_EVENT_DISPATCH_INTERVAL_MS',
  REDIS_URL: 'REDIS_URL',
} as const;

export const DEFAULT_DISPATCH_INTERVAL_MS = 2_000;
export const DISPATCH_BATCH_SIZE = 50;
export const MAINTENANCE_INTERVAL_MS = 60_000;

/** Time a dispatcher owns an event before another instance may retry it. */
export const DISPATCH_LEASE_MS = 30_000;

export const RETRY_BASE_DELAY_MS = 2_000;
export const RETRY_MAX_DELAY_MS = 300_000;

const DELIVERY_WINDOW_HOURS = 24;
const RETENTION_HOURS = 168;

/** Retry window proposed in `contracts/grupo1/SYNCACADEMIA.md`. */
export const DELIVERY_WINDOW_MS = DELIVERY_WINDOW_HOURS * MS_PER_HOUR;

/** Seven-day event log retention proposed in the same contract. */
export const EVENT_RETENTION_MS = RETENTION_HOURS * MS_PER_HOUR;
