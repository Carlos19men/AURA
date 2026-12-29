/**
 * Logical SyncNotes domain-event contract (SN-17 / AUR-60).
 *
 * Aligned with `docs/contratos/grupo1/grupo1.asyncapi.json` (AsyncAPI 3.0.0):
 * - Transport-independent and broker-free (`x-transport-state: pending`).
 * - Envelopes carry ONLY safe metadata and resource references; document bytes,
 *   private text, full content, tokens, and credentials are strictly prohibited.
 * - Transport adapters sit behind `SYNCNOTES_DOMAIN_EVENT_TRANSPORT`, separate
 *   from the logical publisher port `SYNCNOTES_DOMAIN_EVENT_PUBLISHER`.
 */

export const SYNCNOTES_DOMAIN_EVENT_PUBLISHER = Symbol(
  'SYNCNOTES_DOMAIN_EVENT_PUBLISHER',
);

export const SYNCNOTES_DOMAIN_EVENT_TRANSPORT = Symbol(
  'SYNCNOTES_DOMAIN_EVENT_TRANSPORT',
);

export const SYNCNOTES_EVENT_PRODUCER = 'g1.syncnotes' as const;
export const SYNCNOTES_EVENT_SCHEMA_VERSION = 1 as const;
export const SYNCNOTES_ASYNCAPI_VERSION = '3.0.0' as const;
export const SYNCNOTES_EVENT_CONTENT_TYPE = 'application/json' as const;

export const SYNCNOTES_MATERIAL_EVENT_TYPES = [
  'syncnotes.material.indexado.v1',
  'syncnotes.material.audiencia-actualizada.v1',
  'syncnotes.material.retirado.v1',
] as const;

export type SyncnotesMaterialEventType =
  (typeof SYNCNOTES_MATERIAL_EVENT_TYPES)[number];

export interface SyncnotesEventChannelMetadata {
  readonly address: SyncnotesMaterialEventType;
  readonly producer: typeof SYNCNOTES_EVENT_PRODUCER;
  readonly schemaVersion: typeof SYNCNOTES_EVENT_SCHEMA_VERSION;
  readonly contractState: 'proposed';
  readonly transportState: 'pending';
  readonly summary: string;
}

export const SYNCNOTES_MATERIAL_EVENT_CHANNELS: Readonly<
  Record<SyncnotesMaterialEventType, SyncnotesEventChannelMetadata>
> = Object.freeze({
  'syncnotes.material.indexado.v1': Object.freeze({
    address: 'syncnotes.material.indexado.v1',
    producer: SYNCNOTES_EVENT_PRODUCER,
    schemaVersion: SYNCNOTES_EVENT_SCHEMA_VERSION,
    contractState: 'proposed',
    transportState: 'pending',
    summary:
      'Material procesado/indexado o nueva versión READY disponible con autorización.',
  }),
  'syncnotes.material.audiencia-actualizada.v1': Object.freeze({
    address: 'syncnotes.material.audiencia-actualizada.v1',
    producer: SYNCNOTES_EVENT_PRODUCER,
    schemaVersion: SYNCNOTES_EVENT_SCHEMA_VERSION,
    contractState: 'proposed',
    transportState: 'pending',
    summary:
      'Cambio confirmado de audiencia del material; no distribuye contenido ni listas de miembros.',
  }),
  'syncnotes.material.retirado.v1': Object.freeze({
    address: 'syncnotes.material.retirado.v1',
    producer: SYNCNOTES_EVENT_PRODUCER,
    schemaVersion: SYNCNOTES_EVENT_SCHEMA_VERSION,
    contractState: 'proposed',
    transportState: 'pending',
    summary:
      'Retirada lógica persistida (REVOKED) con denegación inmediata de nuevos accesos.',
  }),
});

/**
 * Strictly matches AsyncAPI 3.0.0 `data` schema (`additionalProperties: false`).
 * Contains ONLY safe references; never document bytes, private text, or secrets.
 */
export interface SyncnotesMaterialEventData {
  readonly ownerId: string | null;
  readonly operationId: string | null;
}

/**
 * Strictly matches AsyncAPI 3.0.0 envelope schema (`additionalProperties: false`).
 */
export interface SyncnotesDomainEventEnvelope<
  TType extends SyncnotesMaterialEventType = SyncnotesMaterialEventType,
> {
  readonly eventId: string;
  readonly type: TType;
  readonly producer: typeof SYNCNOTES_EVENT_PRODUCER;
  readonly occurredAt: string;
  readonly schemaVersion: typeof SYNCNOTES_EVENT_SCHEMA_VERSION;
  readonly resourceId: string;
  readonly resourceVersion: number;
  readonly correlationId: string;
  readonly data: SyncnotesMaterialEventData;
}

export interface BuildSyncnotesMaterialEventInput<
  TType extends SyncnotesMaterialEventType = SyncnotesMaterialEventType,
> {
  type: TType;
  materialId: string;
  resourceVersion: number;
  ownerId: string | null;
  operationId?: string | null;
  correlationId?: string | string[] | null;
  occurredAt?: Date | string;
  eventId?: string;
  /**
   * Optional logical discriminator used ONLY to derive a deterministic `eventId`
   * when an operation has no persisted `operationId` (e.g., distinct audience
   * transitions at the same resource version). Never emitted in the payload.
   */
  dedupeKey?: string | null;
}

export interface PublishMaterialIndexedEventInput {
  materialId: string;
  resourceVersion: number;
  ownerId: string | null;
  operationId: string | null;
  correlationId?: string | string[] | null;
  occurredAt?: Date | string;
  eventId?: string;
}

export interface PublishMaterialAudienceUpdatedEventInput {
  materialId: string;
  resourceVersion: number;
  ownerId: string | null;
  operationId?: string | null;
  correlationId?: string | string[] | null;
  occurredAt?: Date | string;
  eventId?: string;
  dedupeKey?: string | null;
}

export interface PublishMaterialRetiredEventInput {
  materialId: string;
  resourceVersion: number;
  ownerId: string | null;
  operationId?: string | null;
  correlationId?: string | string[] | null;
  occurredAt?: Date | string;
  eventId?: string;
}

export interface SyncnotesEventTransportDispatchContext {
  readonly channel: SyncnotesMaterialEventType;
  readonly contentType: typeof SYNCNOTES_EVENT_CONTENT_TYPE;
  readonly asyncApiVersion: typeof SYNCNOTES_ASYNCAPI_VERSION;
}

/**
 * Transport adapter port kept strictly separate from the logical event contract.
 * Platform broker bindings will implement this interface later without changing
 * SyncNotes domain services or event schemas.
 */
export interface SyncnotesDomainEventTransport {
  readonly transportName?: string;
  dispatch(
    envelope: SyncnotesDomainEventEnvelope,
    context: SyncnotesEventTransportDispatchContext,
  ): Promise<void> | void;
}

export type SyncnotesEventPublishStatus =
  | 'published'
  | 'unconfigured_transport'
  | 'duplicate_skipped'
  | 'transport_failed';

export interface SyncnotesEventPublishResult {
  readonly status: SyncnotesEventPublishStatus;
  readonly eventId: string;
  readonly type: SyncnotesMaterialEventType;
  readonly duplicate: boolean;
  readonly transportConfigured: boolean;
  readonly envelope: SyncnotesDomainEventEnvelope;
  readonly errorMessage?: string;
}

/**
 * Injectable logical SyncNotes domain-event publisher port.
 * Domain services depend on this contract rather than any concrete broker.
 */
export interface SyncnotesDomainEventPublisher {
  publish(
    envelope: SyncnotesDomainEventEnvelope,
  ): Promise<SyncnotesEventPublishResult>;

  publishMaterialIndexed(
    input: PublishMaterialIndexedEventInput,
  ): Promise<SyncnotesEventPublishResult>;

  publishMaterialAudienceUpdated(
    input: PublishMaterialAudienceUpdatedEventInput,
  ): Promise<SyncnotesEventPublishResult>;

  publishMaterialRetired(
    input: PublishMaterialRetiredEventInput,
  ): Promise<SyncnotesEventPublishResult>;
}

export type SyncnotesDomainEventValidationErrorCode =
  | 'INVALID_EVENT_ENVELOPE'
  | 'UNSUPPORTED_EVENT_TYPE'
  | 'UNEXPECTED_EVENT_FIELD'
  | 'PROHIBITED_EVENT_CONTENT';

export class SyncnotesDomainEventValidationError extends Error {
  readonly code: SyncnotesDomainEventValidationErrorCode;

  constructor(code: SyncnotesDomainEventValidationErrorCode, message: string) {
    super(message);
    this.name = 'SyncnotesDomainEventValidationError';
    this.code = code;
  }
}

export interface SyncnotesEventDeduplicationDecision {
  readonly accepted: boolean;
  readonly duplicate: boolean;
  readonly staleVersion: boolean;
  readonly reason: 'accepted' | 'duplicate_event_id' | 'stale_resource_version';
  readonly eventId: string;
  readonly resourceId: string;
  readonly resourceVersion: number;
  readonly latestSeenVersion: number | null;
}
