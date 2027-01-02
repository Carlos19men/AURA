import { useCallback, useEffect, useRef, useState } from 'react';
import { Outlet, useLocation, useNavigate } from 'react-router';
import { logout } from '../api/chat-api-client';
import { DocumentPurpose, NOTES_IMPORT_PURPOSES } from '../api/chat-api.types';
import type { NotesImportPurpose, StoredDocument } from '../api/chat-api.types';
import { ChatSidebar } from '../components/ChatSidebar';
import { Icon } from '../components/Icon';
import { PageLayout } from '../components/PageLayout';
import { SIDEBAR_COPY } from '../constants/copy';
import { ROUTES } from '../constants/routes';
import { WorkspaceContext } from '../hooks/WorkspaceContext';
import { LoadStatus, useConversation } from '../hooks/useConversation';
import { useSession } from '../hooks/useSession';

const SIDEBAR_ID = 'workspace-sidebar';
const NEW_DRAFT_KEY = '__new__';

function isNotesImportPurpose(value: string): value is NotesImportPurpose {
  return (NOTES_IMPORT_PURPOSES as readonly string[]).includes(value);
}

/** Shared authenticated workspace shell hosting chat, notes, and materials sub-pages. */
export function WorkspaceLayout() {
  const location = useLocation();
  const navigate = useNavigate();
  const [draftsByConversation, setDraftsByConversation] = useState<Record<string, string>>({});
  const [consultDraft, setConsultDraft] = useState('');
  const [importDocumentId, setImportDocumentId] = useState('');
  const [importDocumentName, setImportDocumentName] = useState('');
  const [importSubjectId, setImportSubjectId] = useState('');
  const [importPeriodId, setImportPeriodId] = useState('');
  const [importPurpose, setImportPurpose] = useState<NotesImportPurpose>(DocumentPurpose.STUDY);
  const [uploadSessionExpired, setUploadSessionExpired] = useState(false);
  const [isLoggingOut, setIsLoggingOut] = useState(false);
  const [logoutError, setLogoutError] = useState(false);
  const [isSidebarOpen, setIsSidebarOpen] = useState(false);
  const menuButtonRef = useRef<HTMLButtonElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const wasSidebarOpenRef = useRef(false);

  useEffect(() => {
    if (isSidebarOpen) {
      wasSidebarOpenRef.current = true;
      closeButtonRef.current?.focus();

      const handleKeyDown = (event: KeyboardEvent): void => {
        if (event.key === 'Escape') {
          setIsSidebarOpen(false);
        }
      };

      window.addEventListener('keydown', handleKeyDown);
      return () => {
        window.removeEventListener('keydown', handleKeyDown);
      };
    }

    if (wasSidebarOpenRef.current) {
      wasSidebarOpenRef.current = false;
      menuButtonRef.current?.focus();
    }
    return undefined;
  }, [isSidebarOpen]);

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

  const effectiveSessionExpired = sessionExpired || uploadSessionExpired;
  const lastDraftKeyRef = useRef<string>(NEW_DRAFT_KEY);
  const nextDraftKey = activeConversationId ?? NEW_DRAFT_KEY;
  if (!effectiveSessionExpired) {
    lastDraftKeyRef.current = nextDraftKey;
  }
  const draftKey = effectiveSessionExpired ? lastDraftKeyRef.current : nextDraftKey;
  const draft = draftsByConversation[draftKey] ?? '';
  const setDraft = (nextDraft: string): void => {
    setDraftsByConversation((previous) => ({
      ...previous,
      [draftKey]: nextDraft,
    }));
  };

  /** Empties the composer at once and gives the text back if the message could not be sent. */
  const sendDraft = async (content: string): Promise<boolean> => {
    setDraft('');
    const wasSent = await conversation.sendMessage(content);
    if (!wasSent) {
      // A first message creates its conversation, so its draft may live under a new key by now.
      const restoreKey = draftKey === NEW_DRAFT_KEY ? lastDraftKeyRef.current : draftKey;
      setDraftsByConversation((previous) => ({
        ...previous,
        [restoreKey]: [content, previous[restoreKey]].filter(Boolean).join(' '),
      }));
    }
    return wasSent;
  };

  const handleSessionRevalidate = (): void => {
    setDraftsByConversation({});
    setConsultDraft('');
    setImportDocumentId('');
    setImportDocumentName('');
    setImportSubjectId('');
    setImportPeriodId('');
    setImportPurpose(DocumentPurpose.STUDY);
    setUploadSessionExpired(false);
    retryLoad();
  };

  const handleUploadSessionExpired = useCallback((): void => {
    setUploadSessionExpired(true);
  }, []);

  const handleDocumentUploaded = (storedDocument: StoredDocument): void => {
    setImportDocumentId(storedDocument.documentId);
    setImportDocumentName(storedDocument.fileName);
    if (isNotesImportPurpose(storedDocument.purpose)) {
      setImportPurpose(storedDocument.purpose);
    }
    if (storedDocument.purpose === DocumentPurpose.ACADEMIC_SCHEDULE_IMPORT) {
      void navigate(ROUTES.SCHEDULE);
    }
  };

  const isReady = loadStatus === LoadStatus.READY && !effectiveSessionExpired;
  const isUploadBlocked = effectiveSessionExpired || needsReconciliation || isReconciling;
  // Sections show their frame and load their own data without waiting for the chat history.
  const isContentVisible = !effectiveSessionExpired && loadStatus !== LoadStatus.ERROR;
  const session = useSession(isContentVisible);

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
    setIsSidebarOpen(false);
    void selectConversation(id);
    if (location.pathname !== ROUTES.CONVERSATION) {
      void navigate(ROUTES.CONVERSATION);
    }
  };

  const handleNewConversation = (): void => {
    setIsSidebarOpen(false);
    setDraftsByConversation((previous) => ({
      ...previous,
      [NEW_DRAFT_KEY]: '',
    }));
    void startNewConversation();
    if (location.pathname !== ROUTES.CONVERSATION) {
      void navigate(ROUTES.CONVERSATION);
    }
  };

  const handleNavigate = (route: string): void => {
    setIsSidebarOpen(false);
    void navigate(route);
  };

  const menuButton = (
    <button
      ref={menuButtonRef}
      type="button"
      className="icon-button"
      aria-label={SIDEBAR_COPY.OPEN_MENU_LABEL}
      aria-expanded={isSidebarOpen}
      aria-controls={SIDEBAR_ID}
      onClick={() => setIsSidebarOpen((open) => !open)}
    >
      <Icon name="menu" />
    </button>
  );

  return (
    <WorkspaceContext.Provider
      value={{
        conversation,
        session,
        draft,
        setDraft,
        sendDraft,
        consultDraft,
        setConsultDraft,
        importDocumentId,
        setImportDocumentId,
        importDocumentName,
        setImportDocumentName,
        importSubjectId,
        setImportSubjectId,
        importPeriodId,
        setImportPeriodId,
        importPurpose,
        setImportPurpose,
        uploadSessionExpired,
        effectiveSessionExpired,
        isReady,
        isContentVisible,
        isUploadBlocked,
        loadStatus,
        handleSessionRevalidate,
        handleUploadSessionExpired,
        handleDocumentUploaded,
      }}
    >
      <PageLayout workspace loadSession={isContentVisible} headerAction={menuButton}>
        <div className="chat-shell">
          <div
            className={
              isSidebarOpen ? 'sidebar-overlay sidebar-overlay-visible' : 'sidebar-overlay'
            }
            aria-hidden="true"
            onClick={() => setIsSidebarOpen(false)}
          />
          <ChatSidebar
            id={SIDEBAR_ID}
            isOpen={isSidebarOpen}
            onClose={() => setIsSidebarOpen(false)}
            closeButtonRef={closeButtonRef}
            activeRoute={location.pathname}
            conversations={conversations}
            isLoading={loadStatus === LoadStatus.LOADING}
            activeConversationId={activeConversationId}
            isCreatingConversation={isCreatingConversation}
            onSelectConversation={handleSelectConversation}
            onRenameConversation={conversation.renameConversation}
            onDeleteConversation={conversation.deleteConversation}
            onNewConversation={handleNewConversation}
            onNavigate={handleNavigate}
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
