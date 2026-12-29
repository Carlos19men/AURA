export { containsProhibitedEventContent } from './events/event-content.guard.js';
export {
  SyncnotesEventDeduplicator,
  type SyncnotesEventDeduplicatorOptions,
} from './events/event-deduplicator.js';
export {
  buildMaterialAudienceUpdatedEvent,
  buildMaterialIndexedEvent,
  buildMaterialRetiredEvent,
  buildSyncnotesMaterialEventEnvelope,
  validateSyncnotesDomainEventEnvelope,
} from './events/event-envelope.utils.js';
export {
  computeDeterministicSyncnotesEventId,
  extractCorrelationIdFromHeaders,
  resolveSyncnotesCorrelationId,
  type DeterministicEventIdInput,
} from './events/event-id.utils.js';
