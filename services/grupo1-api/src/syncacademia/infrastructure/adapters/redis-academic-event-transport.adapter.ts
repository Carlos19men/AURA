import type { OnModuleDestroy } from '@nestjs/common';
import { Redis } from 'ioredis';
import {
  REDIS_EVENT_CONTENT_TYPE_FIELD_NAME,
  REDIS_EVENT_FIELD_NAME,
  REDIS_EVENT_MAX_RETRIES_PER_REQUEST,
  REDIS_EVENT_MAX_STREAM_LENGTH,
  REDIS_EVENT_STREAM_PREFIX,
} from '../../../syncnotes/infrastructure/redis-event.transport.js';
import {
  ACADEMIC_EVENT_CONTENT_TYPE,
  AcademicEventEnv,
} from '../../academic-event.constants.js';
import type { AcademicEventTransportPort } from '../../application/ports/academic-event-transport.port.js';
import type { AcademicEventEnvelope } from '../../domain/academic-event.types.js';

const COMMAND_TIMEOUT_MS = 5_000;

/**
 * Redis Streams adapter sharing the stream layout used by SyncNotes. It is a
 * local proposal: the platform has not approved broker, permissions or bindings.
 */
export class RedisAcademicEventTransportAdapter
  implements AcademicEventTransportPort, OnModuleDestroy
{
  private readonly client: Redis;

  constructor(redisUrl: string) {
    this.client = new Redis(redisUrl, {
      maxRetriesPerRequest: REDIS_EVENT_MAX_RETRIES_PER_REQUEST,
      enableOfflineQueue: false,
      commandTimeout: COMMAND_TIMEOUT_MS,
    });
    // The dispatcher reports failed deliveries; this only avoids unhandled errors.
    this.client.on('error', () => undefined);
  }

  async publish(envelope: AcademicEventEnvelope): Promise<void> {
    await this.client.xadd(
      `${REDIS_EVENT_STREAM_PREFIX}${envelope.type}`,
      'MAXLEN',
      '~',
      REDIS_EVENT_MAX_STREAM_LENGTH,
      '*',
      REDIS_EVENT_FIELD_NAME,
      JSON.stringify(envelope),
      REDIS_EVENT_CONTENT_TYPE_FIELD_NAME,
      ACADEMIC_EVENT_CONTENT_TYPE,
    );
  }

  onModuleDestroy(): void {
    this.client.disconnect();
  }
}

/** Creates the Redis transport only when `REDIS_URL` is configured. */
export function createAcademicEventTransport():
  | AcademicEventTransportPort
  | undefined {
  const redisUrl = process.env[AcademicEventEnv.REDIS_URL]?.trim();
  return redisUrl ? new RedisAcademicEventTransportAdapter(redisUrl) : undefined;
}
