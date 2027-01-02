import { useState } from 'react';
import { useNavigate } from 'react-router';
import type { DocumentListItem, StoredDocument } from '../api/chat-api.types';
import { PrivateDocumentsList } from '../components/PrivateDocumentsList';
import { PrivateDocumentUpload } from '../components/PrivateDocumentUpload';
import { WorkspaceView } from '../components/WorkspaceView';
import { MATERIALS_PAGE_COPY } from '../constants/copy';
import { NOTES_ADD_ROUTE } from '../constants/routes';
import { useWorkspace } from '../hooks/WorkspaceContext';

/** Dedicated view for uploading and managing private PDF or Excel materials. */
export function MaterialsView() {
  const navigate = useNavigate();
  const { isContentVisible, isUploadBlocked, handleUploadSessionExpired, handleDocumentUploaded } =
    useWorkspace();
  const [latestUploaded, setLatestUploaded] = useState<StoredDocument | null>(null);

  const onUploaded = (storedDocument: StoredDocument): void => {
    setLatestUploaded(storedDocument);
    handleDocumentUploaded(storedDocument);
  };

  const handleImportFromRow = (document: DocumentListItem): void => {
    handleDocumentUploaded(document);
    void navigate(NOTES_ADD_ROUTE);
  };

  return (
    <WorkspaceView title={MATERIALS_PAGE_COPY.TITLE} subtitle={MATERIALS_PAGE_COPY.SUBTITLE}>
      {isContentVisible ? (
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
    </WorkspaceView>
  );
}
