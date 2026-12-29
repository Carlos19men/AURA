import { useEffect, useId, useRef, useState } from 'react';
import type { ChangeEvent, FormEvent } from 'react';
import { ChatApiError, ChatApiErrorKind, uploadDocument } from '../api/chat-api-client';
import { DocumentErrorCode, DocumentPurpose } from '../api/chat-api.types';
import type { StoredDocument } from '../api/chat-api.types';
import { CONVERSATION_COPY } from '../constants/copy';
import { ErrorState } from './ErrorState';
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

function formatFileSize(bytes: number): string {
  if (bytes < 1024) {
    return `${bytes} B`;
  }
  if (bytes < 1024 * 1024) {
    return `${(bytes / 1024).toFixed(1)} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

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

  return CONVERSATION_COPY.UPLOAD_ERROR_GENERIC;
}

/** Props for {@link PrivateDocumentUpload}. */
export interface PrivateDocumentUploadProps {
  onSessionExpired: () => void;
  onUploaded?: (storedDocument: StoredDocument) => void;
  isBlocked?: boolean;
}

/**
 * Accessible private file upload section for PDF and XLSX documents stored in chat-api.
 * Preserves the selected file on error, blocks duplicate submits, and displays only opaque metadata.
 */
export function PrivateDocumentUpload({
  onSessionExpired,
  onUploaded,
  isBlocked = false,
}: PrivateDocumentUploadProps) {
  const headingId = useId();
  const fileInputId = useId();
  const purposeSelectId = useId();

  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [purpose, setPurpose] = useState<DocumentPurpose>(DocumentPurpose.STUDY);
  const [isUploading, setIsUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [uploadedDocument, setUploadedDocument] = useState<StoredDocument | null>(null);

  const submittingRef = useRef(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const isMountedRef = useRef(true);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  const handleFileChange = (event: ChangeEvent<HTMLInputElement>): void => {
    if (isUploading || isBlocked) {
      return;
    }
    const nextFile = event.target.files?.[0] ?? null;
    setSelectedFile(nextFile);
    setUploadError(null);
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
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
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
  const isSubmitDisabled = !selectedFile || isInputDisabled;

  return (
    <section className="document-upload-section" aria-labelledby={headingId}>
      <h2 id={headingId} className="document-upload-heading">
        {CONVERSATION_COPY.UPLOAD_SECTION_TITLE}
      </h2>
      <p className="helper-text document-upload-description">
        {CONVERSATION_COPY.UPLOAD_SECTION_DESCRIPTION}
      </p>

      {uploadError ? <ErrorState message={uploadError} /> : null}
      {isUploading ? <LoadingState message={CONVERSATION_COPY.UPLOADING} /> : null}

      <form className="document-upload-form" onSubmit={handleSubmit} aria-busy={isUploading}>
        <div className="document-upload-field">
          <label className="message-form-label" htmlFor={fileInputId}>
            {CONVERSATION_COPY.UPLOAD_FILE_LABEL}
          </label>
          <input
            ref={fileInputRef}
            id={fileInputId}
            className="document-upload-file-input"
            type="file"
            accept={ACCEPTED_DOCUMENT_TYPES}
            onChange={handleFileChange}
            disabled={isInputDisabled}
          />
        </div>

        <div className="document-upload-field">
          <label className="message-form-label" htmlFor={purposeSelectId}>
            {CONVERSATION_COPY.UPLOAD_PURPOSE_LABEL}
          </label>
          <select
            id={purposeSelectId}
            className="document-upload-select"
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

        <div>
          <button type="submit" className="button button-secondary" disabled={isSubmitDisabled}>
            {isUploading ? CONVERSATION_COPY.UPLOAD_BUTTON_BUSY : CONVERSATION_COPY.UPLOAD_BUTTON}
          </button>
        </div>
      </form>

      {uploadedDocument ? (
        <div className="document-upload-result" aria-live="polite">
          <p className="document-upload-result-title">{CONVERSATION_COPY.UPLOAD_SUCCESS_TITLE}</p>
          <dl className="document-upload-meta-list">
            <div className="document-upload-meta-row">
              <dt>{CONVERSATION_COPY.UPLOAD_RESULT_ID_LABEL}</dt>
              <dd className="document-upload-id">{uploadedDocument.documentId}</dd>
            </div>
            <div className="document-upload-meta-row">
              <dt>{CONVERSATION_COPY.UPLOAD_RESULT_NAME_LABEL}</dt>
              <dd>{uploadedDocument.fileName}</dd>
            </div>
            <div className="document-upload-meta-row">
              <dt>{CONVERSATION_COPY.UPLOAD_RESULT_SIZE_LABEL}</dt>
              <dd>{formatFileSize(uploadedDocument.sizeBytes)}</dd>
            </div>
            <div className="document-upload-meta-row">
              <dt>{CONVERSATION_COPY.UPLOAD_RESULT_EXPIRES_LABEL}</dt>
              <dd>{formatExpiration(uploadedDocument.expiresAt)}</dd>
            </div>
          </dl>
        </div>
      ) : null}
    </section>
  );
}
