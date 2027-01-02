import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  REDIS_EVENT_URL_ENV,
  RedisSyncnotesEventTransport,
  createSyncnotesDomainEventTransport,
} from './infrastructure/redis-event.transport.js';

vi.mock('ioredis', () => ({
  Redis: vi.fn().mockImplementation(function () {
    return {
      xadd: vi.fn().mockResolvedValue('1-0'),
      on: vi.fn(),
      quit: vi.fn().mockResolvedValue('OK'),
    };
  }),
}));

describe('createSyncnotesDomainEventTransport', () => {
  const originalRedisUrl = process.env[REDIS_EVENT_URL_ENV];

  afterEach(() => {
    if (originalRedisUrl === undefined) {
      delete process.env[REDIS_EVENT_URL_ENV];
    } else {
      process.env[REDIS_EVENT_URL_ENV] = originalRedisUrl;
    }
  });

  it('should return undefined when REDIS_URL is unset', () => {
    delete process.env[REDIS_EVENT_URL_ENV];
    expect(createSyncnotesDomainEventTransport()).toBeUndefined();
  });

  it('should return RedisSyncnotesEventTransport when REDIS_URL is set', () => {
    process.env[REDIS_EVENT_URL_ENV] = 'redis://localhost:6379';
    expect(createSyncnotesDomainEventTransport()).toBeInstanceOf(
      RedisSyncnotesEventTransport,
    );
  });
});
