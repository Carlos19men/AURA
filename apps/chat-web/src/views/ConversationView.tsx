import { useState } from 'react';
import { Link } from 'react-router';
import { ErrorState } from '../components/ErrorState';
import { LoadingState } from '../components/LoadingState';
import { MessageForm } from '../components/MessageForm';
import { MessageList } from '../components/MessageList';
import { PageLayout } from '../components/PageLayout';
import { PrivateDocumentUpload } from '../components/PrivateDocumentUpload';
import { SessionExpiredState } from '../components/SessionExpiredState';
import { APP_COPY, CONVERSATION_COPY } from '../constants/copy';
import { ROUTES } from '../constants/routes';
import { LoadStatus, useConversation } from '../hooks/useConversation';

/** Conversation view connected to the authenticated user's persisted chat-api history. */
export function ConversationView() {
  const [draft, setDraft] = useState('');
  const {
    loadStatus,
    messages,
    sessionExpired,
    isSending,
    isReconciling,
    needsReconciliation,
    sendError,
    consultError,
    importError,
    retryLoad,
    sendMessage,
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

        <div className="actions">
          <Link className="button button-secondary" to={ROUTES.ACCESS}>
            {CONVERSATION_COPY.BACK_TO_ACCESS}
          </Link>
        </div>
      </section>
    </PageLayout>
  );
}
