import { Link } from 'react-router';
import { AcademicResourcesPanel } from '../components/AcademicResourcesPanel';
import { ErrorState } from '../components/ErrorState';
import { LaboratoryAvailabilityUploadCard } from '../components/LaboratoryAvailabilityUploadCard';
import { LoadingState } from '../components/LoadingState';
import { SessionExpiredState } from '../components/SessionExpiredState';
import { APP_COPY, CONVERSATION_COPY, RESOURCES_PAGE_COPY } from '../constants/copy';
import { ROUTES } from '../constants/routes';
import { LoadStatus } from '../hooks/useConversation';
import { useWorkspace } from '../hooks/WorkspaceContext';

/** Dedicated view for consulting guidance-only institutional academic resources. */
export function ResourcesView() {
  const {
    conversation,
    session,
    effectiveSessionExpired,
    isReady,
    isUploadBlocked,
    loadStatus,
    handleSessionRevalidate,
    handleUploadSessionExpired,
  } = useWorkspace();

  return (
    <section className="workspace-view">
      <div className="workspace-view-header">
        <h1 className="heading">{RESOURCES_PAGE_COPY.TITLE}</h1>
        <p className="chat-subtitle">{RESOURCES_PAGE_COPY.SUBTITLE}</p>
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

      {isReady ? (
        <>
          {session?.role === 'ADMIN' ? <LaboratoryAvailabilityUploadCard /> : null}
          <AcademicResourcesPanel
            onSessionExpired={handleUploadSessionExpired}
            isBlocked={isUploadBlocked}
          />
        </>
      ) : null}

      <div className="actions">
        <Link className="button button-secondary" to={ROUTES.CONVERSATION}>
          {RESOURCES_PAGE_COPY.BACK_TO_CHAT}
        </Link>
      </div>
    </section>
  );
}
