import type {
  RecordingErrorCode,
  RecordingJobStatus,
} from './syncnotes-recording.constants.js';

/** Injection token for the {@link RecordingJobQueue} port. */
export const RECORDING_JOB_QUEUE = Symbol('RECORDING_JOB_QUEUE');

/** Serializable payload stored in a recording transcription job (never includes API keys). */
export interface RecordingJobData {
  recordingId: string;
  ownerId: string;
  tempFilePath: string;
  originalName: string;
  mimeType: string;
  sizeBytes: number;
  vocabulary: string[];
}

/** Output produced when a recording transcription job succeeds. */
export interface RecordingJobResult {
  documentId: string;
  fileName: string;
  markdown: string;
  truncated: boolean;
}

/** Public status shape returned when polling a recording transcription job. */
export interface RecordingJobStatusResponse {
  status: RecordingJobStatus;
  errorCode?: RecordingErrorCode;
  documentId?: string;
  fileName?: string;
  markdown?: string;
  truncated?: boolean;
}

/** Callback invoked by a queue implementation to process a recording job. */
export type RecordingJobProcessor = (
  data: RecordingJobData,
  isFinalAttempt: boolean,
) => Promise<RecordingJobResult>;

/** Port abstracting background storage and execution of recording transcription jobs. */
export interface RecordingJobQueue {
  setProcessor(processor: RecordingJobProcessor): void;
  enqueue(data: RecordingJobData): Promise<void>;
  getStatus(
    recordingId: string,
    ownerId: string,
  ): Promise<RecordingJobStatusResponse | null>;
  hasRunningJob(ownerId: string): Promise<boolean>;
}
