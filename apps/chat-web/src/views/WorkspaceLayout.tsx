import { useState } from 'react';
import { Outlet, useLocation, useNavigate } from 'react-router';
import { logout } from '../api/chat-api-client';
import { DocumentPurpose, NOTES_IMPORT_PURPOSES } from '../api/chat-api.types';
import type { NotesImportPurpose, StoredDocument } from '../api/chat-api.types';
import { ChatSidebar } from '../components/ChatSidebar';
import { PageLayout } from '../components/PageLayout';
import { ROUTES } from '../constants/routes';
import { WorkspaceContext } from '../hooks/WorkspaceContext';
import { LoadStatus, useConversation } from '../hooks/useConversation';
import { useSession } from '../hooks/useSession';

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
  const [isLoggingOut, setIsLoggingOut] = useState(false);
  const [logoutError, setLogoutError] = useState(false);

  const conversation = useConversation();
  const {
    loadStatus,
    conversations,
    activeConversationId,
    isCreatingConversation,
    sessionExpired,
    needsReconciliation,
    isReconciling,
    retryLoad,
    selectConversation,
    startNewConversation,
  } = conversation;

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
  const session = useSession(isReady);

  const handleLogout = async (): Promise<void> => {
    setIsLoggingOut(true);
    setLogoutError(false);
    try {
      await logout();
      void navigate(ROUTES.ACCESS, { replace: true });
    } catch {
      setLogoutError(true);
    } finally {
      setIsLoggingOut(false);
    }
  };

  const handleSelectConversation = (id: string): void => {
    void selectConversation(id);
    if (location.pathname !== ROUTES.CONVERSATION) {
      void navigate(ROUTES.CONVERSATION);
    }
  };

  const handleNewConversation = (): void => {
    setDraft('');
    void startNewConversation();
    if (location.pathname !== ROUTES.CONVERSATION) {
      void navigate(ROUTES.CONVERSATION);
    }
  };

  return (
    <WorkspaceContext.Provider
      value={{
        conversation,
        session,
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
            conversations={conversations}
            activeConversationId={activeConversationId}
            isCreatingConversation={isCreatingConversation}
            onSelectConversation={handleSelectConversation}
            onNewConversation={handleNewConversation}
            onNavigate={(route) => {
              void navigate(route);
            }}
            session={session}
            isLoggingOut={isLoggingOut}
            logoutError={logoutError}
            onLogout={() => {
              void handleLogout();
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
