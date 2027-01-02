import { Logger, type OnModuleDestroy } from '@nestjs/common';
import { Queue, Worker, type Job } from 'bullmq';
import type {
  RecordingJobData,
  RecordingJobProcessor,
  RecordingJobQueue,
  RecordingJobResult,
  RecordingJobStatusResponse,
} from '../domain/recording-job-queue.port.js';
import {
  RecordingErrorCode,
  RecordingJobStatus,
  SyncnotesRecordingError,
} from '../domain/syncnotes-recording.constants.js';

export const RECORDING_QUEUE_NAME = 'syncnotes-recordings';
export const RECORDING_JOB_NAME = 'transcribe-recording';
export const RECORDING_JOB_ATTEMPTS = 3;
export const RECORDING_JOB_BACKOFF_DELAY_MS = 5_000;
export const RECORDING_JOB_RETENTION_SECONDS = 24 * 60 * 60;
const RECORDING_JOB_BACKOFF_TYPE = 'exponential';
const ACTIVE_JOB_STATES = ['active', 'waiting', 'delayed'] as const;
const KNOWN_ERROR_CODES = new Set<string>(Object.values(RecordingErrorCode));

/**
 * BullMQ-backed {@link RecordingJobQueue} running Queue and Worker in-process.
 * Used when REDIS_URL is configured.
 */
export class BullRecordingJobQueue implements RecordingJobQueue, OnModuleDestroy {
  private readonly logger = new Logger(BullRecordingJobQueue.name);
  private readonly queue: Queue<RecordingJobData, RecordingJobResult>;
  private readonly connection: { url: string };
  private worker: Worker<RecordingJobData, RecordingJobResult> | null = null;

  constructor(redisUrl: string) {
    this.connection = { url: redisUrl };
    this.queue = new Queue<RecordingJobData, RecordingJobResult>(
      RECORDING_QUEUE_NAME,
      { connection: this.connection },
    );
    // An 'error' event without a listener would crash the process.
    this.queue.on('error', (error) => this.logger.warn(error.message));
  }

  setProcessor(processor: RecordingJobProcessor): void {
    this.worker = new Worker<RecordingJobData, RecordingJobResult>(
      RECORDING_QUEUE_NAME,
      async (job: Job<RecordingJobData, RecordingJobResult>) => {
        const maxAttempts = job.opts.attempts ?? RECORDING_JOB_ATTEMPTS;
        const isFinalAttempt = job.attemptsMade + 1 >= maxAttempts;
        try {
          return await processor(job.data, isFinalAttempt);
        } catch (error) {
          if (error instanceof SyncnotesRecordingError) {
            throw new Error(error.code);
          }
          throw error;
        }
      },
      { connection: this.connection },
    );
    this.worker.on('error', (error) => this.logger.warn(error.message));
  }

  async enqueue(data: RecordingJobData): Promise<void> {
    await this.queue.add(RECORDING_JOB_NAME, data, {
      jobId: data.recordingId,
      attempts: RECORDING_JOB_ATTEMPTS,
      backoff: {
        type: RECORDING_JOB_BACKOFF_TYPE,
        delay: RECORDING_JOB_BACKOFF_DELAY_MS,
      },
      removeOnComplete: { age: RECORDING_JOB_RETENTION_SECONDS },
      removeOnFail: { age: RECORDING_JOB_RETENTION_SECONDS },
    });
  }

  async getStatus(
    recordingId: string,
    ownerId: string,
  ): Promise<RecordingJobStatusResponse | null> {
    const job = await this.queue.getJob(recordingId);
    if (!job || job.data.ownerId !== ownerId) {
      return null;
    }

    const state = await job.getState();
    if (state === 'completed' && job.returnvalue) {
      return {
        status: RecordingJobStatus.SUCCEEDED,
        documentId: job.returnvalue.documentId,
        fileName: job.returnvalue.fileName,
        markdown: job.returnvalue.markdown,
        truncated: job.returnvalue.truncated,
      };
    }

    if (state === 'failed') {
      const errorCode =
        job.failedReason && KNOWN_ERROR_CODES.has(job.failedReason)
          ? (job.failedReason as RecordingErrorCode)
          : RecordingErrorCode.RECORDING_PROCESSING_FAILED;
      return {
        status: RecordingJobStatus.FAILED,
        errorCode,
      };
    }

    return { status: RecordingJobStatus.PROCESSING };
  }

  async hasRunningJob(ownerId: string): Promise<boolean> {
    const jobs = await this.queue.getJobs([...ACTIVE_JOB_STATES]);
    return jobs.some((job) => job.data?.ownerId === ownerId);
  }

  async onModuleDestroy(): Promise<void> {
    if (this.worker) {
      await this.worker.close();
      this.worker = null;
    }
    await this.queue.close();
  }
}
