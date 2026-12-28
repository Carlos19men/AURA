import { useState } from 'react';
import { Link } from 'react-router';
import { DocumentPurpose, NOTES_IMPORT_PURPOSES } from '../api/chat-api.types';
import type { NotesImportPurpose, StoredDocument } from '../api/chat-api.types';
import { AcademicResourcesPanel } from '../components/AcademicResourcesPanel';
import { ErrorState } from '../components/ErrorState';
import { LoadingState } from '../components/LoadingState';
import { MessageForm } from '../components/MessageForm';
import { MessageList } from '../components/MessageList';
import { NotesConsultationForm } from '../components/NotesConsultationForm';
import { NotesImportPanel } from '../components/NotesImportPanel';
import { PageLayout } from '../components/PageLayout';
import { PrivateDocumentUpload } from '../components/PrivateDocumentUpload';
import { SessionExpiredState } from '../components/SessionExpiredState';
import { APP_COPY, CONVERSATION_COPY } from '../constants/copy';
import { ROUTES } from '../constants/routes';
import { LoadStatus, useConversation } from '../hooks/useConversation';

function isNotesImportPurpose(value: string): value is NotesImportPurpose {
  return (NOTES_IMPORT_PURPOSES as readonly string[]).includes(value);
}

/** Conversation view connected to the authenticated user's persisted chat-api history. */
export function ConversationView() {
  const [draft, setDraft] = useState('');
  const [consultDraft, setConsultDraft] = useState('');
  const [importDocumentId, setImportDocumentId] = useState('');
  const [importSubjectId, setImportSubjectId] = useState('');
  const [importPeriodId, setImportPeriodId] = useState('');
  const [importPurpose, setImportPurpose] = useState<NotesImportPurpose>(DocumentPurpose.STUDY);
  const [uploadSessionExpired, setUploadSessionExpired] = useState(false);
  const {
    loadStatus,
    messages,
    imports,
    sessionExpired,
    isSending,
    isConsulting,
    isCreatingImport,
    refreshingImportId,
    isReconciling,
    needsReconciliation,
    sendError,
    consultError,
    importError,
    retryLoad,
    sendMessage,
    consultNotes,
    createImport,
    refreshImport,
    reconcilePendingSend,
  } = useConversation();

  const handleReconcile = (): void => {
    void reconcilePendingSend().then((wasPersisted) => {
      if (wasPersisted) {
        setDraft('');
      }
    });
  };

  const handleSessionRevalidate = (): void => {
    setDraft('');
    setConsultDraft('');
    setImportDocumentId('');
    setImportSubjectId('');
    setImportPeriodId('');
    setImportPurpose(DocumentPurpose.STUDY);
    setUploadSessionExpired(false);
    retryLoad();
  };

  const handleUploadSessionExpired = (): void => {
    setUploadSessionExpired(true);
  };

  const handleDocumentUploaded = (storedDocument: StoredDocument): void => {
    setImportDocumentId(storedDocument.documentId);
    if (isNotesImportPurpose(storedDocument.purpose)) {
      setImportPurpose(storedDocument.purpose);
    }
  };

  const effectiveSessionExpired = sessionExpired || uploadSessionExpired;
  const isSessionExpiredWithAnyDraft =
    effectiveSessionExpired && (draft.length > 0 || consultDraft.length > 0);
  const isReady = loadStatus === LoadStatus.READY && !effectiveSessionExpired;
  const showComposer = isReady || (effectiveSessionExpired && draft.length > 0);
  const showNotesConsultForm = isReady || (effectiveSessionExpired && consultDraft.length > 0);
  const isComposerBlocked =
    effectiveSessionExpired || needsReconciliation || isReconciling || isConsulting;
  const isConsultBlocked =
    effectiveSessionExpired || needsReconciliation || isReconciling || isSending;
  const isUploadBlocked = effectiveSessionExpired || needsReconciliation || isReconciling;

  return (
    <PageLayout>
      <section className="card">
        <h1 className="heading">{CONVERSATION_COPY.TITLE}</h1>

        {loadStatus === LoadStatus.LOADING ? (
          <LoadingState message={APP_COPY.LOADING_MESSAGES} />
        ) : null}

        {effectiveSessionExpired && loadStatus !== LoadStatus.LOADING ? (
          <SessionExpiredState
            message={
              isSessionExpiredWithAnyDraft
                ? CONVERSATION_COPY.SESSION_EXPIRED_SEND
                : CONVERSATION_COPY.SESSION_EXPIRED
            }
            onRetry={handleSessionRevalidate}
          />
        ) : null}

        {loadStatus === LoadStatus.ERROR && !effectiveSessionExpired ? (
          <ErrorState message={CONVERSATION_COPY.LOAD_ERROR} onRetry={retryLoad} />
        ) : null}

        {isReady ? <MessageList messages={messages} /> : null}

        {isReady && sendError ? (
          <ErrorState
            message={sendError}
            onRetry={needsReconciliation ? handleReconcile : undefined}
            retryLabel={needsReconciliation ? CONVERSATION_COPY.CHECK_HISTORY_BUTTON : undefined}
          />
        ) : null}

        {isReady && isSending ? <LoadingState message={CONVERSATION_COPY.SENDING} /> : null}

        {isReady && isReconciling ? <LoadingState message={CONVERSATION_COPY.RECONCILING} /> : null}

        {showComposer ? (
          <MessageForm
            draft={draft}
            onDraftChange={setDraft}
            onSubmit={sendMessage}
            isSending={isSending}
            isBlocked={isComposerBlocked}
          />
        ) : null}

        {isReady && consultError ? <ErrorState message={consultError} /> : null}

        {isReady && isConsulting ? <LoadingState message={CONVERSATION_COPY.CONSULTING} /> : null}

        {showNotesConsultForm ? (
          <NotesConsultationForm
            question={consultDraft}
            onQuestionChange={setConsultDraft}
            onSubmit={consultNotes}
            isConsulting={isConsulting}
            isBlocked={isConsultBlocked}
          />
        ) : null}

        {isReady ? (
          <PrivateDocumentUpload
            onSessionExpired={handleUploadSessionExpired}
            onUploaded={handleDocumentUploaded}
            isBlocked={isUploadBlocked}
          />
        ) : null}

        {isReady ? (
          <NotesImportPanel
            documentId={importDocumentId}
            onDocumentIdChange={setImportDocumentId}
            subjectId={importSubjectId}
            onSubjectIdChange={setImportSubjectId}
            periodId={importPeriodId}
            onPeriodIdChange={setImportPeriodId}
            purpose={importPurpose}
            onPurposeChange={setImportPurpose}
            imports={imports}
            isCreatingImport={isCreatingImport}
            refreshingImportId={refreshingImportId}
            importError={importError}
            isBlocked={isUploadBlocked}
            onCreateImport={createImport}
            onRefreshImport={refreshImport}
          />
        ) : null}

        {isReady ? (
          <AcademicResourcesPanel
            onSessionExpired={handleUploadSessionExpired}
            isBlocked={isUploadBlocked}
          />
        ) : null}

        <div className="actions">
          <Link className="button button-secondary" to={ROUTES.ACCESS}>
            {CONVERSATION_COPY.BACK_TO_ACCESS}
          </Link>
        </div>
      </section>
    </PageLayout>
  );
}
