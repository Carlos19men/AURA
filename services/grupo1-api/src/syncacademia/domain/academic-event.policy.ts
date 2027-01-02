import { randomUUID } from 'node:crypto';
import {
  containsProhibitedStringContent,
  isSafeIdentifierString,
} from '../../syncnotes/domain/events/event-content.guard.js';
import {
  ACADEMIC_EVENT_PRODUCER,
  ACADEMIC_EVENT_SCHEMA_VERSION,
  AcademicEventErrorMessage,
  AcademicEventIdPrefix,
  AcademicEventType,
  RETRY_BASE_DELAY_MS,
  RETRY_MAX_DELAY_MS,
} from '../academic-event.constants.js';
import type {
  AcademicEventEnvelope,
  AcademicEventRecord,
} from './academic-event.types.js';

const DECLARED_EVENT_TYPES: ReadonlySet<string> = new Set(
  Object.values(AcademicEventType),
);

/** Error raised when a stored change cannot be expressed as a contract event. */
export class InvalidAcademicEventError extends Error {}

/** Generates the identifier that stays stable across delivery retries. */
export function createAcademicEventId(): string {
  return `${AcademicEventIdPrefix.EVENT}${randomUUID()}`;
}

/** Keeps a caller-provided correlation id only when it is safe to publish. */
export function resolveEventCorrelationId(candidate: string): string {
  return isPublishableIdentifier(candidate)
    ? candidate
    : `${AcademicEventIdPrefix.CORRELATION}${randomUUID()}`;
}

/** Builds the contract envelope, rejecting secrets, free text and bad versions. */
export function buildAcademicEventEnvelope(
  record: AcademicEventRecord,
): AcademicEventEnvelope {
  if (!isDeclaredEventType(record.eventType)) {
    throw new InvalidAcademicEventError(AcademicEventErrorMessage.INVALID_TYPE);
  }

  const identifiers = [
    record.eventId,
    record.resourceId,
    record.correlationId,
    record.ownerExternalId,
    record.operationId,
  ].filter((value) => value !== null);
  if (!identifiers.every(isPublishableIdentifier)) {
    throw new InvalidAcademicEventError(
      AcademicEventErrorMessage.INVALID_IDENTIFIER,
    );
  }

  if (!Number.isSafeInteger(record.resourceVersion) || record.resourceVersion < 1) {
    throw new InvalidAcademicEventError(AcademicEventErrorMessage.INVALID_VERSION);
  }
  if (Number.isNaN(record.occurredAt.getTime())) {
    throw new InvalidAcademicEventError(AcademicEventErrorMessage.INVALID_DATE);
  }

  return {
    eventId: record.eventId,
    type: record.eventType,
    producer: ACADEMIC_EVENT_PRODUCER,
    occurredAt: record.occurredAt.toISOString(),
    schemaVersion: ACADEMIC_EVENT_SCHEMA_VERSION,
    resourceId: record.resourceId,
    resourceVersion: record.resourceVersion,
    correlationId: record.correlationId,
    data: {
      ownerId: record.ownerExternalId,
      operationId: record.operationId,
    },
  };
}

/** Exponential delay before the next attempt, given the attempts already made. */
export function computeRetryDelayMs(attempts: number): number {
  const exponent = Math.max(attempts - 1, 0);
  return Math.min(RETRY_BASE_DELAY_MS * 2 ** exponent, RETRY_MAX_DELAY_MS);
}

function isDeclaredEventType(value: string): value is AcademicEventType {
  return DECLARED_EVENT_TYPES.has(value);
}

function isPublishableIdentifier(value: string): boolean {
  return isSafeIdentifierString(value) && !containsProhibitedStringContent(value);
}
