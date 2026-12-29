import { useState } from 'react';
import { Outlet, useLocation, useNavigate } from 'react-router';
import { DocumentPurpose, NOTES_IMPORT_PURPOSES } from '../api/chat-api.types';
import type { NotesImportPurpose, StoredDocument } from '../api/chat-api.types';
import { ChatSidebar } from '../components/ChatSidebar';
import { PageLayout } from '../components/PageLayout';
import { MOCK_CHAT_HISTORY } from '../constants/copy';
import { ROUTES } from '../constants/routes';
import { WorkspaceContext } from '../hooks/WorkspaceContext';
import { LoadStatus, useConversation } from '../hooks/useConversation';

function isNotesImportPurpose(value: string): value is NotesImportPurpose {
  return (NOTES_IMPORT_PURPOSES as readonly string[]).includes(value);
}

/** Shared authenticated workspace shell hosting chat, notes, and materials sub-pages. */
export function WorkspaceLayout() {
  const location = useLocation();
  const navigate = useNavigate();
  const [draft, setDraft] = useState('');
  const [consultDraft, setConsultDraft] = useState('');
  const [importDocumentId, setImportDocumentId] = useState('');
  const [importSubjectId, setImportSubjectId] = useState('');
  const [importPeriodId, setImportPeriodId] = useState('');
  const [importPurpose, setImportPurpose] = useState<NotesImportPurpose>(DocumentPurpose.STUDY);
  const [uploadSessionExpired, setUploadSessionExpired] = useState(false);
  const [activeHistoryId, setActiveHistoryId] = useState<string>(MOCK_CHAT_HISTORY[0].id);

  const conversation = useConversation();
  const { loadStatus, sessionExpired, needsReconciliation, isReconciling, retryLoad } =
    conversation;

  const handleSessionRevalidate = (): void => {
    setDraft('');
    setConsultDraft('');
    setImportDocumentId('');
    setImportSubjectId('');
    setImportPeriodId('');
    setImportPurpose(DocumentPurpose.STUDY);
    setUploadSessionExpired(false);
    retryLoad();
  };

  const handleUploadSessionExpired = (): void => {
    setUploadSessionExpired(true);
  };

  const handleDocumentUploaded = (storedDocument: StoredDocument): void => {
    setImportDocumentId(storedDocument.documentId);
    if (isNotesImportPurpose(storedDocument.purpose)) {
      setImportPurpose(storedDocument.purpose);
    }
  };

  const effectiveSessionExpired = sessionExpired || uploadSessionExpired;
  const isReady = loadStatus === LoadStatus.READY && !effectiveSessionExpired;
  const isUploadBlocked = effectiveSessionExpired || needsReconciliation || isReconciling;

  const handleSelectHistory = (id: string): void => {
    setActiveHistoryId(id);
    if (location.pathname !== ROUTES.CONVERSATION) {
      void navigate(ROUTES.CONVERSATION);
    }
  };

  return (
    <WorkspaceContext.Provider
      value={{
        conversation,
        draft,
        setDraft,
        consultDraft,
        setConsultDraft,
        importDocumentId,
        setImportDocumentId,
        importSubjectId,
        setImportSubjectId,
        importPeriodId,
        setImportPeriodId,
        importPurpose,
        setImportPurpose,
        uploadSessionExpired,
        effectiveSessionExpired,
        isReady,
        isUploadBlocked,
        loadStatus,
        handleSessionRevalidate,
        handleUploadSessionExpired,
        handleDocumentUploaded,
      }}
    >
      <PageLayout workspace loadSession={isReady}>
        <div className="chat-shell">
          <ChatSidebar
            activeRoute={location.pathname}
            activeHistoryId={activeHistoryId}
            onSelectHistory={handleSelectHistory}
            onNavigate={(route) => {
              void navigate(route);
            }}
          />
          <div className="chat-workspace-main">
            <Outlet />
          </div>
        </div>
      </PageLayout>
    </WorkspaceContext.Provider>
  );
}
