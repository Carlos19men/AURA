import type {
  SyncnotesDomainEventEnvelope,
  SyncnotesEventDeduplicationDecision,
  SyncnotesMaterialEventType,
} from '../domain-events.types.js';
import { validateSyncnotesDomainEventEnvelope } from './event-envelope.utils.js';
import {
  DEFAULT_DEDUPE_WINDOW_MS,
  DEFAULT_MAX_DEDUPE_ENTRIES,
  DeduplicationReason,
  VERSION_SCOPE_SEPARATOR,
} from './events.constants.js';

/** Configuration options for `SyncnotesEventDeduplicator`. */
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

  has(eventId: string, now: Date = new Date()): boolean {
    this.prune(now);
    const expiresAt = this.seenEventIds.get(eventId);
    return expiresAt !== undefined && now.getTime() < expiresAt;
  }

  evaluate(
    envelope: SyncnotesDomainEventEnvelope,
    now: Date = new Date(),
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
        reason: DeduplicationReason.DUPLICATE_EVENT_ID,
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
        reason: DeduplicationReason.STALE_RESOURCE_VERSION,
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
      reason: DeduplicationReason.ACCEPTED,
      eventId: validated.eventId,
      resourceId: validated.resourceId,
      resourceVersion: validated.resourceVersion,
      latestSeenVersion,
    };
  }

  record(envelope: SyncnotesDomainEventEnvelope, now: Date = new Date()): void {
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
    now: Date = new Date(),
  ): SyncnotesEventDeduplicationDecision {
    const decision = this.evaluate(envelope, now);
    if (decision.accepted) {
      this.record(envelope, now);
    }
    return decision;
  }

  prune(now: Date = new Date()): number {
    const nowMs = now.getTime();
    let removed: number = 0;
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
  return `${type}${VERSION_SCOPE_SEPARATOR}${resourceId}`;
}
