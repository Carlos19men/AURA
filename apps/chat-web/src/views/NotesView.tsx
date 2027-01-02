import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router';
import { ChatApiError, ChatApiErrorKind, getNotesImportOptions } from '../api/chat-api-client';
import { NotesImportStatus } from '../api/chat-api.types';
import type { AcademicOptionItem, SubjectOptionItem } from '../api/chat-api.types';
import { ErrorState } from '../components/ErrorState';
import { LoadingState } from '../components/LoadingState';
import { MessageList } from '../components/MessageList';
import { NotesAudioRecordingSection } from '../components/NotesAudioRecordingSection';
import { NotesConsultationForm } from '../components/NotesConsultationForm';
import { NotesImportPanel } from '../components/NotesImportPanel';
import { NotesLinkImportForm } from '../components/NotesLinkImportForm';
import { PrivateDocumentUpload } from '../components/PrivateDocumentUpload';
import { SessionExpiredState } from '../components/SessionExpiredState';
import { SharedMaterialsSection } from '../components/SharedMaterialsSection';
import { StudyGuideSection } from '../components/StudyGuideSection';
import { APP_COPY, CONVERSATION_COPY, NOTES_PAGE_COPY } from '../constants/copy';
import { ROUTES } from '../constants/routes';
import { LoadStatus } from '../hooks/useConversation';
import { useNotionConnection } from '../hooks/useNotionConnection';
import { useWorkspace } from '../hooks/WorkspaceContext';

/** Dedicated view for uploading, importing, and consulting private study notes with citations. */
export function NotesView() {
  const {
    conversation,
    consultDraft,
    setConsultDraft,
    importDocumentId,
    setImportDocumentId,
    importDocumentName,
    setImportDocumentName,
    importSubjectId,
    setImportSubjectId,
    importPeriodId,
    setImportPeriodId,
    importPurpose,
    setImportPurpose,
    effectiveSessionExpired,
    isReady,
    isUploadBlocked,
    loadStatus,
    handleSessionRevalidate,
    handleUploadSessionExpired,
    handleDocumentUploaded,
  } = useWorkspace();

  const notion = useNotionConnection();
  const [subjects, setSubjects] = useState<SubjectOptionItem[]>([]);
  const [periods, setPeriods] = useState<AcademicOptionItem[]>([]);
  const [isLoadingOptions, setIsLoadingOptions] = useState(false);
  const [optionsError, setOptionsError] = useState<string | null>(null);

  const loadImportOptions = useCallback(async (): Promise<void> => {
    setIsLoadingOptions(true);
    setOptionsError(null);
    try {
      const response = await getNotesImportOptions();
      setSubjects(response.subjects);
      setPeriods(response.periods);
    } catch (error) {
      if (error instanceof ChatApiError && error.kind === ChatApiErrorKind.UNAUTHORIZED) {
        handleUploadSessionExpired();
        return;
      }
      setOptionsError(CONVERSATION_COPY.IMPORT_OPTIONS_ERROR);
    } finally {
      setIsLoadingOptions(false);
    }
  }, [handleUploadSessionExpired]);

  useEffect(() => {
    if (!isReady) {
      return;
    }
    void loadImportOptions();
  }, [isReady, loadImportOptions]);

  // Each finished import adds a note the study guide can use.
  const completedImports = conversation.imports.filter(
    (item) => item.status === NotesImportStatus.SUCCEEDED,
  ).length;

  const isSessionExpiredWithConsultDraft =
    effectiveSessionExpired && loadStatus !== LoadStatus.LOADING && consultDraft.length > 0;
  const showConsultationForm = isReady || isSessionExpiredWithConsultDraft;
  const isConsultationBlocked = isUploadBlocked || conversation.isSending;

  return (
    <section className="workspace-view">
      <div className="workspace-view-header">
        <h1 className="heading">{NOTES_PAGE_COPY.TITLE}</h1>
        <p className="chat-subtitle">{NOTES_PAGE_COPY.SUBTITLE}</p>
      </div>

      {loadStatus === LoadStatus.LOADING ? (
        <LoadingState message={APP_COPY.LOADING_MESSAGES} />
      ) : null}

      {effectiveSessionExpired && loadStatus !== LoadStatus.LOADING ? (
        <SessionExpiredState
          message={
            isSessionExpiredWithConsultDraft
              ? CONVERSATION_COPY.SESSION_EXPIRED_SEND
              : CONVERSATION_COPY.SESSION_EXPIRED
          }
          onRetry={handleSessionRevalidate}
        />
      ) : null}

      {loadStatus === LoadStatus.ERROR && !effectiveSessionExpired ? (
        <ErrorState message={CONVERSATION_COPY.LOAD_ERROR} onRetry={conversation.retryLoad} />
      ) : null}

      {isReady ? (
        <>
          <PrivateDocumentUpload
            onSessionExpired={handleUploadSessionExpired}
            onUploaded={handleDocumentUploaded}
            isBlocked={isUploadBlocked}
          />
          <NotesLinkImportForm
            notion={notion}
            onRegistered={({ documentId, fileName }) => {
              setImportDocumentId(documentId);
              setImportDocumentName(fileName);
            }}
            isBlocked={isUploadBlocked}
          />
          <NotesAudioRecordingSection
            onRegistered={({ documentId, fileName }) => {
              setImportDocumentId(documentId);
              setImportDocumentName(fileName);
            }}
            isBlocked={isUploadBlocked}
          />
          <NotesImportPanel
            documentId={importDocumentId}
            documentName={importDocumentName}
            onDocumentIdChange={setImportDocumentId}
            onDocumentNameChange={setImportDocumentName}
            subjectId={importSubjectId}
            onSubjectIdChange={setImportSubjectId}
            periodId={importPeriodId}
            onPeriodIdChange={setImportPeriodId}
            subjects={subjects}
            periods={periods}
            isLoadingOptions={isLoadingOptions}
            optionsError={optionsError}
            onRetryOptions={() => {
              void loadImportOptions();
            }}
            purpose={importPurpose}
            onPurposeChange={setImportPurpose}
            imports={conversation.imports}
            isCreatingImport={conversation.isCreatingImport}
            refreshingImportId={conversation.refreshingImportId}
            importError={conversation.importError}
            isBlocked={isUploadBlocked}
            onCreateImport={conversation.createImport}
            onRefreshImport={conversation.refreshImport}
          />
        </>
      ) : null}

      <SharedMaterialsSection />

      <StudyGuideSection refreshKey={completedImports} notion={notion} />

      {showConsultationForm ? (
        <>
          <NotesConsultationForm
            question={consultDraft}
            onQuestionChange={setConsultDraft}
            onSubmit={conversation.consultNotes}
            isConsulting={conversation.isConsulting}
            isBlocked={isConsultationBlocked}
          />
          {isReady && conversation.isConsulting ? (
            <LoadingState message={CONVERSATION_COPY.CONSULTING} />
          ) : null}
          {isReady && conversation.consultError ? (
            <ErrorState message={conversation.consultError} />
          ) : null}
          {isReady ? (
            <section
              className="notes-consult-result"
              aria-label={CONVERSATION_COPY.CONSULT_RESULT_LABEL}
              aria-live="polite"
            >
              {conversation.lastConsultation ? (
                <MessageList
                  messages={[
                    conversation.lastConsultation.userMessage,
                    conversation.lastConsultation.assistantMessage,
                  ]}
                />
              ) : null}
            </section>
          ) : null}
        </>
      ) : null}

      <div className="actions">
        <Link className="button button-secondary" to={ROUTES.CONVERSATION}>
          {NOTES_PAGE_COPY.BACK_TO_CHAT}
        </Link>
      </div>
    </section>
  );
}
