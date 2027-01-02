import { useEffect, useId, useRef, useState } from 'react';
import type { ChangeEvent, FormEvent } from 'react';
import { ChatApiError, ChatApiErrorKind, uploadDocument } from '../api/chat-api-client';
import { DocumentErrorCode, DocumentPurpose } from '../api/chat-api.types';
import type { StoredDocument } from '../api/chat-api.types';
import { getErrorMessage } from '../utils/rate-limit';
import { CONVERSATION_COPY } from '../constants/copy';
import { formatFileSize } from '../utils/file';
import { ErrorState } from './ErrorState';
import { FilePicker } from './FilePicker';
import { LoadingState } from './LoadingState';

const ACCEPTED_DOCUMENT_TYPES =
  '.pdf,.xlsx,application/pdf,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

const PURPOSE_OPTIONS: ReadonlyArray<{ value: DocumentPurpose; label: string }> = [
  { value: DocumentPurpose.STUDY, label: CONVERSATION_COPY.UPLOAD_PURPOSE_STUDY },
  {
    value: DocumentPurpose.ACADEMIC_SCHEDULE_IMPORT,
    label: CONVERSATION_COPY.UPLOAD_PURPOSE_ACADEMIC_SCHEDULE_IMPORT,
  },
  {
    value: DocumentPurpose.PRIVATE_STUDY,
    label: CONVERSATION_COPY.UPLOAD_PURPOSE_PRIVATE_STUDY,
  },
  {
    value: DocumentPurpose.ACADEMIC_NOTES,
    label: CONVERSATION_COPY.UPLOAD_PURPOSE_ACADEMIC_NOTES,
  },
  {
    value: DocumentPurpose.COURSE_MATERIAL,
    label: CONVERSATION_COPY.UPLOAD_PURPOSE_COURSE_MATERIAL,
  },
];

function formatExpiration(isoTimestamp: string): string {
  const parsed = new Date(isoTimestamp);
  if (Number.isNaN(parsed.getTime())) {
    return isoTimestamp;
  }
  return parsed.toLocaleString('es-VE', {
    year: 'numeric',
    month: 'short',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function mapUploadErrorMessage(error: unknown): string {
  if (!(error instanceof ChatApiError)) {
    return CONVERSATION_COPY.UPLOAD_ERROR_GENERIC;
  }

  if (error.status === 413 || error.code === DocumentErrorCode.DOCUMENT_TOO_LARGE) {
    return CONVERSATION_COPY.UPLOAD_ERROR_TOO_LARGE;
  }
  if (error.status === 415 || error.code === DocumentErrorCode.DOCUMENT_UNSUPPORTED_MEDIA_TYPE) {
    return CONVERSATION_COPY.UPLOAD_ERROR_UNSUPPORTED;
  }
  if (error.status === 422 || error.code === DocumentErrorCode.DOCUMENT_SIGNATURE_MISMATCH) {
    return CONVERSATION_COPY.UPLOAD_ERROR_SIGNATURE;
  }
  if (error.code === DocumentErrorCode.DOCUMENT_EMPTY) {
    return CONVERSATION_COPY.UPLOAD_ERROR_EMPTY;
  }
  if (error.code === DocumentErrorCode.DOCUMENT_INVALID_FILENAME) {
    return CONVERSATION_COPY.UPLOAD_ERROR_FILENAME;
  }
  if (error.code === DocumentErrorCode.DOCUMENT_INVALID_PURPOSE) {
    return CONVERSATION_COPY.UPLOAD_ERROR_PURPOSE;
  }

  return getErrorMessage(error, CONVERSATION_COPY.UPLOAD_ERROR_GENERIC);
}

/** Props for {@link PrivateDocumentUpload}. */
export interface PrivateDocumentUploadProps {
  onSessionExpired: () => void;
  onUploaded?: (storedDocument: StoredDocument) => void;
  isBlocked?: boolean;
}

/**
 * Accessible private file upload section for PDF and XLSX documents stored in chat-api.
 * Preserves the selected file on error, blocks duplicate submits, and never displays internal identifiers.
 */
export function PrivateDocumentUpload({
  onSessionExpired,
  onUploaded,
  isBlocked = false,
}: PrivateDocumentUploadProps) {
  const headingId = useId();
  const purposeSelectId = useId();

  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [purpose, setPurpose] = useState<DocumentPurpose>(DocumentPurpose.STUDY);
  const [isUploading, setIsUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [uploadedDocument, setUploadedDocument] = useState<StoredDocument | null>(null);

  const submittingRef = useRef(false);
  const isMountedRef = useRef(true);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  const handleFileSelect = (file: File | null): void => {
    setSelectedFile(file);
    setUploadError(null);
    setUploadedDocument(null);
  };

  const handlePurposeChange = (event: ChangeEvent<HTMLSelectElement>): void => {
    if (isUploading || isBlocked) {
      return;
    }
    setPurpose(event.target.value as DocumentPurpose);
  };

  const submitUpload = async (): Promise<void> => {
    if (!selectedFile || isUploading || isBlocked || submittingRef.current) {
      return;
    }

    submittingRef.current = true;
    setIsUploading(true);
    setUploadError(null);

    try {
      const stored = await uploadDocument(selectedFile, purpose);
      if (!isMountedRef.current) {
        return;
      }

      setUploadedDocument(stored);
      onUploaded?.(stored);
      setSelectedFile(null);
    } catch (error) {
      if (!isMountedRef.current) {
        return;
      }

      if (error instanceof ChatApiError && error.kind === ChatApiErrorKind.UNAUTHORIZED) {
        setUploadedDocument(null);
        setUploadError(null);
        onSessionExpired();
        return;
      }

      setUploadError(mapUploadErrorMessage(error));
    } finally {
      submittingRef.current = false;
      if (isMountedRef.current) {
        setIsUploading(false);
      }
    }
  };

  const handleSubmit = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    void submitUpload();
  };

  const isInputDisabled = isUploading || isBlocked;

  return (
    <section className="section" aria-labelledby={headingId}>
      <h2 id={headingId} className="section-title">
        {CONVERSATION_COPY.UPLOAD_SECTION_TITLE}
      </h2>
      {uploadError ? <ErrorState message={uploadError} /> : null}

      <form className="form" onSubmit={handleSubmit} aria-busy={isUploading}>
        <FilePicker
          label={CONVERSATION_COPY.UPLOAD_FILE_LABEL}
          accept={ACCEPTED_DOCUMENT_TYPES}
          file={selectedFile}
          onSelect={handleFileSelect}
          disabled={isInputDisabled}
          isBusy={isUploading}
        />

        {selectedFile ? (
          <>
            <div className="field">
              <label className="field-label" htmlFor={purposeSelectId}>
                {CONVERSATION_COPY.UPLOAD_PURPOSE_LABEL}
              </label>
              <select
                id={purposeSelectId}
                className="input"
                value={purpose}
                onChange={handlePurposeChange}
                disabled={isInputDisabled}
              >
                {PURPOSE_OPTIONS.map((option) => (
                  <option key={option.value} value={option.value}>
                    {option.label}
                  </option>
                ))}
              </select>
            </div>
            <button type="submit" className="button button-primary" disabled={isInputDisabled}>
              {isUploading ? CONVERSATION_COPY.UPLOAD_BUTTON_BUSY : CONVERSATION_COPY.UPLOAD_BUTTON}
            </button>
          </>
        ) : null}
      </form>

      {isUploading ? <LoadingState message={CONVERSATION_COPY.UPLOADING} /> : null}

      {uploadedDocument ? (
        <div className="notice document-upload-result" aria-live="polite">
          <strong>{CONVERSATION_COPY.UPLOAD_SUCCESS_TITLE}</strong>
          <p>
            <span>{uploadedDocument.fileName}</span>{' '}
            <span className="helper-text">
              {formatFileSize(uploadedDocument.sizeBytes)}.{' '}
              {CONVERSATION_COPY.UPLOAD_RESULT_EXPIRES_LABEL}{' '}
              {formatExpiration(uploadedDocument.expiresAt)}
            </span>
          </p>
        </div>
      ) : null}
    </section>
  );
}
