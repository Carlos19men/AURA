import { describe, expect, it, vi } from 'vitest';
import type { ConfigService } from '@nestjs/config';
import { EnvKey } from '../common/constants/app.constants.js';
import { createRecordingJobQueue } from './g1-catalog.module.js';
import { BullRecordingJobQueue } from './infrastructure/bull-recording-job-queue.js';
import { MemoryRecordingJobQueue } from './infrastructure/memory-recording-job-queue.js';

vi.mock('bullmq', () => ({
  Queue: vi.fn().mockImplementation(function () {
    return {
      add: vi.fn(),
      getJob: vi.fn(),
      getJobs: vi.fn(),
      on: vi.fn(),
      close: vi.fn().mockResolvedValue(undefined),
    };
  }),
  Worker: vi.fn().mockImplementation(function () {
    return {
      on: vi.fn(),
      close: vi.fn().mockResolvedValue(undefined),
    };
  }),
}));

function makeConfig(redisUrl?: string): ConfigService {
  return {
    get: vi.fn((key: string) => (key === EnvKey.REDIS_URL ? redisUrl : undefined)),
  } as unknown as ConfigService;
}

describe('createRecordingJobQueue', () => {
  it('should return MemoryRecordingJobQueue when REDIS_URL is unset', () => {
    const queue = createRecordingJobQueue(makeConfig(undefined));
    expect(queue).toBeInstanceOf(MemoryRecordingJobQueue);
  });

  it('should return BullRecordingJobQueue when REDIS_URL is set', () => {
    const queue = createRecordingJobQueue(makeConfig('redis://localhost:6379'));
    expect(queue).toBeInstanceOf(BullRecordingJobQueue);
  });
});
