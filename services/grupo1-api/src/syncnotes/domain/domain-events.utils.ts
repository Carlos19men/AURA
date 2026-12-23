import { createHash, randomUUID } from 'node:crypto';
import {
  SYNCNOTES_EVENT_PRODUCER,
  SYNCNOTES_EVENT_SCHEMA_VERSION,
  SYNCNOTES_MATERIAL_EVENT_TYPES,
  SyncnotesDomainEventValidationError,
  type BuildSyncnotesMaterialEventInput,
  type PublishMaterialAudienceUpdatedEventInput,
  type PublishMaterialIndexedEventInput,
  type PublishMaterialRetiredEventInput,
  type SyncnotesDomainEventEnvelope,
  type SyncnotesEventDeduplicationDecision,
  type SyncnotesMaterialEventData,
  type SyncnotesMaterialEventType,
} from './domain-events.types.js';
import { MILLISECONDS_PER_HOUR } from '../infrastructure/syncnotes.config.js';

const MAX_EVENT_IDENTIFIER_LENGTH = 128;
const DEFAULT_DEDUPE_WINDOW_MS = 24 * MILLISECONDS_PER_HOUR;
const DEFAULT_MAX_DEDUPE_ENTRIES = 10_000;

const ALLOWED_ENVELOPE_KEYS: ReadonlySet<string> = new Set([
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

const ALLOWED_DATA_KEYS: ReadonlySet<string> = new Set([
  'ownerId',
  'operationId',
]);

const ALLOWED_EVENT_TYPES: ReadonlySet<string> = new Set(
  SYNCNOTES_MATERIAL_EVENT_TYPES,
);

const ISO_DATE_TIME_REGEX =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?(?:Z|[+-]\d{2}:\d{2})$/;

const PROHIBITED_CONTENT_PATTERNS: ReadonlyArray<{
  readonly reason: string;
  readonly pattern: RegExp;
}> = [
  {
    reason: 'authorization header or bearer token',
    pattern: /(?:^|\s)(?:bearer|basic)\s+[a-z0-9._~+/-]{8,}/i,
  },
  {
    reason: 'JWT token',
    pattern: /\beyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/,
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
  const normalizedOperationId =
    typeof input.operationId === 'string' && input.operationId.trim().length > 0
      ? input.operationId.trim()
      : '';
  const normalizedDedupeKey =
    typeof input.dedupeKey === 'string' && input.dedupeKey.trim().length > 0
      ? input.dedupeKey.trim()
      : '';

  const canonical = JSON.stringify({
    v: SYNCNOTES_EVENT_SCHEMA_VERSION,
    producer: SYNCNOTES_EVENT_PRODUCER,
    type: input.type,
    resourceId: normalizedResourceId,
    resourceVersion: input.resourceVersion,
    operationId: normalizedOperationId,
    dedupeKey: normalizedDedupeKey,
  });

  const digest = createHash('sha256')
    .update(canonical, 'utf8')
    .digest('hex')
    .slice(0, 32);

  return `evt-sn-${digest}`;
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
  if (typeof candidate === 'string') {
    const trimmed = candidate.trim();
    if (
      isSafeIdentifierString(trimmed) &&
      !containsProhibitedStringContent(trimmed)
    ) {
      return trimmed;
    }
  }

  if (typeof fallback === 'string') {
    const trimmedFallback = fallback.trim();
    if (
      isSafeIdentifierString(trimmedFallback) &&
      !containsProhibitedStringContent(trimmedFallback)
    ) {
      return trimmedFallback;
    }
  }

  return `corr-${randomUUID()}`;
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
  if (typeof candidate !== 'string') {
    return undefined;
  }
  const trimmed = candidate.trim();
  if (
    isSafeIdentifierString(trimmed) &&
    !containsProhibitedStringContent(trimmed)
  ) {
    return trimmed;
  }
  return undefined;
}

/**
 * Checks whether an arbitrary value contains binary bytes, sensitive tokens,
 * credentials, or unsafe multiline/control content prohibited in domain events.
 */
export function containsProhibitedEventContent(value: unknown): boolean {
  if (value === null || value === undefined) {
    return false;
  }

  if (Buffer.isBuffer(value) || value instanceof Uint8Array) {
    return true;
  }

  if (typeof value === 'string') {
    return (
      hasControlCharacters(value) || containsProhibitedStringContent(value)
    );
  }

  if (Array.isArray(value)) {
    return value.some((item) => containsProhibitedEventContent(item));
  }

  if (typeof value === 'object') {
    for (const [key, entry] of Object.entries(
      value as Record<string, unknown>,
    )) {
      if (containsProhibitedStringContent(key)) {
        return true;
      }
      if (containsProhibitedEventContent(entry)) {
        return true;
      }
    }
  }

  return false;
}

/**
 * Strictly validates an envelope against the AsyncAPI 3.0.0 SyncNotes logical
 * contract (`additionalProperties: false` on root and `data`) and enforces
 * privacy/safety rules (no document bytes, private text, tokens, or secrets).
 */
export function validateSyncnotesDomainEventEnvelope(
  candidate: unknown,
): SyncnotesDomainEventEnvelope {
  if (!isPlainObject(candidate)) {
    throw new SyncnotesDomainEventValidationError(
      'INVALID_EVENT_ENVELOPE',
      'Domain event envelope must be a plain object',
    );
  }

  for (const key of Object.keys(candidate)) {
    if (!ALLOWED_ENVELOPE_KEYS.has(key)) {
      throw new SyncnotesDomainEventValidationError(
        'UNEXPECTED_EVENT_FIELD',
        `Unexpected field "${key}" in SyncNotes domain event envelope; only AsyncAPI contract fields are allowed`,
      );
    }
  }

  const rawType = candidate.type;
  if (typeof rawType !== 'string' || !ALLOWED_EVENT_TYPES.has(rawType)) {
    throw new SyncnotesDomainEventValidationError(
      'UNSUPPORTED_EVENT_TYPE',
      'Event type must be a supported syncnotes.material.*.v1 event name',
    );
  }
  const type = rawType as SyncnotesMaterialEventType;

  if (candidate.producer !== SYNCNOTES_EVENT_PRODUCER) {
    throw new SyncnotesDomainEventValidationError(
      'INVALID_EVENT_ENVELOPE',
      `Event producer must be "${SYNCNOTES_EVENT_PRODUCER}"`,
    );
  }

  if (candidate.schemaVersion !== SYNCNOTES_EVENT_SCHEMA_VERSION) {
    throw new SyncnotesDomainEventValidationError(
      'INVALID_EVENT_ENVELOPE',
      `Event schemaVersion must be ${SYNCNOTES_EVENT_SCHEMA_VERSION}`,
    );
  }

  const eventId = validateRequiredIdentifierField(candidate.eventId, 'eventId');
  const resourceId = validateRequiredIdentifierField(
    candidate.resourceId,
    'resourceId',
  );
  const correlationId = validateRequiredIdentifierField(
    candidate.correlationId,
    'correlationId',
  );

  const resourceVersion = candidate.resourceVersion;
  if (
    typeof resourceVersion !== 'number' ||
    !Number.isSafeInteger(resourceVersion) ||
    resourceVersion < 1
  ) {
    throw new SyncnotesDomainEventValidationError(
      'INVALID_EVENT_ENVELOPE',
      'Event resourceVersion must be a positive safe integer (>= 1)',
    );
  }

  const occurredAt = candidate.occurredAt;
  if (
    typeof occurredAt !== 'string' ||
    !ISO_DATE_TIME_REGEX.test(occurredAt) ||
    !Number.isFinite(Date.parse(occurredAt))
  ) {
    throw new SyncnotesDomainEventValidationError(
      'INVALID_EVENT_ENVELOPE',
      'Event occurredAt must be a valid ISO-8601 date-time string',
    );
  }

  const rawData = candidate.data;
  if (!isPlainObject(rawData)) {
    throw new SyncnotesDomainEventValidationError(
      'INVALID_EVENT_ENVELOPE',
      'Event data must be a plain object with ownerId and operationId',
    );
  }

  for (const key of Object.keys(rawData)) {
    if (!ALLOWED_DATA_KEYS.has(key)) {
      throw new SyncnotesDomainEventValidationError(
        'UNEXPECTED_EVENT_FIELD',
        `Unexpected field "data.${key}" in SyncNotes domain event payload; private content and extra metadata are prohibited`,
      );
    }
  }

  if (!('ownerId' in rawData) || !('operationId' in rawData)) {
    throw new SyncnotesDomainEventValidationError(
      'INVALID_EVENT_ENVELOPE',
      'Event data must explicitly include both ownerId and operationId (string or null)',
    );
  }

  const data: SyncnotesMaterialEventData = Object.freeze({
    ownerId: validateNullableIdentifierField(rawData.ownerId, 'data.ownerId'),
    operationId: validateNullableIdentifierField(
      rawData.operationId,
      'data.operationId',
    ),
  });

  return Object.freeze({
    eventId,
    type,
    producer: SYNCNOTES_EVENT_PRODUCER,
    occurredAt,
    schemaVersion: SYNCNOTES_EVENT_SCHEMA_VERSION,
    resourceId,
    resourceVersion,
    correlationId,
    data,
  });
}

export function buildSyncnotesMaterialEventEnvelope<
  TType extends SyncnotesMaterialEventType,
>(
  input: BuildSyncnotesMaterialEventInput<TType>,
  now = new Date(),
): SyncnotesDomainEventEnvelope<TType> {
  const resourceId = validateRequiredIdentifierField(
    input.materialId,
    'resourceId',
  );
  if (
    typeof input.resourceVersion !== 'number' ||
    !Number.isSafeInteger(input.resourceVersion) ||
    input.resourceVersion < 1
  ) {
    throw new SyncnotesDomainEventValidationError(
      'INVALID_EVENT_ENVELOPE',
      'Event resourceVersion must be a positive safe integer (>= 1)',
    );
  }

  const ownerId = validateNullableIdentifierField(
    input.ownerId ?? null,
    'data.ownerId',
  );
  const operationId = validateNullableIdentifierField(
    input.operationId ?? null,
    'data.operationId',
  );

  const occurredAt =
    input.occurredAt instanceof Date
      ? input.occurredAt.toISOString()
      : typeof input.occurredAt === 'string'
        ? input.occurredAt.trim()
        : now.toISOString();

  const eventId =
    input.eventId !== undefined
      ? validateRequiredIdentifierField(input.eventId, 'eventId')
      : computeDeterministicSyncnotesEventId({
          type: input.type,
          resourceId,
          resourceVersion: input.resourceVersion,
          operationId,
          dedupeKey: input.dedupeKey ?? null,
        });

  const correlationId = resolveSyncnotesCorrelationId(
    input.correlationId,
    operationId ? `corr-${operationId}` : undefined,
  );

  return validateSyncnotesDomainEventEnvelope({
    eventId,
    type: input.type,
    producer: SYNCNOTES_EVENT_PRODUCER,
    occurredAt,
    schemaVersion: SYNCNOTES_EVENT_SCHEMA_VERSION,
    resourceId,
    resourceVersion: input.resourceVersion,
    correlationId,
    data: {
      ownerId,
      operationId,
    },
  }) as SyncnotesDomainEventEnvelope<TType>;
}

export function buildMaterialIndexedEvent(
  input: PublishMaterialIndexedEventInput,
  now = new Date(),
): SyncnotesDomainEventEnvelope<'syncnotes.material.indexado.v1'> {
  return buildSyncnotesMaterialEventEnvelope(
    {
      type: 'syncnotes.material.indexado.v1',
      materialId: input.materialId,
      resourceVersion: input.resourceVersion,
      ownerId: input.ownerId,
      operationId: input.operationId,
      correlationId: input.correlationId,
      occurredAt: input.occurredAt,
      eventId: input.eventId,
    },
    now,
  );
}

export function buildMaterialAudienceUpdatedEvent(
  input: PublishMaterialAudienceUpdatedEventInput,
  now = new Date(),
): SyncnotesDomainEventEnvelope<'syncnotes.material.audiencia-actualizada.v1'> {
  return buildSyncnotesMaterialEventEnvelope(
    {
      type: 'syncnotes.material.audiencia-actualizada.v1',
      materialId: input.materialId,
      resourceVersion: input.resourceVersion,
      ownerId: input.ownerId,
      operationId: input.operationId ?? null,
      correlationId: input.correlationId,
      occurredAt: input.occurredAt,
      eventId: input.eventId,
      dedupeKey: input.dedupeKey ?? null,
    },
    now,
  );
}

export function buildMaterialRetiredEvent(
  input: PublishMaterialRetiredEventInput,
  now = new Date(),
): SyncnotesDomainEventEnvelope<'syncnotes.material.retirado.v1'> {
  return buildSyncnotesMaterialEventEnvelope(
    {
      type: 'syncnotes.material.retirado.v1',
      materialId: input.materialId,
      resourceVersion: input.resourceVersion,
      ownerId: input.ownerId,
      operationId: input.operationId ?? null,
      correlationId: input.correlationId,
      occurredAt: input.occurredAt,
      eventId: input.eventId,
    },
    now,
  );
}

export interface SyncnotesEventDeduplicatorOptions {
  readonly windowMs?: number;
  readonly maxEntries?: number;
  readonly rejectStaleVersions?: boolean;
}

/**
 * Reusable deduplicator for SyncNotes domain events.
 *
 * - Detects duplicate `eventId` entries within a bounded window.
 * - Optionally detects stale `resourceVersion` deliveries per `(type, resourceId)`
 *   for consumers following AsyncAPI idempotency/versioning guidance.
 */
export class SyncnotesEventDeduplicator {
  private readonly seenEventIds = new Map<string, number>();
  private readonly latestVersionByScope = new Map<string, number>();
  private readonly windowMs: number;
  private readonly maxEntries: number;
  private readonly rejectStaleVersions: boolean;

  constructor(options?: SyncnotesEventDeduplicatorOptions) {
    this.windowMs =
      options?.windowMs !== undefined && options.windowMs > 0
        ? options.windowMs
        : DEFAULT_DEDUPE_WINDOW_MS;
    this.maxEntries =
      options?.maxEntries !== undefined && options.maxEntries > 0
        ? options.maxEntries
        : DEFAULT_MAX_DEDUPE_ENTRIES;
    this.rejectStaleVersions = Boolean(options?.rejectStaleVersions);
  }

  has(eventId: string, now = new Date()): boolean {
    this.prune(now);
    const expiresAt = this.seenEventIds.get(eventId);
    return expiresAt !== undefined && now.getTime() < expiresAt;
  }

  evaluate(
    envelope: SyncnotesDomainEventEnvelope,
    now = new Date(),
  ): SyncnotesEventDeduplicationDecision {
    const validated = validateSyncnotesDomainEventEnvelope(envelope);
    this.prune(now);

    const scopeKey = buildVersionScopeKey(validated.type, validated.resourceId);
    const latestSeenVersion = this.latestVersionByScope.get(scopeKey) ?? null;

    if (this.has(validated.eventId, now)) {
      return {
        accepted: false,
        duplicate: true,
        staleVersion: false,
        reason: 'duplicate_event_id',
        eventId: validated.eventId,
        resourceId: validated.resourceId,
        resourceVersion: validated.resourceVersion,
        latestSeenVersion,
      };
    }

    if (
      this.rejectStaleVersions &&
      latestSeenVersion !== null &&
      validated.resourceVersion < latestSeenVersion
    ) {
      return {
        accepted: false,
        duplicate: false,
        staleVersion: true,
        reason: 'stale_resource_version',
        eventId: validated.eventId,
        resourceId: validated.resourceId,
        resourceVersion: validated.resourceVersion,
        latestSeenVersion,
      };
    }

    return {
      accepted: true,
      duplicate: false,
      staleVersion: false,
      reason: 'accepted',
      eventId: validated.eventId,
      resourceId: validated.resourceId,
      resourceVersion: validated.resourceVersion,
      latestSeenVersion,
    };
  }

  record(envelope: SyncnotesDomainEventEnvelope, now = new Date()): void {
    const validated = validateSyncnotesDomainEventEnvelope(envelope);
    this.prune(now);

    if (
      !this.seenEventIds.has(validated.eventId) &&
      this.seenEventIds.size >= this.maxEntries
    ) {
      const oldestKey = this.seenEventIds.keys().next().value;
      if (oldestKey !== undefined) {
        this.seenEventIds.delete(oldestKey);
      }
    }

    this.seenEventIds.set(validated.eventId, now.getTime() + this.windowMs);

    const scopeKey = buildVersionScopeKey(validated.type, validated.resourceId);
    const currentLatest = this.latestVersionByScope.get(scopeKey) ?? 0;
    if (validated.resourceVersion > currentLatest) {
      this.latestVersionByScope.set(scopeKey, validated.resourceVersion);
    }
  }

  evaluateAndRecord(
    envelope: SyncnotesDomainEventEnvelope,
    now = new Date(),
  ): SyncnotesEventDeduplicationDecision {
    const decision = this.evaluate(envelope, now);
    if (decision.accepted) {
      this.record(envelope, now);
    }
    return decision;
  }

  prune(now = new Date()): number {
    const nowMs = now.getTime();
    let removed = 0;
    for (const [eventId, expiresAt] of this.seenEventIds.entries()) {
      if (nowMs >= expiresAt) {
        this.seenEventIds.delete(eventId);
        removed += 1;
      }
    }
    return removed;
  }

  size(): number {
    return this.seenEventIds.size;
  }
}

function buildVersionScopeKey(
  type: SyncnotesMaterialEventType,
  resourceId: string,
): string {
  return `${type}::${resourceId}`;
}

function validateRequiredIdentifierField(
  raw: unknown,
  fieldName: string,
): string {
  if (Buffer.isBuffer(raw) || raw instanceof Uint8Array) {
    throw new SyncnotesDomainEventValidationError(
      'PROHIBITED_EVENT_CONTENT',
      `Binary content is prohibited in event field "${fieldName}"`,
    );
  }

  if (typeof raw !== 'string') {
    throw new SyncnotesDomainEventValidationError(
      'INVALID_EVENT_ENVELOPE',
      `Event field "${fieldName}" must be a non-empty string`,
    );
  }

  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    throw new SyncnotesDomainEventValidationError(
      'INVALID_EVENT_ENVELOPE',
      `Event field "${fieldName}" must be a non-empty string`,
    );
  }

  if (hasControlCharacters(trimmed)) {
    throw new SyncnotesDomainEventValidationError(
      'PROHIBITED_EVENT_CONTENT',
      `Event field "${fieldName}" contains prohibited control or multiline characters`,
    );
  }

  if (trimmed.length > MAX_EVENT_IDENTIFIER_LENGTH) {
    throw new SyncnotesDomainEventValidationError(
      'PROHIBITED_EVENT_CONTENT',
      `Event field "${fieldName}" exceeds maximum safe identifier length (${MAX_EVENT_IDENTIFIER_LENGTH})`,
    );
  }

  const matchedRule = findProhibitedPattern(trimmed);
  if (matchedRule) {
    throw new SyncnotesDomainEventValidationError(
      'PROHIBITED_EVENT_CONTENT',
      `Event field "${fieldName}" contains prohibited sensitive content (${matchedRule})`,
    );
  }

  if (/\s/.test(trimmed)) {
    throw new SyncnotesDomainEventValidationError(
      'PROHIBITED_EVENT_CONTENT',
      `Event field "${fieldName}" must be an identifier reference without whitespace or free text`,
    );
  }

  return trimmed;
}

function validateNullableIdentifierField(
  raw: unknown,
  fieldName: string,
): string | null {
  if (raw === null) {
    return null;
  }
  return validateRequiredIdentifierField(raw, fieldName);
}

function isSafeIdentifierString(value: string): boolean {
  return (
    value.length > 0 &&
    value.length <= MAX_EVENT_IDENTIFIER_LENGTH &&
    !hasControlCharacters(value) &&
    !/\s/.test(value)
  );
}

function containsProhibitedStringContent(value: string): boolean {
  return findProhibitedPattern(value) !== null;
}

function findProhibitedPattern(value: string): string | null {
  for (const rule of PROHIBITED_CONTENT_PATTERNS) {
    if (rule.pattern.test(value)) {
      return rule.reason;
    }
  }
  return null;
}

function hasControlCharacters(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code < 0x20 || code === 0x7f) {
      return true;
    }
  }
  return false;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return (
    typeof value === 'object' &&
    value !== null &&
    !Array.isArray(value) &&
    !Buffer.isBuffer(value) &&
    !(value instanceof Uint8Array)
  );
}
