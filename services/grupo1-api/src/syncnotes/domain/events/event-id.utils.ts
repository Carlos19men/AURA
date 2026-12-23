import { createHash, randomUUID } from 'node:crypto';
import {
  SYNCNOTES_EVENT_PRODUCER,
  SYNCNOTES_EVENT_SCHEMA_VERSION,
  type SyncnotesMaterialEventType,
} from '../domain-events.types.js';
import {
  containsProhibitedStringContent,
  isSafeIdentifierString,
} from './event-content.guard.js';
import {
  CORRELATION_ID_PREFIX,
  EVENT_ID_DIGEST_ENCODING,
  EVENT_ID_DIGEST_LENGTH,
  EVENT_ID_HASH_ALGORITHM,
  EVENT_ID_HASH_ENCODING,
  EVENT_ID_PREFIX,
} from './events.constants.js';

/** Coordinates used to derive a deterministic SyncNotes event identifier. */
export interface DeterministicEventIdInput {
  type: SyncnotesMaterialEventType;
  resourceId: string;
  resourceVersion: number;
  operationId?: string | null;
  dedupeKey?: string | null;
}

/**
 * Derives a deterministic, collision-resistant `eventId` from logical domain
 * transition coordinates so retries produce the same identifier and consumers
 * can reliably detect duplicates.
 */
export function computeDeterministicSyncnotesEventId(
  input: DeterministicEventIdInput,
): string {
  const normalizedResourceId = input.resourceId.trim();
  const normalizedOperationId = normalizeOptionalKey(input.operationId);
  const normalizedDedupeKey = normalizeOptionalKey(input.dedupeKey);

  const canonical = JSON.stringify({
    v: SYNCNOTES_EVENT_SCHEMA_VERSION,
    producer: SYNCNOTES_EVENT_PRODUCER,
    type: input.type,
    resourceId: normalizedResourceId,
    resourceVersion: input.resourceVersion,
    operationId: normalizedOperationId,
    dedupeKey: normalizedDedupeKey,
  });

  const digest = createHash(EVENT_ID_HASH_ALGORITHM)
    .update(canonical, EVENT_ID_HASH_ENCODING)
    .digest(EVENT_ID_DIGEST_ENCODING)
    .slice(0, EVENT_ID_DIGEST_LENGTH);

  return `${EVENT_ID_PREFIX}${digest}`;
}

/**
 * Safely resolves a correlation identifier from HTTP headers or explicit caller
 * input. Rejects control characters, oversized strings, and token/credential
 * patterns by falling back to a safe generated correlation identifier.
 */
export function resolveSyncnotesCorrelationId(
  raw?: string | string[] | null,
  fallback?: string,
): string {
  const candidate = Array.isArray(raw) ? raw[0] : raw;
  const resolvedCandidate = resolveSafeCandidate(candidate);
  if (resolvedCandidate !== undefined) {
    return resolvedCandidate;
  }

  const resolvedFallback = resolveSafeCandidate(fallback);
  if (resolvedFallback !== undefined) {
    return resolvedFallback;
  }

  return `${CORRELATION_ID_PREFIX}${randomUUID()}`;
}

/**
 * Resolves a correlation ID from HTTP request headers (`x-correlation-id`
 * preferred, `x-request-id` fallback) without failing the HTTP request when
 * headers are absent or unsafe.
 */
export function extractCorrelationIdFromHeaders(headers: {
  correlationId?: string | string[];
  requestId?: string | string[];
}): string | undefined {
  const raw = headers.correlationId ?? headers.requestId;
  const candidate = Array.isArray(raw) ? raw[0] : raw;
  return resolveSafeCandidate(candidate);
}

function normalizeOptionalKey(value?: string | null): string {
  if (typeof value === 'string' && value.trim().length > 0) {
    return value.trim();
  }
  return '';
}

function resolveSafeCandidate(value?: string | null): string | undefined {
  if (typeof value !== 'string') {
    return undefined;
  }
  const trimmed = value.trim();
  const isValid =
    isSafeIdentifierString(trimmed) &&
    !containsProhibitedStringContent(trimmed);
  return isValid ? trimmed : undefined;
}
