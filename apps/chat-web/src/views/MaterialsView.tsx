import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import type { DocumentListItem, StoredDocument } from '../api/chat-api.types';
import { ErrorState } from '../components/ErrorState';
import { LoadingState } from '../components/LoadingState';
import { PrivateDocumentsList } from '../components/PrivateDocumentsList';
import { PrivateDocumentUpload } from '../components/PrivateDocumentUpload';
import { SessionExpiredState } from '../components/SessionExpiredState';
import { APP_COPY, CONVERSATION_COPY, MATERIALS_PAGE_COPY } from '../constants/copy';
import { ROUTES } from '../constants/routes';
import { LoadStatus } from '../hooks/useConversation';
import { useWorkspace } from '../hooks/WorkspaceContext';

/** Dedicated view for uploading and managing private PDF or Excel materials. */
export function MaterialsView() {
  const navigate = useNavigate();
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
  const [latestUploaded, setLatestUploaded] = useState<StoredDocument | null>(null);

  const onUploaded = (storedDocument: StoredDocument): void => {
    setLatestUploaded(storedDocument);
    handleDocumentUploaded(storedDocument);
  };

  const handleImportFromRow = (document: DocumentListItem): void => {
    handleDocumentUploaded(document);
    void navigate(ROUTES.NOTES);
  };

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
        <>
          <PrivateDocumentUpload
            onSessionExpired={handleUploadSessionExpired}
            onUploaded={onUploaded}
            isBlocked={isUploadBlocked}
          />
          <PrivateDocumentsList
            onSessionExpired={handleUploadSessionExpired}
            latestUploaded={latestUploaded}
            onImport={handleImportFromRow}
          />
        </>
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
