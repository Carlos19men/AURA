import { HttpStatus } from '@nestjs/common';

/** Route prefix for SyncNotes audio recording transcription endpoints. */
export const G1_SYNCNOTES_RECORDINGS_ROUTE_PREFIX = 'g1/syncnotes/recordings';

/** Relative route segment for polling a recording transcription job by ID. */
export const G1_SYNCNOTES_RECORDING_DETAIL_ROUTE = ':recordingId';

/** Multipart form field name expected for uploaded audio recordings. */
export const RECORDING_UPLOAD_FIELD_NAME = 'file';

/** Optional multipart text field with the subject name and its terms. */
export const RECORDING_VOCABULARY_FIELD_NAME = 'vocabulary';

/** More terms than this dilute transcription accuracy. */
export const RECORDING_MAX_VOCABULARY_TERMS = 100;

/** Longer entries are sentences, not terms. */
export const RECORDING_MAX_VOCABULARY_TERM_LENGTH = 60;

/** Maximum allowed recording size in bytes (200 MB). */
export const RECORDING_MAX_FILE_BYTES = 200 * 1024 * 1024;

/** Maximum timeout for long-running Gemini audio and structuring calls (10 minutes). */
export const RECORDING_MODEL_TIMEOUT_MS = 10 * 60 * 1000;

/** Maximum output tokens requested for the full Spanish transcription call. */
export const RECORDING_TRANSCRIPT_MAX_OUTPUT_TOKENS = 65_536;

/** Number of leading bytes read from disk to verify audio magic bytes. */
export const RECORDING_MAGIC_HEADER_BYTES = 16;

/** Polling interval while waiting for a Gemini uploaded file to become ACTIVE. */
export const RECORDING_FILE_POLL_INTERVAL_MS = 2_000;

/** Maximum polling attempts while waiting for a Gemini uploaded file to become ACTIVE. */
export const RECORDING_FILE_MAX_POLL_ATTEMPTS = 60;

/** Allowed lowercase audio file extensions. */
export const AllowedRecordingExtension = {
  MP3: '.mp3',
  M4A: '.m4a',
  WAV: '.wav',
  /** WhatsApp and Telegram voice notes (Opus inside Ogg). */
  OGG: '.ogg',
  OPUS: '.opus',
} as const;

export type AllowedRecordingExtension =
  (typeof AllowedRecordingExtension)[keyof typeof AllowedRecordingExtension];

/** Mapping from allowed audio extension to canonical MIME type. */
export const RECORDING_MIME_BY_EXTENSION: Record<AllowedRecordingExtension, string> = {
  [AllowedRecordingExtension.MP3]: 'audio/mpeg',
  [AllowedRecordingExtension.M4A]: 'audio/mp4',
  [AllowedRecordingExtension.WAV]: 'audio/wav',
  [AllowedRecordingExtension.OGG]: 'audio/ogg',
  [AllowedRecordingExtension.OPUS]: 'audio/ogg',
};

/** Lifecycle statuses for background recording transcription jobs. */
export const RecordingJobStatus = {
  PROCESSING: 'processing',
  SUCCEEDED: 'succeeded',
  FAILED: 'failed',
} as const;

export type RecordingJobStatus =
  (typeof RecordingJobStatus)[keyof typeof RecordingJobStatus];

/** Machine-readable error codes emitted by recording transcription endpoints. */
export const RecordingErrorCode = {
  RECORDING_REQUIRED: 'RECORDING_REQUIRED',
  RECORDING_EMPTY: 'RECORDING_EMPTY',
  RECORDING_TOO_LARGE: 'RECORDING_TOO_LARGE',
  RECORDING_UNSUPPORTED_FORMAT: 'RECORDING_UNSUPPORTED_FORMAT',
  RECORDING_SIGNATURE_MISMATCH: 'RECORDING_SIGNATURE_MISMATCH',
  RECORDING_JOB_IN_PROGRESS: 'RECORDING_JOB_IN_PROGRESS',
  RECORDING_NOT_FOUND: 'RECORDING_NOT_FOUND',
  RECORDING_LLM_NOT_CONFIGURED: 'RECORDING_LLM_NOT_CONFIGURED',
  RECORDING_UPLOAD_FAILED: 'RECORDING_UPLOAD_FAILED',
  RECORDING_PROCESSING_FAILED: 'RECORDING_PROCESSING_FAILED',
} as const;

export type RecordingErrorCode =
  (typeof RecordingErrorCode)[keyof typeof RecordingErrorCode];

/** Human-readable error messages paired with {@link RecordingErrorCode}. */
export const RECORDING_ERROR_MESSAGES: Record<RecordingErrorCode, string> = {
  [RecordingErrorCode.RECORDING_REQUIRED]:
    'An audio file must be uploaded in the "file" multipart field.',
  [RecordingErrorCode.RECORDING_EMPTY]: 'Uploaded audio file must not be empty.',
  [RecordingErrorCode.RECORDING_TOO_LARGE]:
    'Uploaded audio file exceeds the maximum allowed size of 200 MB.',
  [RecordingErrorCode.RECORDING_UNSUPPORTED_FORMAT]:
    'Only MP3 (.mp3), M4A (.m4a), and WAV (.wav) audio recordings are supported.',
  [RecordingErrorCode.RECORDING_SIGNATURE_MISMATCH]:
    'Uploaded file content signature does not match the declared audio extension.',
  [RecordingErrorCode.RECORDING_JOB_IN_PROGRESS]:
    'You already have a recording transcription in progress.',
  [RecordingErrorCode.RECORDING_NOT_FOUND]: 'Recording transcription job was not found.',
  [RecordingErrorCode.RECORDING_LLM_NOT_CONFIGURED]:
    'The AI transcription provider is not configured on the server.',
  [RecordingErrorCode.RECORDING_UPLOAD_FAILED]:
    'Failed to upload the audio recording for transcription.',
  [RecordingErrorCode.RECORDING_PROCESSING_FAILED]:
    'Failed to transcribe and structure the audio recording.',
};

/** HTTP status codes mapped to each recording error code. */
export const RECORDING_ERROR_HTTP_STATUS: Record<RecordingErrorCode, number> = {
  [RecordingErrorCode.RECORDING_REQUIRED]: HttpStatus.BAD_REQUEST,
  [RecordingErrorCode.RECORDING_EMPTY]: HttpStatus.BAD_REQUEST,
  [RecordingErrorCode.RECORDING_TOO_LARGE]: HttpStatus.PAYLOAD_TOO_LARGE,
  [RecordingErrorCode.RECORDING_UNSUPPORTED_FORMAT]: HttpStatus.UNSUPPORTED_MEDIA_TYPE,
  [RecordingErrorCode.RECORDING_SIGNATURE_MISMATCH]: HttpStatus.UNPROCESSABLE_ENTITY,
  [RecordingErrorCode.RECORDING_JOB_IN_PROGRESS]: HttpStatus.CONFLICT,
  [RecordingErrorCode.RECORDING_NOT_FOUND]: HttpStatus.NOT_FOUND,
  [RecordingErrorCode.RECORDING_LLM_NOT_CONFIGURED]: HttpStatus.SERVICE_UNAVAILABLE,
  [RecordingErrorCode.RECORDING_UPLOAD_FAILED]: HttpStatus.BAD_GATEWAY,
  [RecordingErrorCode.RECORDING_PROCESSING_FAILED]: HttpStatus.BAD_GATEWAY,
};

/** Domain error raised during audio recording validation or transcription. */
export class SyncnotesRecordingError extends Error {
  readonly code: RecordingErrorCode;
  readonly httpStatus: number;

  constructor(code: RecordingErrorCode, message?: string) {
    super(message ?? RECORDING_ERROR_MESSAGES[code]);
    this.name = 'SyncnotesRecordingError';
    this.code = code;
    this.httpStatus = RECORDING_ERROR_HTTP_STATUS[code];
  }
}
