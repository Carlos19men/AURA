import { Link } from 'react-router';
import { ErrorState } from '../components/ErrorState';
import { LoadingState } from '../components/LoadingState';
import { MessageForm } from '../components/MessageForm';
import { ConversationTimeline } from '../components/ConversationTimeline';
import { SessionExpiredState } from '../components/SessionExpiredState';
import {
  APP_COPY,
  CONVERSATION_COPY,
  CONVERSATION_HEADER_COPY,
  SIDEBAR_COPY,
} from '../constants/copy';
import { ROUTES } from '../constants/routes';
import { LoadStatus } from '../hooks/useConversation';
import { useWorkspace } from '../hooks/WorkspaceContext';

const SUGGESTION_CHIPS = [
  {
    id: 'resources',
    label: CONVERSATION_COPY.SUGGESTION_RESOURCES,
    prompt: CONVERSATION_COPY.SUGGESTION_RESOURCES_PROMPT,
  },
  {
    id: 'notes',
    label: CONVERSATION_COPY.SUGGESTION_NOTES,
    prompt: CONVERSATION_COPY.SUGGESTION_NOTES_PROMPT,
  },
  {
    id: 'library',
    label: CONVERSATION_COPY.SUGGESTION_LIBRARY,
    prompt: CONVERSATION_COPY.SUGGESTION_LIBRARY_PROMPT,
  },
] as const;

function getFirstName(displayName?: string | null): string {
  const trimmed = displayName?.trim() ?? '';
  if (!trimmed) {
    return '';
  }
  return trimmed.split(/\s+/)[0] ?? '';
}

/** Conversation view connected to the authenticated user's persisted chat-api history. */
export function ConversationView() {
  const {
    conversation,
    session,
    draft,
    setDraft,
    effectiveSessionExpired,
    isReady,
    loadStatus,
    handleSessionRevalidate,
  } = useWorkspace();

  const {
    messages,
    conversations,
    activeConversationId,
    isSending,
    isConsulting,
    isReconciling,
    needsReconciliation,
    sendError,
    retryLoad,
    sendMessage,
    reconcilePendingSend,
  } = conversation;

  const activeConversation = conversations.find((item) => item.id === activeConversationId);
  const headerTitle = activeConversation?.title?.trim() || SIDEBAR_COPY.UNTITLED_CONVERSATION;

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
  const isEmptyConversation = isReady && messages.length === 0 && !isSending;
  const firstName = getFirstName(session?.displayName);
  const greeting = firstName
    ? `${CONVERSATION_COPY.EMPTY_GREETING}, ${firstName}`
    : CONVERSATION_COPY.EMPTY_GREETING;

  return (
    <section className="conversation-card">
      <header className="conversation-header">
        <div className="conversation-header-text">
          <h1 className="conversation-header-title">{headerTitle}</h1>
          <p className="conversation-header-subtitle">{CONVERSATION_HEADER_COPY.SUBTITLE}</p>
        </div>
        <div className="conversation-header-actions">
          <Link
            to={ROUTES.NOTES}
            className="ghost-icon-button"
            aria-label={CONVERSATION_COPY.COMPOSER_CHIP_NOTES}
            title={CONVERSATION_COPY.COMPOSER_CHIP_NOTES}
          >
            <svg
              width="18"
              height="18"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.6"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8zM14 3v5h5M9 13h6M9 17h4" />
            </svg>
          </Link>
          <Link
            to={ROUTES.MATERIALS}
            className="ghost-icon-button"
            aria-label={CONVERSATION_COPY.COMPOSER_CHIP_ATTACH}
            title={CONVERSATION_COPY.COMPOSER_CHIP_ATTACH}
          >
            <svg
              width="18"
              height="18"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.6"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <path d="M12 16V4m0 0L7 9m5-5 5 5M5 20h14" />
            </svg>
          </Link>
        </div>
      </header>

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

      {isEmptyConversation ? (
        <div className="conversation-empty-state">
          <h2 className="conversation-empty-greeting">{greeting}</h2>
          <p className="conversation-empty-subtitle">{CONVERSATION_COPY.EMPTY}</p>

          {sendError ? (
            <ErrorState
              message={sendError}
              onRetry={needsReconciliation ? handleReconcile : undefined}
              retryLabel={needsReconciliation ? CONVERSATION_COPY.CHECK_HISTORY_BUTTON : undefined}
            />
          ) : null}

          {isReconciling ? <LoadingState message={CONVERSATION_COPY.RECONCILING} /> : null}

          {showComposer ? (
            <MessageForm
              key={activeConversationId ?? 'new'}
              draft={draft}
              onDraftChange={setDraft}
              onSubmit={sendMessage}
              isSending={isSending}
              isBlocked={isComposerBlocked}
            />
          ) : null}

          <div
            className="suggestion-chips"
            role="group"
            aria-label={CONVERSATION_COPY.SUGGESTIONS_LABEL}
          >
            {SUGGESTION_CHIPS.map((chip) => (
              <button
                key={chip.id}
                type="button"
                className="suggestion-chip"
                onClick={() => setDraft(chip.prompt)}
                disabled={isComposerBlocked}
              >
                {chip.label}
              </button>
            ))}
          </div>
        </div>
      ) : (
        <>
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
              key={activeConversationId ?? 'new'}
              draft={draft}
              onDraftChange={setDraft}
              onSubmit={sendMessage}
              isSending={isSending}
              isBlocked={isComposerBlocked}
            />
          ) : null}
        </>
      )}
    </section>
  );
}
