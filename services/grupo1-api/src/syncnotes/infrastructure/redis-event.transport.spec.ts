import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  SYNCNOTES_ASYNCAPI_VERSION,
  SYNCNOTES_EVENT_CONTENT_TYPE,
  SYNCNOTES_EVENT_PRODUCER,
  SYNCNOTES_EVENT_SCHEMA_VERSION,
  type SyncnotesDomainEventEnvelope,
  type SyncnotesEventTransportDispatchContext,
} from '../domain/domain-events.types.js';
import {
  REDIS_EVENT_CONTENT_TYPE_FIELD_NAME,
  REDIS_EVENT_FIELD_NAME,
  REDIS_EVENT_MAX_RETRIES_PER_REQUEST,
  REDIS_EVENT_MAX_STREAM_LENGTH,
  REDIS_EVENT_STREAM_PREFIX,
  RedisSyncnotesEventTransport,
} from './redis-event.transport.js';

const mockXadd = vi.fn();
const mockQuit = vi.fn();
const mockRedisCtor = vi.fn();

vi.mock('ioredis', () => ({
  Redis: vi.fn().mockImplementation(function (url: string, opts: unknown) {
    mockRedisCtor(url, opts);
    return {
      xadd: mockXadd,
      on: vi.fn(),
      quit: mockQuit,
    };
  }),
}));

describe('RedisSyncnotesEventTransport', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockXadd.mockResolvedValue('1700000000000-0');
    mockQuit.mockResolvedValue('OK');
  });

  it('should configure ioredis to fail fast when created', () => {
    new RedisSyncnotesEventTransport('redis://localhost:6379');

    expect(mockRedisCtor).toHaveBeenCalledWith('redis://localhost:6379', {
      maxRetriesPerRequest: REDIS_EVENT_MAX_RETRIES_PER_REQUEST,
      enableOfflineQueue: false,
    });
  });

  it('should dispatch event via XADD with stream prefix, MAXLEN ~ 10000, and fields', async () => {
    const transport = new RedisSyncnotesEventTransport(
      'redis://localhost:6379',
    );
    const envelope: SyncnotesDomainEventEnvelope = {
      eventId: 'evt-1',
      type: 'syncnotes.material.indexado.v1',
      producer: SYNCNOTES_EVENT_PRODUCER,
      occurredAt: '2027-01-01T00:00:00.000Z',
      schemaVersion: SYNCNOTES_EVENT_SCHEMA_VERSION,
      resourceId: 'mat-1',
      resourceVersion: 1,
      correlationId: 'corr-1',
      data: {
        ownerId: 'owner-1',
        operationId: 'op-1',
      },
    };
    const context: SyncnotesEventTransportDispatchContext = {
      channel: envelope.type,
      contentType: SYNCNOTES_EVENT_CONTENT_TYPE,
      asyncApiVersion: SYNCNOTES_ASYNCAPI_VERSION,
    };

    await transport.dispatch(envelope, context);

    expect(mockXadd).toHaveBeenCalledWith(
      `${REDIS_EVENT_STREAM_PREFIX}${context.channel}`,
      'MAXLEN',
      '~',
      REDIS_EVENT_MAX_STREAM_LENGTH,
      '*',
      REDIS_EVENT_FIELD_NAME,
      JSON.stringify(envelope),
      REDIS_EVENT_CONTENT_TYPE_FIELD_NAME,
      context.contentType,
    );
  });

  it('should quit redis client when module is destroyed', async () => {
    const transport = new RedisSyncnotesEventTransport(
      'redis://localhost:6379',
    );
    await transport.onModuleDestroy();
    expect(mockQuit).toHaveBeenCalledTimes(1);
  });
});
