import { useId, useRef } from 'react';
import type { ChangeEvent, FormEvent } from 'react';
import { DocumentPurpose, NotesImportStatus } from '../api/chat-api.types';
import type { ImportReference, NotesImportInput, NotesImportPurpose } from '../api/chat-api.types';
import { CONVERSATION_COPY } from '../constants/copy';
import { ErrorState } from './ErrorState';
import { LoadingState } from './LoadingState';

const IMPORT_PURPOSE_OPTIONS: ReadonlyArray<{ value: NotesImportPurpose; label: string }> = [
  { value: DocumentPurpose.STUDY, label: CONVERSATION_COPY.UPLOAD_PURPOSE_STUDY },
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

const STATUS_LABEL_BY_VALUE: Record<NotesImportStatus, string> = {
  [NotesImportStatus.QUEUED]: CONVERSATION_COPY.IMPORT_STATUS_QUEUED,
  [NotesImportStatus.PROCESSING]: CONVERSATION_COPY.IMPORT_STATUS_PROCESSING,
  [NotesImportStatus.SUCCEEDED]: CONVERSATION_COPY.IMPORT_STATUS_SUCCEEDED,
  [NotesImportStatus.FAILED]: CONVERSATION_COPY.IMPORT_STATUS_FAILED,
};

const STATUS_CLASS_BY_VALUE: Record<NotesImportStatus, string> = {
  [NotesImportStatus.QUEUED]: 'import-status-queued',
  [NotesImportStatus.PROCESSING]: 'import-status-processing',
  [NotesImportStatus.SUCCEEDED]: 'import-status-succeeded',
  [NotesImportStatus.FAILED]: 'import-status-failed',
};

/** Props for {@link NotesImportPanel}. */
export interface NotesImportPanelProps {
  documentId: string;
  onDocumentIdChange: (nextDocumentId: string) => void;
  subjectId: string;
  onSubjectIdChange: (nextSubjectId: string) => void;
  periodId: string;
  onPeriodIdChange: (nextPeriodId: string) => void;
  purpose: NotesImportPurpose;
  onPurposeChange: (nextPurpose: NotesImportPurpose) => void;
  imports: ImportReference[];
  isCreatingImport: boolean;
  refreshingImportId: string | null;
  importError: string | null;
  isBlocked?: boolean;
  onCreateImport: (input: NotesImportInput) => Promise<boolean>;
  onRefreshImport: (importId: string) => Promise<boolean>;
}

/**
 * Accessible panel for registering SyncNotes asynchronous material imports from private
 * platform documents and polling their persisted status without re-importing.
 */
export function NotesImportPanel({
  documentId,
  onDocumentIdChange,
  subjectId,
  onSubjectIdChange,
  periodId,
  onPeriodIdChange,
  purpose,
  onPurposeChange,
  imports,
  isCreatingImport,
  refreshingImportId,
  importError,
  isBlocked = false,
  onCreateImport,
  onRefreshImport,
}: NotesImportPanelProps) {
  const headingId = useId();
  const documentIdInputId = useId();
  const subjectIdInputId = useId();
  const periodIdInputId = useId();
  const purposeSelectId = useId();
  const listHeadingId = useId();
  const submittingRef = useRef(false);

  const handleDocumentIdChange = (event: ChangeEvent<HTMLInputElement>): void => {
    if (isCreatingImport || isBlocked) {
      return;
    }
    onDocumentIdChange(event.target.value);
  };

  const handleSubjectIdChange = (event: ChangeEvent<HTMLInputElement>): void => {
    if (isCreatingImport || isBlocked) {
      return;
    }
    onSubjectIdChange(event.target.value);
  };

  const handlePeriodIdChange = (event: ChangeEvent<HTMLInputElement>): void => {
    if (isCreatingImport || isBlocked) {
      return;
    }
    onPeriodIdChange(event.target.value);
  };

  const handlePurposeChange = (event: ChangeEvent<HTMLSelectElement>): void => {
    if (isCreatingImport || isBlocked) {
      return;
    }
    onPurposeChange(event.target.value as NotesImportPurpose);
  };

  const submitImport = async (): Promise<void> => {
    const trimmedDoc = documentId.trim();
    const trimmedSubject = subjectId.trim();
    const trimmedPeriod = periodId.trim();
    if (
      !trimmedDoc ||
      !trimmedSubject ||
      !trimmedPeriod ||
      isCreatingImport ||
      isBlocked ||
      submittingRef.current
    ) {
      return;
    }

    submittingRef.current = true;
    try {
      const succeeded = await onCreateImport({
        documentId: trimmedDoc,
        subjectId: trimmedSubject,
        periodId: trimmedPeriod,
        purpose,
      });
      if (succeeded) {
        onDocumentIdChange('');
      }
    } finally {
      submittingRef.current = false;
    }
  };

  const handleSubmit = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    void submitImport();
  };

  const isFormDisabled = isCreatingImport || isBlocked;
  const isSubmitDisabled =
    isFormDisabled ||
    documentId.trim().length === 0 ||
    subjectId.trim().length === 0 ||
    periodId.trim().length === 0;

  return (
    <section className="notes-import-section" aria-labelledby={headingId}>
      <h2 id={headingId} className="notes-import-heading">
        {CONVERSATION_COPY.IMPORT_SECTION_TITLE}
      </h2>
      <p className="helper-text notes-import-description">
        {CONVERSATION_COPY.IMPORT_SECTION_DESCRIPTION}
      </p>

      {importError ? <ErrorState message={importError} /> : null}
      {isCreatingImport ? <LoadingState message={CONVERSATION_COPY.IMPORT_CREATING} /> : null}
      {refreshingImportId !== null ? (
        <LoadingState message={CONVERSATION_COPY.IMPORT_REFRESHING} />
      ) : null}

      <form className="notes-import-form" onSubmit={handleSubmit} aria-busy={isCreatingImport}>
        <div className="document-upload-field">
          <label className="message-form-label" htmlFor={documentIdInputId}>
            {CONVERSATION_COPY.IMPORT_DOCUMENT_ID_LABEL}
          </label>
          <input
            id={documentIdInputId}
            className="message-input"
            type="text"
            value={documentId}
            onChange={handleDocumentIdChange}
            placeholder={CONVERSATION_COPY.IMPORT_DOCUMENT_ID_PLACEHOLDER}
            readOnly={isFormDisabled}
          />
        </div>

        <div className="notes-import-grid">
          <div className="document-upload-field">
            <label className="message-form-label" htmlFor={subjectIdInputId}>
              {CONVERSATION_COPY.IMPORT_SUBJECT_ID_LABEL}
            </label>
            <input
              id={subjectIdInputId}
              className="message-input"
              type="text"
              value={subjectId}
              onChange={handleSubjectIdChange}
              placeholder={CONVERSATION_COPY.IMPORT_SUBJECT_ID_PLACEHOLDER}
              readOnly={isFormDisabled}
            />
          </div>

          <div className="document-upload-field">
            <label className="message-form-label" htmlFor={periodIdInputId}>
              {CONVERSATION_COPY.IMPORT_PERIOD_ID_LABEL}
            </label>
            <input
              id={periodIdInputId}
              className="message-input"
              type="text"
              value={periodId}
              onChange={handlePeriodIdChange}
              placeholder={CONVERSATION_COPY.IMPORT_PERIOD_ID_PLACEHOLDER}
              readOnly={isFormDisabled}
            />
          </div>
        </div>

        <div className="document-upload-field">
          <label className="message-form-label" htmlFor={purposeSelectId}>
            {CONVERSATION_COPY.IMPORT_PURPOSE_LABEL}
          </label>
          <select
            id={purposeSelectId}
            className="document-upload-select"
            value={purpose}
            onChange={handlePurposeChange}
            disabled={isFormDisabled}
          >
            {IMPORT_PURPOSE_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </div>

        <div>
          <button type="submit" className="button button-secondary" disabled={isSubmitDisabled}>
            {isCreatingImport
              ? CONVERSATION_COPY.IMPORT_BUTTON_BUSY
              : CONVERSATION_COPY.IMPORT_BUTTON}
          </button>
        </div>
      </form>

      <div className="notes-import-list-container">
        <h3 id={listHeadingId} className="notes-import-list-heading">
          {CONVERSATION_COPY.IMPORT_LIST_HEADING}
        </h3>

        {imports.length === 0 ? (
          <p className="helper-text">{CONVERSATION_COPY.IMPORT_LIST_EMPTY}</p>
        ) : (
          <ul className="import-list" aria-labelledby={listHeadingId}>
            {imports.map((item) => {
              const isRefreshingThis = refreshingImportId === item.importId;
              const isRefreshDisabled = refreshingImportId !== null || isBlocked;
              const statusLabel = STATUS_LABEL_BY_VALUE[item.status] ?? item.status;
              const statusClassName = STATUS_CLASS_BY_VALUE[item.status] ?? '';

              return (
                <li key={item.importId} className="import-item">
                  <div className="import-item-header">
                    <span className="import-document-name">{item.documentName}</span>
                    <span className={`import-status-badge ${statusClassName}`}>{statusLabel}</span>
                  </div>

                  <dl className="document-upload-meta-list">
                    <div className="document-upload-meta-row">
                      <dt>{CONVERSATION_COPY.IMPORT_OPERATION_LABEL}</dt>
                      <dd className="document-upload-id">{item.operationId}</dd>
                    </div>
                    {item.materialId ? (
                      <div className="document-upload-meta-row">
                        <dt>{CONVERSATION_COPY.IMPORT_MATERIAL_LABEL}</dt>
                        <dd className="document-upload-id">{item.materialId}</dd>
                      </div>
                    ) : null}
                  </dl>

                  {item.status === NotesImportStatus.FAILED && item.errorMessage ? (
                    <p className="import-error-detail">
                      {CONVERSATION_COPY.IMPORT_ERROR_DETAIL_LABEL}: {item.errorMessage}
                    </p>
                  ) : null}

                  <div className="import-item-actions">
                    <button
                      type="button"
                      className="button button-secondary"
                      disabled={isRefreshDisabled}
                      onClick={() => {
                        void onRefreshImport(item.importId);
                      }}
                    >
                      {isRefreshingThis
                        ? CONVERSATION_COPY.IMPORT_REFRESH_BUTTON_BUSY
                        : CONVERSATION_COPY.IMPORT_REFRESH_BUTTON}
                    </button>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </section>
  );
}
