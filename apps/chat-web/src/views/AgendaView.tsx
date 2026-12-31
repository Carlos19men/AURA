import { Link } from 'react-router';
import { ErrorState } from '../components/ErrorState';
import { LoadingState } from '../components/LoadingState';
import { SessionExpiredState } from '../components/SessionExpiredState';
import { WeeklyAgendaPanel } from '../components/WeeklyAgendaPanel';
import { AGENDA_PAGE_COPY, APP_COPY, CONVERSATION_COPY } from '../constants/copy';
import { ROUTES } from '../constants/routes';
import { LoadStatus } from '../hooks/useConversation';
import { useWorkspace } from '../hooks/WorkspaceContext';

/** Dedicated view for inspecting the student's confirmed weekly class agenda. */
export function AgendaView() {
  const {
    conversation,
    effectiveSessionExpired,
    isReady,
    loadStatus,
    handleSessionRevalidate,
    handleUploadSessionExpired,
  } = useWorkspace();

  return (
    <section className="workspace-view">
      <div className="workspace-view-header">
        <h1 className="heading">{AGENDA_PAGE_COPY.TITLE}</h1>
        <p className="chat-subtitle">{AGENDA_PAGE_COPY.SUBTITLE}</p>
      </div>

      {loadStatus === LoadStatus.LOADING ? (
        <LoadingState message={APP_COPY.LOADING_MESSAGES} />
      ) : null}

      {effectiveSessionExpired && loadStatus !== LoadStatus.LOADING ? (
        <SessionExpiredState
          message={CONVERSATION_COPY.SESSION_EXPIRED}
          onRetry={handleSessionRevalidate}
        />
      ) : null}

      {loadStatus === LoadStatus.ERROR && !effectiveSessionExpired ? (
        <ErrorState message={CONVERSATION_COPY.LOAD_ERROR} onRetry={conversation.retryLoad} />
      ) : null}

      {isReady ? <WeeklyAgendaPanel onSessionExpired={handleUploadSessionExpired} /> : null}

      <div className="actions">
        <Link className="button button-secondary" to={ROUTES.CONVERSATION}>
          {AGENDA_PAGE_COPY.BACK_TO_CHAT}
        </Link>
      </div>
    </section>
  );
}
