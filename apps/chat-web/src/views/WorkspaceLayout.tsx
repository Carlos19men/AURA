import { useCallback, useEffect, useRef, useState } from 'react';
import { Outlet, useLocation, useNavigate } from 'react-router';
import { logout } from '../api/chat-api-client';
import { DocumentPurpose, NOTES_IMPORT_PURPOSES } from '../api/chat-api.types';
import type { NotesImportPurpose, StoredDocument } from '../api/chat-api.types';
import { CampusPanel } from '../components/CampusPanel';
import { ChatSidebar } from '../components/ChatSidebar';
import { PageLayout } from '../components/PageLayout';
import { SIDEBAR_COPY } from '../constants/copy';
import { ROUTES } from '../constants/routes';
import { WorkspaceContext } from '../hooks/WorkspaceContext';
import { LoadStatus, useConversation } from '../hooks/useConversation';
import { useSession } from '../hooks/useSession';

const SIDEBAR_ID = 'workspace-sidebar';
const MENU_ICON_SIZE = 20;
const MENU_ICON_STROKE_WIDTH = 1.75;

function isNotesImportPurpose(value: string): value is NotesImportPurpose {
  return (NOTES_IMPORT_PURPOSES as readonly string[]).includes(value);
}

/** Shared authenticated workspace shell hosting chat, notes, and materials sub-pages. */
/** Same width at which the stylesheet shows the panel; narrower screens never fetch it. */
const CAMPUS_PANEL_MEDIA_QUERY = '(min-width: 1181px)';

export function WorkspaceLayout() {
  const showsCampusPanel = window.matchMedia?.(CAMPUS_PANEL_MEDIA_QUERY).matches ?? false;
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
  const lastDraftKeyRef = useRef<string>('__new__');
  const nextDraftKey = activeConversationId ?? '__new__';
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
  };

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
      __new__: '',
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
      className="header-menu-button"
      aria-label={SIDEBAR_COPY.OPEN_MENU_LABEL}
      aria-expanded={isSidebarOpen}
      aria-controls={SIDEBAR_ID}
      onClick={() => setIsSidebarOpen((open) => !open)}
    >
      <svg
        width={MENU_ICON_SIZE}
        height={MENU_ICON_SIZE}
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth={MENU_ICON_STROKE_WIDTH}
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <path d="M3 6h18M3 12h18M3 18h18" />
      </svg>
    </button>
  );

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
        isUploadBlocked,
        loadStatus,
        handleSessionRevalidate,
        handleUploadSessionExpired,
        handleDocumentUploaded,
      }}
    >
      <PageLayout workspace loadSession={isReady} headerAction={menuButton}>
        <div className="chat-shell">
          <div
            className={isSidebarOpen ? 'sidebar-overlay sidebar-overlay-visible' : 'sidebar-overlay'}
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
            activeConversationId={activeConversationId}
            isCreatingConversation={isCreatingConversation}
            onSelectConversation={handleSelectConversation}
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
          {showsCampusPanel && <CampusPanel enabled={isReady} />}
        </div>
      </PageLayout>
    </WorkspaceContext.Provider>
  );
}
