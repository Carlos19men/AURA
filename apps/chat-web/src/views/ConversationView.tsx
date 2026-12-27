import { Link, useSearchParams } from 'react-router';
import { ErrorState } from '../components/ErrorState';
import { LoadingState } from '../components/LoadingState';
import { MessageForm } from '../components/MessageForm';
import { MessageList } from '../components/MessageList';
import { PageLayout } from '../components/PageLayout';
import { APP_COPY, CONVERSATION_COPY } from '../constants/copy';
import { DEMO_QUERY, ROUTES } from '../constants/routes';
import { LoadStatus, useSampleMessages } from '../hooks/useSampleMessages';

/** Conversation view displaying sample messages and a local-only message form. */
export function ConversationView() {
  const [searchParams] = useSearchParams();
  const shouldSimulateError = searchParams.get(DEMO_QUERY.PARAM) === DEMO_QUERY.ERROR_VALUE;
  const { status, messages, retry, appendMessage } = useSampleMessages(shouldSimulateError);

  return (
    <PageLayout>
      <section className="card">
        <h1 className="heading">{CONVERSATION_COPY.TITLE}</h1>
        <p className="notice">{CONVERSATION_COPY.DEMO_NOTICE}</p>

        {status === LoadStatus.LOADING ? (
          <LoadingState message={APP_COPY.LOADING_MESSAGES} />
        ) : null}

        {status === LoadStatus.ERROR ? (
          <ErrorState message={CONVERSATION_COPY.LOAD_ERROR} onRetry={retry} />
        ) : null}

        {status === LoadStatus.READY ? (
          <>
            <MessageList messages={messages} />
            <MessageForm onSubmit={appendMessage} />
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
