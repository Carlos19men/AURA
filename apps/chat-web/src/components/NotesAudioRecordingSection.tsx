import { useEffect, useRef, useState, type FormEvent } from 'react';
import { LIMIT_COPY, RECORDING_COPY } from '../constants/copy';
import { RATE_LIMIT_CODE } from '../utils/rate-limit';
import { ErrorState } from './ErrorState';
import { FilePicker } from './FilePicker';
import { LoadingState } from './LoadingState';
import { MessageMarkdown } from './MessageMarkdown';

const RECORDINGS_ENDPOINT = '/api/g1/syncnotes/recordings';
const POLL_INTERVAL_MS = 3_000;
const ACCEPTED_AUDIO_EXTENSIONS =
  '.mp3,.m4a,.wav,.ogg,.opus,audio/mpeg,audio/mp4,audio/wav,audio/ogg';

const ERROR_BY_CODE: Record<string, string> = {
  [RATE_LIMIT_CODE]: LIMIT_COPY.REACHED,
  RECORDING_UNSUPPORTED_FORMAT: RECORDING_COPY.ERROR_UNSUPPORTED,
  RECORDING_SIGNATURE_MISMATCH: RECORDING_COPY.ERROR_SIGNATURE,
  RECORDING_TOO_LARGE: RECORDING_COPY.ERROR_TOO_LARGE,
  RECORDING_JOB_IN_PROGRESS: RECORDING_COPY.ERROR_IN_PROGRESS,
  RECORDING_LLM_NOT_CONFIGURED: RECORDING_COPY.ERROR_NOT_CONFIGURED,
};

interface RecordingStatusPayload {
  status?: 'processing' | 'succeeded' | 'failed';
  errorCode?: string;
  documentId?: string;
  fileName?: string;
  markdown?: string;
  truncated?: boolean;
}

export interface NotesAudioRecordingSectionProps {
  onRegistered: (document: { documentId: string; fileName: string }) => void;
  isBlocked?: boolean;
}

/** Section for uploading class audio recordings, polling transcription, and importing notes. */
export function NotesAudioRecordingSection({
  onRegistered,
  isBlocked = false,
}: NotesAudioRecordingSectionProps) {
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [vocabulary, setVocabulary] = useState('');
  const [isBusy, setIsBusy] = useState(false);
  const [progressMessage, setProgressMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);
  const [result, setResult] = useState<{
    documentId: string;
    fileName: string;
    markdown: string;
    truncated: boolean;
  } | null>(null);
  const pollTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (pollTimerRef.current !== null) {
        window.clearTimeout(pollTimerRef.current);
      }
    };
  }, []);

  const stopPolling = (): void => {
    if (pollTimerRef.current !== null) {
      window.clearTimeout(pollTimerRef.current);
      pollTimerRef.current = null;
    }
  };

  const pollJob = async (recordingId: string): Promise<void> => {
    try {
      const response = await fetch(`${RECORDINGS_ENDPOINT}/${encodeURIComponent(recordingId)}`, {
        method: 'GET',
        credentials: 'include',
      });
      const body = (await response.json().catch(() => ({}))) as RecordingStatusPayload;
      if (!response.ok) {
        setErrorMessage(RECORDING_COPY.ERROR_GENERIC);
        setProgressMessage(null);
        setIsBusy(false);
        return;
      }

      if (body.status === 'processing') {
        setProgressMessage(RECORDING_COPY.PROGRESS_PROCESSING);
        pollTimerRef.current = window.setTimeout(() => {
          void pollJob(recordingId);
        }, POLL_INTERVAL_MS);
        return;
      }

      if (
        body.status === 'succeeded' &&
        typeof body.documentId === 'string' &&
        typeof body.fileName === 'string' &&
        typeof body.markdown === 'string'
      ) {
        setResult({
          documentId: body.documentId,
          fileName: body.fileName,
          markdown: body.markdown,
          truncated: body.truncated === true,
        });
        setProgressMessage(null);
        setIsBusy(false);
        return;
      }

      const message =
        (typeof body.errorCode === 'string' && ERROR_BY_CODE[body.errorCode]) ||
        RECORDING_COPY.ERROR_GENERIC;
      setErrorMessage(message);
      setProgressMessage(null);
      setIsBusy(false);
    } catch {
      setErrorMessage(RECORDING_COPY.ERROR_GENERIC);
      setProgressMessage(null);
      setIsBusy(false);
    }
  };

  const handleFileSelect = (file: File | null): void => {
    setSelectedFile(file);
    setErrorMessage(null);
    setSuccessMessage(null);
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault();
    stopPolling();
    setErrorMessage(null);
    setSuccessMessage(null);
    setResult(null);

    if (!selectedFile) {
      setErrorMessage(RECORDING_COPY.ERROR_NO_FILE);
      return;
    }

    setIsBusy(true);
    setProgressMessage(RECORDING_COPY.PROGRESS_UPLOADING);

    try {
      const formData = new FormData();
      formData.append('vocabulary', vocabulary);
      formData.append('file', selectedFile);
      const response = await fetch(RECORDINGS_ENDPOINT, {
        method: 'POST',
        credentials: 'include',
        body: formData,
      });
      const body = (await response.json().catch(() => ({}))) as {
        code?: string;
        recordingId?: string;
      };

      if (!response.ok || typeof body.recordingId !== 'string') {
        const message =
          (typeof body.code === 'string' && ERROR_BY_CODE[body.code]) ||
          RECORDING_COPY.ERROR_GENERIC;
        setErrorMessage(message);
        setProgressMessage(null);
        setIsBusy(false);
        return;
      }

      setProgressMessage(RECORDING_COPY.PROGRESS_PROCESSING);
      await pollJob(body.recordingId);
    } catch {
      setErrorMessage(RECORDING_COPY.ERROR_GENERIC);
      setProgressMessage(null);
      setIsBusy(false);
    }
  };

  const handleDownload = (): void => {
    if (!result) {
      return;
    }
    const blob = new Blob([result.markdown], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = result.fileName;
    link.click();
    URL.revokeObjectURL(url);
  };

  const handleUseInSyncNotes = (): void => {
    if (!result) {
      return;
    }
    onRegistered({ documentId: result.documentId, fileName: result.fileName });
    setSuccessMessage(RECORDING_COPY.SELECTED_SUCCESS);
  };

  return (
    <section className="section" aria-label={RECORDING_COPY.TITLE}>
      <h2 className="section-title">{RECORDING_COPY.TITLE}</h2>
      <p className="helper-text">{RECORDING_COPY.DESCRIPTION}</p>
      <form className="form" onSubmit={(event) => void handleSubmit(event)}>
        <FilePicker
          label={RECORDING_COPY.FILE_LABEL}
          accept={ACCEPTED_AUDIO_EXTENSIONS}
          file={selectedFile}
          onSelect={handleFileSelect}
          disabled={isBlocked || isBusy}
          isBusy={isBusy}
        />
        <div className="field">
          <label className="field-label" htmlFor="notes-audio-recording-vocabulary">
            {RECORDING_COPY.VOCABULARY_LABEL}
          </label>
          <input
            className="input"
            id="notes-audio-recording-vocabulary"
            type="text"
            maxLength={2000}
            placeholder={RECORDING_COPY.VOCABULARY_PLACEHOLDER}
            value={vocabulary}
            onChange={(event) => setVocabulary(event.target.value)}
            disabled={isBlocked || isBusy}
          />
        </div>
        {selectedFile ? (
          <button type="submit" className="button button-primary" disabled={isBlocked || isBusy}>
            {isBusy ? RECORDING_COPY.SUBMIT_BUSY : RECORDING_COPY.SUBMIT_BUTTON}
          </button>
        ) : null}
      </form>
      {progressMessage ? <LoadingState message={progressMessage} /> : null}
      {errorMessage ? <ErrorState message={errorMessage} /> : null}
      {successMessage ? (
        <p className="notice" role="status">
          {successMessage}
        </p>
      ) : null}
      {result ? (
        <div className="result">
          {result.truncated ? (
            <p className="helper-text" role="status">
              {RECORDING_COPY.TRUNCATED_NOTICE}
            </p>
          ) : null}
          <div className="message-content">
            <MessageMarkdown content={result.markdown} />
          </div>
          <div className="actions">
            <button type="button" className="button button-secondary" onClick={handleDownload}>
              {RECORDING_COPY.DOWNLOAD_BUTTON}
            </button>
            <button type="button" className="button button-primary" onClick={handleUseInSyncNotes}>
              {RECORDING_COPY.USE_IN_SYNCNOTES_BUTTON}
            </button>
          </div>
        </div>
      ) : null}
    </section>
  );
}
