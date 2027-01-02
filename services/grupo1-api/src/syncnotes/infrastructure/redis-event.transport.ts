import type { OnModuleDestroy } from '@nestjs/common';
import { Redis } from 'ioredis';
import type {
  SyncnotesDomainEventEnvelope,
  SyncnotesDomainEventTransport,
  SyncnotesEventTransportDispatchContext,
} from '../domain/domain-events.types.js';

export const REDIS_EVENT_STREAM_PREFIX = 'aura:';
export const REDIS_EVENT_MAX_STREAM_LENGTH = '10000';
export const REDIS_EVENT_FIELD_NAME = 'event';
export const REDIS_EVENT_CONTENT_TYPE_FIELD_NAME = 'contentType';
export const REDIS_EVENT_TRANSPORT_NAME = 'redis-streams';
export const REDIS_EVENT_MAX_RETRIES_PER_REQUEST = 1;
export const REDIS_EVENT_URL_ENV = 'REDIS_URL';

/**
 * Redis Streams transport adapter for {@link SyncnotesDomainEventTransport}.
 * Configured to fail fast so event delivery never blocks persistence.
 */
export class RedisSyncnotesEventTransport
  implements SyncnotesDomainEventTransport, OnModuleDestroy
{
  readonly transportName = REDIS_EVENT_TRANSPORT_NAME;
  private readonly client: Redis;

  constructor(redisUrl: string) {
    this.client = new Redis(redisUrl, {
      maxRetriesPerRequest: REDIS_EVENT_MAX_RETRIES_PER_REQUEST,
      enableOfflineQueue: false,
    });
    // Delivery failures are reported by the publisher; only avoid unhandled noise.
    this.client.on('error', () => undefined);
  }

  async dispatch(
    envelope: SyncnotesDomainEventEnvelope,
    context: SyncnotesEventTransportDispatchContext,
  ): Promise<void> {
    const streamKey = `${REDIS_EVENT_STREAM_PREFIX}${context.channel}`;
    await this.client.xadd(
      streamKey,
      'MAXLEN',
      '~',
      REDIS_EVENT_MAX_STREAM_LENGTH,
      '*',
      REDIS_EVENT_FIELD_NAME,
      JSON.stringify(envelope),
      REDIS_EVENT_CONTENT_TYPE_FIELD_NAME,
      context.contentType,
    );
  }

  async onModuleDestroy(): Promise<void> {
    await this.client.quit().catch(() => undefined);
  }
}

/**
 * Factory creating {@link RedisSyncnotesEventTransport} when REDIS_URL is set.
 */
export function createSyncnotesDomainEventTransport():
  | SyncnotesDomainEventTransport
  | undefined {
  const redisUrl = process.env[REDIS_EVENT_URL_ENV]?.trim();
  if (!redisUrl) {
    return undefined;
  }
  return new RedisSyncnotesEventTransport(redisUrl);
}
