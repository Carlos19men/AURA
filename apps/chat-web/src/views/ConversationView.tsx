import { ErrorState } from '../components/ErrorState';
import { LoadingState } from '../components/LoadingState';
import { MessageForm } from '../components/MessageForm';
import { ConversationTimeline } from '../components/ConversationTimeline';
import { SessionExpiredState } from '../components/SessionExpiredState';
import { APP_COPY, CONVERSATION_COPY } from '../constants/copy';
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
  const isEmptyConversation = isReady && messages.length === 0 && !isSending;
  const firstName = getFirstName(session?.displayName);
  const greeting = firstName
    ? `${CONVERSATION_COPY.EMPTY_GREETING}, ${firstName}`
    : CONVERSATION_COPY.EMPTY_GREETING;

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
