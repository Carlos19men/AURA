import type {
  RecordingJobData,
  RecordingJobProcessor,
  RecordingJobQueue,
  RecordingJobStatusResponse,
} from '../domain/recording-job-queue.port.js';
import {
  RecordingErrorCode,
  RecordingJobStatus,
  SyncnotesRecordingError,
} from '../domain/syncnotes-recording.constants.js';

interface MemoryRecordingJobEntry {
  ownerId: string;
  response: RecordingJobStatusResponse;
}

/**
 * In-memory {@link RecordingJobQueue} used when REDIS_URL is not configured.
 * Job state lives only in the current process.
 */
export class MemoryRecordingJobQueue implements RecordingJobQueue {
  private readonly jobs = new Map<string, MemoryRecordingJobEntry>();
  private processor: RecordingJobProcessor | null = null;

  setProcessor(processor: RecordingJobProcessor): void {
    this.processor = processor;
  }

  async enqueue(data: RecordingJobData): Promise<void> {
    const entry: MemoryRecordingJobEntry = {
      ownerId: data.ownerId,
      response: { status: RecordingJobStatus.PROCESSING },
    };
    this.jobs.set(data.recordingId, entry);
    void this.runJob(data, entry);
  }

  async getStatus(
    recordingId: string,
    ownerId: string,
  ): Promise<RecordingJobStatusResponse | null> {
    const entry = this.jobs.get(recordingId);
    if (!entry || entry.ownerId !== ownerId) {
      return null;
    }
    return { ...entry.response };
  }

  async hasRunningJob(ownerId: string): Promise<boolean> {
    for (const entry of this.jobs.values()) {
      if (
        entry.ownerId === ownerId &&
        entry.response.status === RecordingJobStatus.PROCESSING
      ) {
        return true;
      }
    }
    return false;
  }

  private async runJob(
    data: RecordingJobData,
    entry: MemoryRecordingJobEntry,
  ): Promise<void> {
    if (!this.processor) {
      entry.response = {
        status: RecordingJobStatus.FAILED,
        errorCode: RecordingErrorCode.RECORDING_PROCESSING_FAILED,
      };
      return;
    }
    try {
      const result = await this.processor(data, true);
      entry.response = {
        status: RecordingJobStatus.SUCCEEDED,
        documentId: result.documentId,
        fileName: result.fileName,
        markdown: result.markdown,
        truncated: result.truncated,
      };
    } catch (error) {
      const errorCode =
        error instanceof SyncnotesRecordingError
          ? error.code
          : RecordingErrorCode.RECORDING_PROCESSING_FAILED;
      entry.response = {
        status: RecordingJobStatus.FAILED,
        errorCode,
      };
    }
  }
}
