import { Link } from 'react-router';
import { AcademicResourcesPanel } from '../components/AcademicResourcesPanel';
import { ErrorState } from '../components/ErrorState';
import { LoadingState } from '../components/LoadingState';
import { MessageForm } from '../components/MessageForm';
import { MessageList } from '../components/MessageList';
import { NotesConsultationForm } from '../components/NotesConsultationForm';
import { SessionExpiredState } from '../components/SessionExpiredState';
import {
  APP_COPY,
  CONVERSATION_COPY,
  CONVERSATION_HEADER_COPY,
} from '../constants/copy';
import { ROUTES } from '../constants/routes';
import { LoadStatus } from '../hooks/useConversation';
import { useWorkspace } from '../hooks/WorkspaceContext';

/** Conversation view connected to the authenticated user's persisted chat-api history. */
export function ConversationView() {
  const {
    conversation,
    draft,
    setDraft,
    consultDraft,
    setConsultDraft,
    effectiveSessionExpired,
    isReady,
    isUploadBlocked,
    loadStatus,
    handleSessionRevalidate,
    handleUploadSessionExpired,
  } = useWorkspace();

  const {
    messages,
    isSending,
    isConsulting,
    isReconciling,
    needsReconciliation,
    sendError,
    consultError,
    retryLoad,
    sendMessage,
    consultNotes,
    reconcilePendingSend,
  } = conversation;

  const handleReconcile = (): void => {
    void reconcilePendingSend().then((wasPersisted) => {
      if (wasPersisted) {
        setDraft('');
      }
    });
  };

  const isSessionExpiredWithAnyDraft =
    effectiveSessionExpired && (draft.length > 0 || consultDraft.length > 0);
  const showComposer = isReady || (effectiveSessionExpired && draft.length > 0);
  const showNotesConsultForm = isReady || (effectiveSessionExpired && consultDraft.length > 0);
  const isComposerBlocked =
    effectiveSessionExpired || needsReconciliation || isReconciling || isConsulting;
  const isConsultBlocked =
    effectiveSessionExpired || needsReconciliation || isReconciling || isSending;

  return (
    <section className="card">
      <div className="chat-header-bar">
        <h1 className="heading">{CONVERSATION_COPY.TITLE}</h1>
        <p className="chat-subtitle">{CONVERSATION_HEADER_COPY.SUBTITLE}</p>
      </div>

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
  );
}
