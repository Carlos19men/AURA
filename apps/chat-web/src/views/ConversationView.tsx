import { Link } from 'react-router';
import { ErrorState } from '../components/ErrorState';
import { LoadingState } from '../components/LoadingState';
import { MessageForm } from '../components/MessageForm';
import { ConversationTimeline } from '../components/ConversationTimeline';
import { SessionExpiredState } from '../components/SessionExpiredState';
import {
  APP_COPY,
  CONVERSATION_COPY,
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
    effectiveSessionExpired,
    isReady,
    loadStatus,
    handleSessionRevalidate,
  } = useWorkspace();

  const {
    messages,
    isSending,
    isConsulting,
    isReconciling,
    needsReconciliation,
    sendError,
    retryLoad,
    sendMessage,
    reconcilePendingSend,
  } = conversation;

  const handleReconcile = (): void => {
    void reconcilePendingSend().then((wasPersisted) => {
      if (wasPersisted) {
        setDraft('');
      }
    });
  };

  const isSessionExpiredWithAnyDraft = effectiveSessionExpired && draft.length > 0;
  const showComposer = isReady || (effectiveSessionExpired && draft.length > 0);
  const isComposerBlocked =
    effectiveSessionExpired || needsReconciliation || isReconciling || isConsulting;

  return (
    <section className="conversation-card">
      <h1 className="visually-hidden">{CONVERSATION_COPY.TITLE}</h1>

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

      {isReady ? (
        <ConversationTimeline messages={messages} isSending={isSending} pendingMessage={draft} />
      ) : null}

      {isReady && sendError ? (
        <ErrorState
          message={sendError}
          onRetry={needsReconciliation ? handleReconcile : undefined}
          retryLabel={needsReconciliation ? CONVERSATION_COPY.CHECK_HISTORY_BUTTON : undefined}
        />
      ) : null}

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
  );
}
