import { Link } from 'react-router';
import { ErrorState } from '../components/ErrorState';
import { LoadingState } from '../components/LoadingState';
import { MessageForm } from '../components/MessageForm';
import { MessageList } from '../components/MessageList';
import { PageLayout } from '../components/PageLayout';
import { SessionExpiredState } from '../components/SessionExpiredState';
import { APP_COPY, CONVERSATION_COPY } from '../constants/copy';
import { ROUTES } from '../constants/routes';
import { LoadStatus, useConversation } from '../hooks/useConversation';

/** Conversation view connected to the authenticated user's persisted chat-api history. */
export function ConversationView() {
  const { loadStatus, messages, sessionExpired, isSending, sendError, retryLoad, sendMessage } =
    useConversation();

  return (
    <PageLayout>
      <section className="card">
        <h1 className="heading">{CONVERSATION_COPY.TITLE}</h1>

        {sessionExpired ? (
          <SessionExpiredState onRetry={loadStatus !== LoadStatus.READY ? retryLoad : undefined} />
        ) : null}

        {loadStatus === LoadStatus.LOADING ? (
          <LoadingState message={APP_COPY.LOADING_MESSAGES} />
        ) : null}

        {loadStatus === LoadStatus.ERROR && !sessionExpired ? (
          <ErrorState message={CONVERSATION_COPY.LOAD_ERROR} onRetry={retryLoad} />
        ) : null}

        {loadStatus === LoadStatus.READY ? (
          <>
            <MessageList messages={messages} />
            {sendError ? <ErrorState message={sendError} /> : null}
            {isSending ? <LoadingState message={CONVERSATION_COPY.SENDING} /> : null}
            <MessageForm onSubmit={sendMessage} isSending={isSending} />
          </>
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
