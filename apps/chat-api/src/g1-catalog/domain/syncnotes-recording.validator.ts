import {
  AllowedRecordingExtension,
  RECORDING_MAX_VOCABULARY_TERMS,
  RECORDING_MAX_VOCABULARY_TERM_LENGTH,
  RECORDING_MIME_BY_EXTENSION,
  RecordingErrorCode,
  SyncnotesRecordingError,
} from './syncnotes-recording.constants.js';

const ALLOWED_EXTENSIONS = new Set<string>(Object.values(AllowedRecordingExtension));
const MAX_BASE_NAME_LENGTH = 80;
const TRANSCRIPT_SECTION_HEADING = '## Transcripción';

/**
 * Extracts and validates the lowercase extension of an uploaded audio filename.
 * Throws {@link SyncnotesRecordingError} when unsupported.
 */
export function validateRecordingExtension(fileName: string): {
  extension: AllowedRecordingExtension;
  mimeType: string;
} {
  const trimmed = fileName.trim();
  const lastDot = trimmed.lastIndexOf('.');
  if (lastDot <= 0 || lastDot === trimmed.length - 1) {
    throw new SyncnotesRecordingError(RecordingErrorCode.RECORDING_UNSUPPORTED_FORMAT);
  }

  const ext = trimmed.slice(lastDot).toLowerCase();
  if (!ALLOWED_EXTENSIONS.has(ext)) {
    throw new SyncnotesRecordingError(RecordingErrorCode.RECORDING_UNSUPPORTED_FORMAT);
  }

  const extension = ext as AllowedRecordingExtension;
  return {
    extension,
    mimeType: RECORDING_MIME_BY_EXTENSION[extension],
  };
}

function isMp3Header(header: Buffer): boolean {
  if (header.length < 3) {
    return false;
  }
  const hasId3 = header[0] === 0x49 && header[1] === 0x44 && header[2] === 0x33;
  const hasFrameSync = header[0] === 0xff && (header[1] & 0xe0) === 0xe0;
  return hasId3 || hasFrameSync;
}

function isM4aHeader(header: Buffer): boolean {
  if (header.length < 8) {
    return false;
  }
  return (
    header[4] === 0x66 &&
    header[5] === 0x74 &&
    header[6] === 0x79 &&
    header[7] === 0x70
  );
}

function isWavHeader(header: Buffer): boolean {
  if (header.length < 12) {
    return false;
  }
  const isRiff =
    header[0] === 0x52 && header[1] === 0x49 && header[2] === 0x46 && header[3] === 0x46;
  const isWave =
    header[8] === 0x57 && header[9] === 0x41 && header[10] === 0x56 && header[11] === 0x45;
  return isRiff && isWave;
}

/** Verifies leading file bytes against the declared audio container format. */
export function hasValidAudioMagicBytes(
  header: Buffer,
  extension: AllowedRecordingExtension,
): boolean {
  if (extension === AllowedRecordingExtension.MP3) {
    return isMp3Header(header);
  }
  if (extension === AllowedRecordingExtension.M4A) {
    return isM4aHeader(header);
  }
  if (extension === AllowedRecordingExtension.WAV) {
    return isWavHeader(header);
  }
  return header.subarray(0, 4).toString('latin1') === 'OggS';
}

/** Builds a safe `.md` filename derived from the original recording name. */
export function buildRecordingNotesFileName(originalName: string): string {
  const base = originalName
    .replace(/\.[^.]+$/, '')
    .replace(/[^a-zA-Z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, MAX_BASE_NAME_LENGTH);
  const safeBase = base.length > 0 ? base : 'apuntes-audio';
  return `${safeBase}.md`;
}

/** Appends the full transcript as the final Markdown section. */
export function combineNotesWithTranscript(notes: string, transcript: string): string {
  const cleanedNotes = notes.trim();
  const cleanedTranscript = transcript.trim();
  return `${cleanedNotes}\n\n${TRANSCRIPT_SECTION_HEADING}\n\n${cleanedTranscript}\n`;
}

/** Splits the student's free text into unique, bounded vocabulary terms. */
export function parseRecordingVocabulary(raw: unknown): string[] {
  if (typeof raw !== 'string') {
    return [];
  }
  const terms = raw
    .split(/[,;\n\r]+/)
    .map((term) => term.replace(/\s+/g, ' ').trim())
    .filter((term) => term.length > 0 && term.length <= RECORDING_MAX_VOCABULARY_TERM_LENGTH);
  return [...new Set(terms)].slice(0, RECORDING_MAX_VOCABULARY_TERMS);
}
