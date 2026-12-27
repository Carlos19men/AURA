import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import {
  SYNCNOTES_ASYNCAPI_VERSION,
  SYNCNOTES_DOMAIN_EVENT_TRANSPORT,
  SYNCNOTES_EVENT_CONTENT_TYPE,
  type PublishMaterialAudienceUpdatedEventInput,
  type PublishMaterialIndexedEventInput,
  type PublishMaterialRetiredEventInput,
  type SyncnotesDomainEventEnvelope,
  type SyncnotesDomainEventPublisher,
  type SyncnotesDomainEventTransport,
  type SyncnotesEventPublishResult,
  type SyncnotesEventTransportDispatchContext,
} from '../domain/domain-events.types.js';
import {
  SyncnotesEventDeduplicator,
  buildMaterialAudienceUpdatedEvent,
  buildMaterialIndexedEvent,
  buildMaterialRetiredEvent,
  validateSyncnotesDomainEventEnvelope,
} from '../domain/domain-events.utils.js';
import {
  SYNCNOTES_CLOCK,
  SYSTEM_SYNCNOTES_CLOCK,
  type SyncnotesClock,
} from './syncnotes.config.js';

const MAX_TRANSPORT_ERROR_LENGTH = 200;

/**
 * Default logical SyncNotes domain-event publisher (SN-17 / AUR-60).
 *
 * - Strictly enforces the AsyncAPI 3.0.0 logical envelope contract and
 *   prohibits binary/private/secret content before any dispatch.
 * - Tracks emitted `eventId`s to prevent duplicate dispatch on retries.
 * - Delegates physical delivery to an optional `SyncnotesDomainEventTransport`
 *   adapter kept separate from the logical contract.
 * - When no transport is configured (or when a transport fails), publication
 *   returns a structured non-throwing result so persistence is never blocked.
 */
@Injectable()
export class SyncnotesDomainEventPublisherService
  implements SyncnotesDomainEventPublisher
{
  private readonly logger = new Logger(
    SyncnotesDomainEventPublisherService.name,
  );
  private readonly clock: SyncnotesClock;
  private readonly deduplicator = new SyncnotesEventDeduplicator();

  constructor(
    @Optional()
    @Inject(SYNCNOTES_DOMAIN_EVENT_TRANSPORT)
    private readonly transport?: SyncnotesDomainEventTransport,
    @Optional()
    @Inject(SYNCNOTES_CLOCK)
    clock?: SyncnotesClock,
  ) {
    this.clock = clock ?? SYSTEM_SYNCNOTES_CLOCK;
  }

  isTransportConfigured(): boolean {
    return this.transport !== undefined;
  }

  hasPublishedEventId(eventId: string): boolean {
    return this.deduplicator.has(eventId, this.clock.now());
  }

  pruneDeduplicationCache(now?: Date): number {
    return this.deduplicator.prune(now ?? this.clock.now());
  }

  async publish(
    envelope: SyncnotesDomainEventEnvelope,
  ): Promise<SyncnotesEventPublishResult> {
    const validated = validateSyncnotesDomainEventEnvelope(envelope);
    const now = this.clock.now();
    const transportConfigured = this.transport !== undefined;

    if (this.deduplicator.has(validated.eventId, now)) {
      this.logger.debug(
        `Skipping duplicate SyncNotes domain event ${validated.type} (eventId=${validated.eventId}, resourceId=${validated.resourceId}, resourceVersion=${validated.resourceVersion})`,
      );
      return {
        status: 'duplicate_skipped',
        eventId: validated.eventId,
        type: validated.type,
        duplicate: true,
        transportConfigured,
        envelope: validated,
      };
    }

    if (!this.transport) {
      this.deduplicator.record(validated, now);
      this.logger.debug(
        `No SyncNotes event transport configured; logical event recorded without broker delivery (type=${validated.type}, eventId=${validated.eventId}, resourceId=${validated.resourceId}, resourceVersion=${validated.resourceVersion}, correlationId=${validated.correlationId})`,
      );
      return {
        status: 'unconfigured_transport',
        eventId: validated.eventId,
        type: validated.type,
        duplicate: false,
        transportConfigured: false,
        envelope: validated,
      };
    }

    const context: SyncnotesEventTransportDispatchContext = Object.freeze({
      channel: validated.type,
      contentType: SYNCNOTES_EVENT_CONTENT_TYPE,
      asyncApiVersion: SYNCNOTES_ASYNCAPI_VERSION,
    });

    try {
      await this.transport.dispatch(validated, context);
      this.deduplicator.record(validated, now);
      return {
        status: 'published',
        eventId: validated.eventId,
        type: validated.type,
        duplicate: false,
        transportConfigured: true,
        envelope: validated,
      };
    } catch (error) {
      const safeErrorMessage = sanitizeTransportError(error);
      this.logger.warn(
        `SyncNotes event transport failed for ${validated.type} (eventId=${validated.eventId}, resourceId=${validated.resourceId}, correlationId=${validated.correlationId}): ${safeErrorMessage}`,
      );
      return {
        status: 'transport_failed',
        eventId: validated.eventId,
        type: validated.type,
        duplicate: false,
        transportConfigured: true,
        envelope: validated,
        errorMessage: safeErrorMessage,
      };
    }
  }

  async publishMaterialIndexed(
    input: PublishMaterialIndexedEventInput,
  ): Promise<SyncnotesEventPublishResult> {
    const envelope = buildMaterialIndexedEvent(input, this.clock.now());
    return this.publish(envelope);
  }

  async publishMaterialAudienceUpdated(
    input: PublishMaterialAudienceUpdatedEventInput,
  ): Promise<SyncnotesEventPublishResult> {
    const envelope = buildMaterialAudienceUpdatedEvent(input, this.clock.now());
    return this.publish(envelope);
  }

  async publishMaterialRetired(
    input: PublishMaterialRetiredEventInput,
  ): Promise<SyncnotesEventPublishResult> {
    const envelope = buildMaterialRetiredEvent(input, this.clock.now());
    return this.publish(envelope);
  }
}

/**
 * Safeguards already-persisted SyncNotes domain operations so an injected custom
 * publisher implementation throwing unexpectedly can never roll back or break
 * committed persistence.
 */
export async function safePublishSyncnotesEvent(
  publishFn: () => Promise<SyncnotesEventPublishResult>,
  logger: Logger,
  contextLabel: string,
): Promise<SyncnotesEventPublishResult | null> {
  try {
    return await publishFn();
  } catch (error) {
    logger.warn(
      `Non-blocking SyncNotes domain event publication failed during ${contextLabel}: ${sanitizeTransportError(error)}`,
    );
    return null;
  }
}

function sanitizeTransportError(error: unknown): string {
  if (error instanceof Error && error.message.trim().length > 0) {
    return error.message
      .trim()
      .replaceAll(/[\r\n\t]+/g, ' ')
      .slice(0, MAX_TRANSPORT_ERROR_LENGTH);
  }
  return 'Domain event transport dispatch failed';
}
