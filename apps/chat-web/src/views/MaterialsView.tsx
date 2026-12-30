import { Link } from 'react-router';
import { ErrorState } from '../components/ErrorState';
import { LoadingState } from '../components/LoadingState';
import { PrivateDocumentUpload } from '../components/PrivateDocumentUpload';
import { SessionExpiredState } from '../components/SessionExpiredState';
import { APP_COPY, CONVERSATION_COPY, MATERIALS_PAGE_COPY } from '../constants/copy';
import { ROUTES } from '../constants/routes';
import { LoadStatus } from '../hooks/useConversation';
import { useWorkspace } from '../hooks/WorkspaceContext';

/** Dedicated view for uploading private PDF or Excel materials. */
export function MaterialsView() {
  const {
    conversation,
    effectiveSessionExpired,
    isReady,
    isUploadBlocked,
    loadStatus,
    handleSessionRevalidate,
    handleUploadSessionExpired,
    handleDocumentUploaded,
  } = useWorkspace();

  return (
    <section className="workspace-view">
      <div className="workspace-view-header">
        <h1 className="heading">{MATERIALS_PAGE_COPY.TITLE}</h1>
        <p className="chat-subtitle">{MATERIALS_PAGE_COPY.SUBTITLE}</p>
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
        <PrivateDocumentUpload
          onSessionExpired={handleUploadSessionExpired}
          onUploaded={handleDocumentUploaded}
          isBlocked={isUploadBlocked}
        />
      ) : null}

      <div className="actions">
        <Link className="button button-secondary" to={ROUTES.NOTES}>
          {MATERIALS_PAGE_COPY.CONTINUE_TO_NOTES}
        </Link>
        <Link className="button button-secondary" to={ROUTES.CONVERSATION}>
          {MATERIALS_PAGE_COPY.BACK_TO_CHAT}
        </Link>
      </div>
    </section>
  );
}
