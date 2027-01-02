import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  RECORDING_JOB_ATTEMPTS,
  RECORDING_JOB_BACKOFF_DELAY_MS,
  RECORDING_JOB_NAME,
  RECORDING_JOB_RETENTION_SECONDS,
  RECORDING_QUEUE_NAME,
  BullRecordingJobQueue,
} from './bull-recording-job-queue.js';
import { RecordingErrorCode, RecordingJobStatus } from '../domain/syncnotes-recording.constants.js';

const mockAdd = vi.fn();
const mockGetJob = vi.fn();
const mockGetJobs = vi.fn();
const mockQueueClose = vi.fn();
const mockWorkerClose = vi.fn();

vi.mock('bullmq', () => ({
  Queue: vi.fn().mockImplementation(function () {
    return {
      add: mockAdd,
      getJob: mockGetJob,
      getJobs: mockGetJobs,
      on: vi.fn(),
      close: mockQueueClose,
    };
  }),
  Worker: vi.fn().mockImplementation(function () {
    return {
      on: vi.fn(),
      close: mockWorkerClose,
    };
  }),
}));

describe('BullRecordingJobQueue', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockQueueClose.mockResolvedValue(undefined);
    mockWorkerClose.mockResolvedValue(undefined);
  });

  it('should enqueue job with id, retries, exponential backoff, and 24h retention', async () => {
    const queue = new BullRecordingJobQueue('redis://localhost:6379');
    const data = {
      recordingId: 'rec-1',
      ownerId: 'owner-1',
      tempFilePath: '/tmp/audio.mp3',
      originalName: 'class.mp3',
      mimeType: 'audio/mpeg',
      sizeBytes: 1234,
      vocabulary: ['cloud'],
    };

    await queue.enqueue(data);

    expect(mockAdd).toHaveBeenCalledWith(RECORDING_JOB_NAME, data, {
      jobId: 'rec-1',
      attempts: RECORDING_JOB_ATTEMPTS,
      backoff: {
        type: 'exponential',
        delay: RECORDING_JOB_BACKOFF_DELAY_MS,
      },
      removeOnComplete: { age: RECORDING_JOB_RETENTION_SECONDS },
      removeOnFail: { age: RECORDING_JOB_RETENTION_SECONDS },
    });
    expect(RECORDING_QUEUE_NAME).toBe('syncnotes-recordings');
    expect('apiKey' in data).toBe(false);
  });

  it('should map completed, failed, and active job states for owner', async () => {
    const queue = new BullRecordingJobQueue('redis://localhost:6379');

    mockGetJob.mockResolvedValueOnce({
      data: { ownerId: 'owner-1' },
      getState: vi.fn().mockResolvedValue('active'),
    });
    expect(await queue.getStatus('rec-1', 'owner-1')).toEqual({
      status: RecordingJobStatus.PROCESSING,
    });

    mockGetJob.mockResolvedValueOnce({
      data: { ownerId: 'owner-1' },
      getState: vi.fn().mockResolvedValue('completed'),
      returnvalue: {
        documentId: 'doc-1',
        fileName: 'notes.md',
        markdown: '# Notes',
        truncated: false,
      },
    });
    expect(await queue.getStatus('rec-1', 'owner-1')).toEqual({
      status: RecordingJobStatus.SUCCEEDED,
      documentId: 'doc-1',
      fileName: 'notes.md',
      markdown: '# Notes',
      truncated: false,
    });

    mockGetJob.mockResolvedValueOnce({
      data: { ownerId: 'owner-1' },
      getState: vi.fn().mockResolvedValue('failed'),
      failedReason: RecordingErrorCode.RECORDING_LLM_NOT_CONFIGURED,
    });
    expect(await queue.getStatus('rec-1', 'owner-1')).toEqual({
      status: RecordingJobStatus.FAILED,
      errorCode: RecordingErrorCode.RECORDING_LLM_NOT_CONFIGURED,
    });

    mockGetJob.mockResolvedValueOnce({
      data: { ownerId: 'other-owner' },
      getState: vi.fn().mockResolvedValue('active'),
    });
    expect(await queue.getStatus('rec-1', 'owner-1')).toBeNull();
  });

  it('should detect running jobs per owner and close worker and queue on destroy', async () => {
    const queue = new BullRecordingJobQueue('redis://localhost:6379');
    queue.setProcessor(vi.fn());

    mockGetJobs.mockResolvedValueOnce([{ data: { ownerId: 'owner-1' } }]);
    expect(await queue.hasRunningJob('owner-1')).toBe(true);

    mockGetJobs.mockResolvedValueOnce([{ data: { ownerId: 'owner-2' } }]);
    expect(await queue.hasRunningJob('owner-1')).toBe(false);

    await queue.onModuleDestroy();
    expect(mockWorkerClose).toHaveBeenCalledTimes(1);
    expect(mockQueueClose).toHaveBeenCalledTimes(1);
  });
});
