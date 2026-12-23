import {
  SYNCNOTES_EVENT_PRODUCER,
  SYNCNOTES_EVENT_SCHEMA_VERSION,
  SyncnotesDomainEventValidationError,
  type BuildSyncnotesMaterialEventInput,
  type PublishMaterialAudienceUpdatedEventInput,
  type PublishMaterialIndexedEventInput,
  type PublishMaterialRetiredEventInput,
  type SyncnotesDomainEventEnvelope,
  type SyncnotesMaterialEventData,
  type SyncnotesMaterialEventType,
} from '../domain-events.types.js';
import {
  isPlainObject,
  validateNullableIdentifierField,
  validateRequiredIdentifierField,
} from './event-content.guard.js';
import {
  computeDeterministicSyncnotesEventId,
  resolveSyncnotesCorrelationId,
} from './event-id.utils.js';
import {
  ALLOWED_DATA_KEYS,
  ALLOWED_ENVELOPE_KEYS,
  ALLOWED_EVENT_TYPES,
  CORRELATION_ID_PREFIX,
  DOMAIN_EVENT_ERROR_MESSAGES,
  DomainEventErrorCode,
  EventFieldName,
  ISO_DATE_TIME_REGEX,
  MIN_RESOURCE_VERSION,
  SyncnotesEventType,
} from './events.constants.js';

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
      DomainEventErrorCode.INVALID_EVENT_ENVELOPE,
      DOMAIN_EVENT_ERROR_MESSAGES.ENVELOPE_NOT_PLAIN_OBJECT,
    );
  }

  assertAllowedEnvelopeKeys(candidate);

  const type = validateEventType(candidate.type);
  assertProducerAndSchemaVersion(candidate);

  const eventId = validateRequiredIdentifierField(
    candidate.eventId,
    EventFieldName.EVENT_ID,
  );
  const resourceId = validateRequiredIdentifierField(
    candidate.resourceId,
    EventFieldName.RESOURCE_ID,
  );
  const correlationId = validateRequiredIdentifierField(
    candidate.correlationId,
    EventFieldName.CORRELATION_ID,
  );

  const resourceVersion = validateResourceVersion(candidate.resourceVersion);
  const occurredAt = validateOccurredAt(candidate.occurredAt);
  const data = validateEventData(candidate.data);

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

/**
 * Builds and validates a SyncNotes material domain event envelope.
 */
export function buildSyncnotesMaterialEventEnvelope<
  TType extends SyncnotesMaterialEventType,
>(
  input: BuildSyncnotesMaterialEventInput<TType>,
  now: Date = new Date(),
): SyncnotesDomainEventEnvelope<TType> {
  const resourceId = validateRequiredIdentifierField(
    input.materialId,
    EventFieldName.RESOURCE_ID,
  );
  validateResourceVersion(input.resourceVersion);

  const ownerId = validateNullableIdentifierField(
    input.ownerId ?? null,
    EventFieldName.DATA_OWNER_ID,
  );
  const operationId = validateNullableIdentifierField(
    input.operationId ?? null,
    EventFieldName.DATA_OPERATION_ID,
  );

  const occurredAt = resolveOccurredAtIso(input.occurredAt, now);

  const eventId =
    input.eventId !== undefined
      ? validateRequiredIdentifierField(input.eventId, EventFieldName.EVENT_ID)
      : computeDeterministicSyncnotesEventId({
          type: input.type,
          resourceId,
          resourceVersion: input.resourceVersion,
          operationId,
          dedupeKey: input.dedupeKey ?? null,
        });

  const correlationId = resolveSyncnotesCorrelationId(
    input.correlationId,
    operationId ? `${CORRELATION_ID_PREFIX}${operationId}` : undefined,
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

/**
 * Builds a validated `syncnotes.material.indexado.v1` event envelope.
 */
export function buildMaterialIndexedEvent(
  input: PublishMaterialIndexedEventInput,
  now: Date = new Date(),
): SyncnotesDomainEventEnvelope<'syncnotes.material.indexado.v1'> {
  return buildSyncnotesMaterialEventEnvelope(
    {
      type: SyncnotesEventType.MATERIAL_INDEXED,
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

/**
 * Builds a validated `syncnotes.material.audiencia-actualizada.v1` event envelope.
 */
export function buildMaterialAudienceUpdatedEvent(
  input: PublishMaterialAudienceUpdatedEventInput,
  now: Date = new Date(),
): SyncnotesDomainEventEnvelope<'syncnotes.material.audiencia-actualizada.v1'> {
  return buildSyncnotesMaterialEventEnvelope(
    {
      type: SyncnotesEventType.MATERIAL_AUDIENCE_UPDATED,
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

/**
 * Builds a validated `syncnotes.material.retirado.v1` event envelope.
 */
export function buildMaterialRetiredEvent(
  input: PublishMaterialRetiredEventInput,
  now: Date = new Date(),
): SyncnotesDomainEventEnvelope<'syncnotes.material.retirado.v1'> {
  return buildSyncnotesMaterialEventEnvelope(
    {
      type: SyncnotesEventType.MATERIAL_RETIRED,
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

function assertAllowedEnvelopeKeys(candidate: Record<string, unknown>): void {
  for (const key of Object.keys(candidate)) {
    if (!ALLOWED_ENVELOPE_KEYS.has(key)) {
      throw new SyncnotesDomainEventValidationError(
        DomainEventErrorCode.UNEXPECTED_EVENT_FIELD,
        DOMAIN_EVENT_ERROR_MESSAGES.unexpectedEnvelopeField(key),
      );
    }
  }
}

function validateEventType(rawType: unknown): SyncnotesMaterialEventType {
  if (typeof rawType !== 'string' || !ALLOWED_EVENT_TYPES.has(rawType)) {
    throw new SyncnotesDomainEventValidationError(
      DomainEventErrorCode.UNSUPPORTED_EVENT_TYPE,
      DOMAIN_EVENT_ERROR_MESSAGES.UNSUPPORTED_EVENT_TYPE,
    );
  }
  return rawType as SyncnotesMaterialEventType;
}

function assertProducerAndSchemaVersion(
  candidate: Record<string, unknown>,
): void {
  if (candidate.producer !== SYNCNOTES_EVENT_PRODUCER) {
    throw new SyncnotesDomainEventValidationError(
      DomainEventErrorCode.INVALID_EVENT_ENVELOPE,
      DOMAIN_EVENT_ERROR_MESSAGES.INVALID_PRODUCER,
    );
  }

  if (candidate.schemaVersion !== SYNCNOTES_EVENT_SCHEMA_VERSION) {
    throw new SyncnotesDomainEventValidationError(
      DomainEventErrorCode.INVALID_EVENT_ENVELOPE,
      DOMAIN_EVENT_ERROR_MESSAGES.INVALID_SCHEMA_VERSION,
    );
  }
}

function validateResourceVersion(resourceVersion: unknown): number {
  if (
    typeof resourceVersion !== 'number' ||
    !Number.isSafeInteger(resourceVersion) ||
    resourceVersion < MIN_RESOURCE_VERSION
  ) {
    throw new SyncnotesDomainEventValidationError(
      DomainEventErrorCode.INVALID_EVENT_ENVELOPE,
      DOMAIN_EVENT_ERROR_MESSAGES.INVALID_RESOURCE_VERSION,
    );
  }
  return resourceVersion;
}

function validateOccurredAt(occurredAt: unknown): string {
  if (
    typeof occurredAt !== 'string' ||
    !ISO_DATE_TIME_REGEX.test(occurredAt) ||
    !Number.isFinite(Date.parse(occurredAt))
  ) {
    throw new SyncnotesDomainEventValidationError(
      DomainEventErrorCode.INVALID_EVENT_ENVELOPE,
      DOMAIN_EVENT_ERROR_MESSAGES.INVALID_OCCURRED_AT,
    );
  }
  return occurredAt;
}

function validateEventData(rawData: unknown): SyncnotesMaterialEventData {
  if (!isPlainObject(rawData)) {
    throw new SyncnotesDomainEventValidationError(
      DomainEventErrorCode.INVALID_EVENT_ENVELOPE,
      DOMAIN_EVENT_ERROR_MESSAGES.DATA_NOT_PLAIN_OBJECT,
    );
  }

  for (const key of Object.keys(rawData)) {
    if (!ALLOWED_DATA_KEYS.has(key)) {
      throw new SyncnotesDomainEventValidationError(
        DomainEventErrorCode.UNEXPECTED_EVENT_FIELD,
        DOMAIN_EVENT_ERROR_MESSAGES.unexpectedDataField(key),
      );
    }
  }

  if (
    !(EventFieldName.OWNER_ID in rawData) ||
    !(EventFieldName.OPERATION_ID in rawData)
  ) {
    throw new SyncnotesDomainEventValidationError(
      DomainEventErrorCode.INVALID_EVENT_ENVELOPE,
      DOMAIN_EVENT_ERROR_MESSAGES.MISSING_DATA_FIELDS,
    );
  }

  return Object.freeze({
    ownerId: validateNullableIdentifierField(
      rawData.ownerId,
      EventFieldName.DATA_OWNER_ID,
    ),
    operationId: validateNullableIdentifierField(
      rawData.operationId,
      EventFieldName.DATA_OPERATION_ID,
    ),
  });
}

function resolveOccurredAtIso(
  occurredAt: Date | string | undefined,
  now: Date,
): string {
  if (occurredAt instanceof Date) {
    return occurredAt.toISOString();
  }
  if (typeof occurredAt === 'string') {
    return occurredAt.trim();
  }
  return now.toISOString();
}
