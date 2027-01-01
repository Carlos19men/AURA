import { useEffect, useId, useRef, useState } from 'react';
import type { ChangeEvent, FormEvent } from 'react';
import { DocumentPurpose, NotesImportStatus } from '../api/chat-api.types';
import type {
  AcademicOptionItem, SubjectOptionItem,
  ImportReference,
  NotesImportInput,
  NotesImportPurpose,
} from '../api/chat-api.types';
import { CONVERSATION_COPY } from '../constants/copy';
import { ErrorState } from './ErrorState';
import { LoadingState } from './LoadingState';
import { MaterialShareControl } from './MaterialShareControl';

/** Interval in milliseconds between automatic status polls for pending imports. */
export const IMPORT_STATUS_POLL_INTERVAL_MS = 3_000;

function isPendingImportStatus(status: NotesImportStatus): boolean {
  return status === NotesImportStatus.QUEUED || status === NotesImportStatus.PROCESSING;
}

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

const IMPORT_FAILURE_COPY_BY_CODE: Record<string, string> = {
  PDF_CORRUPT: CONVERSATION_COPY.IMPORT_FAILURE_CORRUPTED,
  XLSX_CORRUPT: CONVERSATION_COPY.IMPORT_FAILURE_CORRUPTED,
  CORRUPTED_DOCUMENT: CONVERSATION_COPY.IMPORT_FAILURE_CORRUPTED,
  PDF_ENCRYPTED: CONVERSATION_COPY.IMPORT_FAILURE_PROTECTED,
  XLSX_ENCRYPTED: CONVERSATION_COPY.IMPORT_FAILURE_PROTECTED,
  DOCUMENT_PROTECTED: CONVERSATION_COPY.IMPORT_FAILURE_PROTECTED,
  PDF_OCR_REQUIRED: CONVERSATION_COPY.IMPORT_FAILURE_OCR_REQUIRED,
  PDF_NO_TEXT_CONTENT: CONVERSATION_COPY.IMPORT_FAILURE_NO_CONTENT,
  PDF_INSUFFICIENT_CONTENT: CONVERSATION_COPY.IMPORT_FAILURE_NO_CONTENT,
  XLSX_NO_CONTENT: CONVERSATION_COPY.IMPORT_FAILURE_NO_CONTENT,
  NORMALIZATION_INSUFFICIENT_CONTENT: CONVERSATION_COPY.IMPORT_FAILURE_NO_CONTENT,
  NORMALIZATION_NO_BLOCKS: CONVERSATION_COPY.IMPORT_FAILURE_NO_CONTENT,
  PDF_PAGE_LIMIT_EXCEEDED: CONVERSATION_COPY.IMPORT_FAILURE_LIMIT_EXCEEDED,
  XLSX_SHEET_LIMIT_EXCEEDED: CONVERSATION_COPY.IMPORT_FAILURE_LIMIT_EXCEEDED,
  XLSX_LEGACY_XLS_NOT_SUPPORTED: CONVERSATION_COPY.IMPORT_FAILURE_UNSUPPORTED_FORMAT,
  LEGACY_XLS_NOT_SUPPORTED: CONVERSATION_COPY.IMPORT_FAILURE_UNSUPPORTED_FORMAT,
  XLSX_MACROS_NOT_ALLOWED: CONVERSATION_COPY.IMPORT_FAILURE_UNSUPPORTED_FORMAT,
  MACROS_NOT_ALLOWED: CONVERSATION_COPY.IMPORT_FAILURE_UNSUPPORTED_FORMAT,
  NORMALIZATION_UNSUPPORTED_SOURCE: CONVERSATION_COPY.IMPORT_FAILURE_UNSUPPORTED_FORMAT,
  PDF_DOCUMENT_UNAVAILABLE: CONVERSATION_COPY.IMPORT_FAILURE_DOCUMENT_UNAVAILABLE,
  XLSX_DOCUMENT_UNAVAILABLE: CONVERSATION_COPY.IMPORT_FAILURE_DOCUMENT_UNAVAILABLE,
  PROCESSING_DEADLINE_EXCEEDED: CONVERSATION_COPY.IMPORT_FAILURE_TIMEOUT,
  IMPORT_INTERRUPTED_BY_RESTART: CONVERSATION_COPY.IMPORT_FAILURE_INTERRUPTED,
  PDF_EXTRACTION_FAILED: CONVERSATION_COPY.IMPORT_FAILURE_GENERIC,
  XLSX_EXTRACTION_FAILED: CONVERSATION_COPY.IMPORT_FAILURE_GENERIC,
  NORMALIZATION_FAILED: CONVERSATION_COPY.IMPORT_FAILURE_GENERIC,
  NORMALIZATION_SOURCE_FAILED: CONVERSATION_COPY.IMPORT_FAILURE_GENERIC,
  IMPORT_PROCESSING_FAILED: CONVERSATION_COPY.IMPORT_FAILURE_GENERIC,
};

/**
 * Returns a plain-Spanish explanation for a failed SyncNotes import, or `null` when
 * the import is not in the failed state.
 */
export function getImportFailureReason(
  item: Pick<ImportReference, 'status' | 'errorCode' | 'errorMessage'>,
): string | null {
  if (item.status !== NotesImportStatus.FAILED) {
    return null;
  }

  const normalizedCode = item.errorCode?.trim();
  if (normalizedCode && Object.hasOwn(IMPORT_FAILURE_COPY_BY_CODE, normalizedCode)) {
    return IMPORT_FAILURE_COPY_BY_CODE[normalizedCode];
  }

  const fallbackMessage = item.errorMessage?.trim();
  if (fallbackMessage) {
    return fallbackMessage;
  }

  return CONVERSATION_COPY.IMPORT_FAILURE_GENERIC;
}

/** Props for {@link NotesImportPanel}. */
export interface NotesImportPanelProps {
  documentId: string;
  documentName?: string;
  onDocumentIdChange: (nextDocumentId: string) => void;
  onDocumentNameChange?: (nextDocumentName: string) => void;
  subjectId: string;
  onSubjectIdChange: (nextSubjectId: string) => void;
  periodId: string;
  onPeriodIdChange: (nextPeriodId: string) => void;
  subjects: SubjectOptionItem[];
  periods: AcademicOptionItem[];
  isLoadingOptions?: boolean;
  optionsError?: string | null;
  onRetryOptions?: () => void;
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
  documentName = '',
  onDocumentIdChange,
  onDocumentNameChange,
  subjectId,
  onSubjectIdChange,
  periodId,
  onPeriodIdChange,
  subjects,
  periods,
  isLoadingOptions = false,
  optionsError = null,
  onRetryOptions,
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
  const subjectSelectId = useId();
  const periodSelectId = useId();
  const purposeSelectId = useId();
  const nrcInputId = useId();
  const teacherInputId = useId();
  const termCutSelectId = useId();
  const topicInputId = useId();
  const listHeadingId = useId();
  const [nrc, setNrc] = useState('');
  const [teacherName, setTeacherName] = useState('');
  const [termCut, setTermCut] = useState('');
  const [topic, setTopic] = useState('');
  const [showClassification, setShowClassification] = useState(false);
  const submittingRef = useRef(false);
  const isPollingRef = useRef(false);
  const pollCursorRef = useRef(0);
  const pendingImportIds = imports
    .filter((item) => isPendingImportStatus(item.status))
    .map((item) => item.importId);
  const hasPendingImports = pendingImportIds.length > 0;
  const pendingImportIdsRef = useRef<string[]>(pendingImportIds);
  const refreshingImportIdRef = useRef<string | null>(refreshingImportId);
  const onRefreshImportRef = useRef(onRefreshImport);

  pendingImportIdsRef.current = pendingImportIds;
  refreshingImportIdRef.current = refreshingImportId;
  onRefreshImportRef.current = onRefreshImport;

  useEffect(() => {
    if (!hasPendingImports || isBlocked) {
      return;
    }

    const intervalId = window.setInterval(() => {
      const pendingIds = pendingImportIdsRef.current;
      const isBusy = isPollingRef.current || refreshingImportIdRef.current !== null;
      if (pendingIds.length === 0 || isBusy) {
        return;
      }

      const index = pollCursorRef.current % pendingIds.length;
      pollCursorRef.current = index + 1;
      isPollingRef.current = true;
      void onRefreshImportRef.current(pendingIds[index]).finally(() => {
        isPollingRef.current = false;
      });
    }, IMPORT_STATUS_POLL_INTERVAL_MS);

    return () => {
      window.clearInterval(intervalId);
    };
  }, [hasPendingImports, isBlocked]);

  const handleSubjectChange = (event: ChangeEvent<HTMLSelectElement>): void => {
    if (isCreatingImport || isBlocked) {
      return;
    }
    onSubjectIdChange(event.target.value);
    const chosen = subjects.find((subject) => subject.id === event.target.value);
    if (chosen) {
      onPeriodIdChange(chosen.periodId);
    }
  };

  const handlePeriodChange = (event: ChangeEvent<HTMLSelectElement>): void => {
    if (isCreatingImport || isBlocked) {
      return;
    }
    onPeriodIdChange(event.target.value);
    const isStillOffered = subjects.some(
      (subject) => subject.id === subjectId && subject.periodId === event.target.value,
    );
    if (!isStillOffered) {
      onSubjectIdChange('');
    }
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
      const trimmedNrc = nrc.trim();
      const trimmedTeacher = teacherName.trim();
      const trimmedTopic = topic.trim();
      const parsedTermCut = termCut ? Number(termCut) : undefined;
      const succeeded = await onCreateImport({
        documentId: trimmedDoc,
        subjectId: trimmedSubject,
        periodId: trimmedPeriod,
        purpose,
        ...(trimmedNrc ? { nrc: trimmedNrc } : {}),
        ...(trimmedTeacher ? { teacherName: trimmedTeacher } : {}),
        ...(parsedTermCut !== undefined ? { termCut: parsedTermCut } : {}),
        ...(trimmedTopic ? { topic: trimmedTopic } : {}),
      });
      if (succeeded) {
        onDocumentIdChange('');
        onDocumentNameChange?.('');
        setNrc('');
        setTeacherName('');
        setTermCut('');
        setTopic('');
      }
    } finally {
      submittingRef.current = false;
    }
  };

  const handleSubmit = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault();
    void submitImport();
  };

  const visibleSubjects = periodId
    ? subjects.filter((subject) => subject.periodId === periodId)
    : subjects;
  const hasOptions = subjects.length > 0 && periods.length > 0;
  const isOptionsEmpty = !isLoadingOptions && !optionsError && !hasOptions;
  const isFormDisabled = isCreatingImport || isBlocked;
  const isSelectDisabled = isFormDisabled || isLoadingOptions || Boolean(optionsError) || !hasOptions;
  const isSubmitDisabled =
    isFormDisabled ||
    isLoadingOptions ||
    Boolean(optionsError) ||
    !hasOptions ||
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
      {isLoadingOptions ? <LoadingState message={CONVERSATION_COPY.IMPORT_OPTIONS_LOADING} /> : null}
      {optionsError ? (
        <ErrorState message={optionsError} onRetry={onRetryOptions} />
      ) : null}
      {isOptionsEmpty ? <p className="helper-text">{CONVERSATION_COPY.IMPORT_OPTIONS_EMPTY}</p> : null}
      {isCreatingImport ? <LoadingState message={CONVERSATION_COPY.IMPORT_CREATING} /> : null}
      {refreshingImportId !== null ? (
        <LoadingState message={CONVERSATION_COPY.IMPORT_REFRESHING} />
      ) : null}

      <form className="notes-import-form" onSubmit={handleSubmit} aria-busy={isCreatingImport}>
        <div className="document-upload-field">
          <span className="message-form-label">
            {CONVERSATION_COPY.IMPORT_SELECTED_DOCUMENT_LABEL}
          </span>
          <p className="helper-text">
            {documentId.trim().length > 0
              ? documentName.trim() || CONVERSATION_COPY.IMPORT_SELECTED_DOCUMENT_LABEL
              : CONVERSATION_COPY.IMPORT_NO_DOCUMENT_SELECTED}
          </p>
        </div>

        <div className="notes-import-grid">
          <div className="document-upload-field">
            <label className="message-form-label" htmlFor={subjectSelectId}>
              {CONVERSATION_COPY.IMPORT_SUBJECT_ID_LABEL}
            </label>
            <select
              id={subjectSelectId}
              className="document-upload-select"
              value={subjectId}
              onChange={handleSubjectChange}
              disabled={isSelectDisabled}
            >
              <option value="">{CONVERSATION_COPY.IMPORT_SUBJECT_PLACEHOLDER}</option>
              {visibleSubjects.map((subject) => (
                <option key={subject.id} value={subject.id}>
                  {subject.label}
                </option>
              ))}
            </select>
          </div>

          <div className="document-upload-field">
            <label className="message-form-label" htmlFor={periodSelectId}>
              {CONVERSATION_COPY.IMPORT_PERIOD_ID_LABEL}
            </label>
            <select
              id={periodSelectId}
              className="document-upload-select"
              value={periodId}
              onChange={handlePeriodChange}
              disabled={isSelectDisabled}
            >
              <option value="">{CONVERSATION_COPY.IMPORT_PERIOD_PLACEHOLDER}</option>
              {periods.map((period) => (
                <option key={period.id} value={period.id}>
                  {period.label}
                </option>
              ))}
            </select>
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

        <button
          type="button"
          className="button button-secondary"
          aria-expanded={showClassification}
          onClick={() => setShowClassification((prev) => !prev)}
          disabled={isFormDisabled}
        >
          {`${CONVERSATION_COPY.IMPORT_NRC_LABEL} · ${CONVERSATION_COPY.IMPORT_TEACHER_LABEL} · ${CONVERSATION_COPY.IMPORT_TERM_CUT_LABEL} · ${CONVERSATION_COPY.IMPORT_TOPIC_LABEL}`}
        </button>

        {showClassification ? (
          <div className="notes-import-grid">
            <div className="document-upload-field">
              <label className="message-form-label" htmlFor={nrcInputId}>
                {CONVERSATION_COPY.IMPORT_NRC_LABEL}
              </label>
              <input
                id={nrcInputId}
                className="message-input"
                type="text"
                value={nrc}
                onChange={(event) => setNrc(event.target.value)}
                disabled={isFormDisabled}
              />
            </div>
            <div className="document-upload-field">
              <label className="message-form-label" htmlFor={teacherInputId}>
                {CONVERSATION_COPY.IMPORT_TEACHER_LABEL}
              </label>
              <input
                id={teacherInputId}
                className="message-input"
                type="text"
                value={teacherName}
                onChange={(event) => setTeacherName(event.target.value)}
                disabled={isFormDisabled}
              />
            </div>
            <div className="document-upload-field">
              <label className="message-form-label" htmlFor={termCutSelectId}>
                {CONVERSATION_COPY.IMPORT_TERM_CUT_LABEL}
              </label>
              <select
                id={termCutSelectId}
                className="document-upload-select"
                value={termCut}
                onChange={(event) => setTermCut(event.target.value)}
                disabled={isFormDisabled}
              >
                <option value="">{CONVERSATION_COPY.IMPORT_TERM_CUT_PLACEHOLDER}</option>
                <option value="1">1</option>
                <option value="2">2</option>
                <option value="3">3</option>
                <option value="4">4</option>
              </select>
            </div>
            <div className="document-upload-field">
              <label className="message-form-label" htmlFor={topicInputId}>
                {CONVERSATION_COPY.IMPORT_TOPIC_LABEL}
              </label>
              <input
                id={topicInputId}
                className="message-input"
                type="text"
                value={topic}
                onChange={(event) => setTopic(event.target.value)}
                disabled={isFormDisabled}
              />
            </div>
          </div>
        ) : null}

        <div>
          <button type="submit" className="button button-primary" disabled={isSubmitDisabled}>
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
              const failureReason = getImportFailureReason(item);

              return (
                <li key={item.importId} className="import-item">
                  <div className="import-item-header">
                    <span className="import-document-name">{item.documentName}</span>
                    <span className={`import-status-badge ${statusClassName}`}>{statusLabel}</span>
                  </div>

                  {failureReason ? (
                    <p className="import-error-detail">
                      {CONVERSATION_COPY.IMPORT_ERROR_DETAIL_LABEL}: {failureReason}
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
                    {item.status === NotesImportStatus.SUCCEEDED && item.materialId ? (
                      <MaterialShareControl materialId={item.materialId} />
                    ) : null}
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
