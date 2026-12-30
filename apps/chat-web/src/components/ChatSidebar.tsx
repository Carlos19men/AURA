import type { RefObject } from 'react';
import type { ConversationSummary, SessionSummary } from '../api/chat-api.types';
import { APP_COPY, SIDEBAR_COPY } from '../constants/copy';
import { ROUTES } from '../constants/routes';

/** Props for {@link ChatSidebar}. */
export interface ChatSidebarProps {
  id?: string;
  isOpen?: boolean;
  onClose?: () => void;
  closeButtonRef?: RefObject<HTMLButtonElement | null>;
  activeRoute?: string;
  conversations: readonly ConversationSummary[];
  activeConversationId: string | null;
  onSelectConversation: (id: string) => void;
  onNewConversation: () => void;
  isCreatingConversation?: boolean;
  onNavigate?: (route: string) => void;
  onAddNotes?: () => void;
  onNewMaterial?: () => void;
  session?: SessionSummary | null;
  isLoggingOut?: boolean;
  logoutError?: boolean;
  onLogout?: () => void;
}

function getAccountDisplayName(displayName: string | null, email: string): string {
  const trimmed = displayName?.trim();
  if (trimmed) {
    return trimmed;
  }
  const emailPrefix = email.split('@')[0]?.trim();
  return emailPrefix || APP_COPY.PROFILE_DEFAULT_NAME;
}

function getAccountInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0] ?? ''}${parts[1][0] ?? ''}`.toUpperCase();
  }
  return name.slice(0, 2).toUpperCase() || 'UC';
}

function formatConversationMeta(isoDate: string): string {
  const parsed = new Date(isoDate);
  if (Number.isNaN(parsed.getTime())) {
    return isoDate;
  }
  return parsed.toLocaleDateString('es-VE', {
    day: '2-digit',
    month: 'short',
  });
}

const ICON_SIZE = 18;
const ICON_STROKE_WIDTH = 1.75;

function SidebarIcon({ children }: { children: React.ReactNode }) {
  return (
    <svg
      className="sidebar-icon"
      width={ICON_SIZE}
      height={ICON_SIZE}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={ICON_STROKE_WIDTH}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {children}
    </svg>
  );
}

/** Left sidebar providing navigation and the student's real conversation history. */
export function ChatSidebar({
  id,
  isOpen = false,
  onClose,
  closeButtonRef,
  activeRoute = ROUTES.CONVERSATION,
  conversations,
  activeConversationId,
  onSelectConversation,
  onNewConversation,
  isCreatingConversation = false,
  onNavigate,
  onAddNotes,
  onNewMaterial,
  session = null,
  isLoggingOut = false,
  logoutError = false,
  onLogout,
}: ChatSidebarProps) {
  const accountName = session ? getAccountDisplayName(session.displayName, session.email) : null;
  const handleNotesClick = (): void => {
    if (onAddNotes) {
      onAddNotes();
      return;
    }
    onNavigate?.(ROUTES.NOTES);
  };

  const handleMaterialClick = (): void => {
    if (onNewMaterial) {
      onNewMaterial();
      return;
    }
    onNavigate?.(ROUTES.MATERIALS);
  };

  return (
    <aside
      id={id}
      className={isOpen ? 'chat-sidebar chat-sidebar-open' : 'chat-sidebar'}
      aria-label={SIDEBAR_COPY.REGION_LABEL}
    >
      {onClose ? (
        <div className="sidebar-drawer-header">
          <span className="sidebar-drawer-title">{APP_COPY.BRAND_NAME}</span>
          <button
            ref={closeButtonRef}
            type="button"
            className="sidebar-close-button"
            aria-label={SIDEBAR_COPY.CLOSE_MENU_LABEL}
            onClick={onClose}
          >
            <SidebarIcon>
              <path d="M18 6L6 18M6 6l12 12" />
            </SidebarIcon>
          </button>
        </div>
      ) : null}
      <button
        type="button"
        className="sidebar-new-chat-button"
        disabled={isCreatingConversation}
        onClick={onNewConversation}
      >
        <SidebarIcon>
          <path d="M12 5v14M5 12h14" />
        </SidebarIcon>
        <span>{SIDEBAR_COPY.NEW_CHAT_BUTTON}</span>
      </button>

      <div className="sidebar-actions">
        <h2 className="sidebar-section-title">{SIDEBAR_COPY.ACTIONS_HEADING}</h2>
        <button
          type="button"
          className={
            activeRoute === ROUTES.CONVERSATION
              ? 'sidebar-action-button sidebar-action-button-active'
              : 'sidebar-action-button'
          }
          aria-current={activeRoute === ROUTES.CONVERSATION ? 'page' : undefined}
          onClick={() => onNavigate?.(ROUTES.CONVERSATION)}
        >
          <SidebarIcon>
            <path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
          </SidebarIcon>
          <span>{SIDEBAR_COPY.CHAT_BUTTON}</span>
        </button>
        <button
          type="button"
          className={
            activeRoute === ROUTES.NOTES
              ? 'sidebar-action-button sidebar-action-button-active'
              : 'sidebar-action-button'
          }
          aria-current={activeRoute === ROUTES.NOTES ? 'page' : undefined}
          onClick={handleNotesClick}
        >
          <SidebarIcon>
            <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
            <path d="M14 2v6h6M12 18v-6M9 15h6" />
          </SidebarIcon>
          <span>{SIDEBAR_COPY.ADD_NOTES_BUTTON}</span>
        </button>
        <button
          type="button"
          className={
            activeRoute === ROUTES.MATERIALS
              ? 'sidebar-action-button sidebar-action-button-active'
              : 'sidebar-action-button'
          }
          aria-current={activeRoute === ROUTES.MATERIALS ? 'page' : undefined}
          onClick={handleMaterialClick}
        >
          <SidebarIcon>
            <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
            <path d="M17 8l-5-5-5 5M12 3v12" />
          </SidebarIcon>
          <span>{SIDEBAR_COPY.NEW_MATERIAL_BUTTON}</span>
        </button>
        <button
          type="button"
          className={
            activeRoute === ROUTES.RESOURCES
              ? 'sidebar-action-button sidebar-action-button-active'
              : 'sidebar-action-button'
          }
          aria-current={activeRoute === ROUTES.RESOURCES ? 'page' : undefined}
          onClick={() => onNavigate?.(ROUTES.RESOURCES)}
        >
          <SidebarIcon>
            <path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20" />
            <path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z" />
          </SidebarIcon>
          <span>{SIDEBAR_COPY.RESOURCES_BUTTON}</span>
        </button>
      </div>

      <div className="sidebar-history-section">
        <h2 className="sidebar-section-title">{SIDEBAR_COPY.HISTORY_HEADING}</h2>
        <nav className="sidebar-history-nav" aria-label={SIDEBAR_COPY.HISTORY_NAV_LABEL}>
          {conversations.length === 0 ? (
            <p className="sidebar-history-meta">{SIDEBAR_COPY.HISTORY_EMPTY}</p>
          ) : (
            conversations.map((item) => {
              const isActive = item.id === activeConversationId;
              const title = item.title?.trim() || SIDEBAR_COPY.UNTITLED_CONVERSATION;
              return (
                <button
                  key={item.id}
                  type="button"
                  className={
                    isActive
                      ? 'sidebar-history-item sidebar-history-item-active'
                      : 'sidebar-history-item'
                  }
                  aria-pressed={isActive}
                  onClick={() => onSelectConversation(item.id)}
                >
                  <span className="sidebar-history-title">{title}</span>
                  <span className="sidebar-history-meta">
                    {formatConversationMeta(item.updatedAt)}
                  </span>
                </button>
              );
            })
          )}
        </nav>
      </div>

      {session && accountName ? (
        <div
          className="sidebar-account"
          role="region"
          aria-label={APP_COPY.PROFILE_REGION_LABEL}
        >
          <div className="sidebar-account-profile">
            <span className="sidebar-account-avatar" aria-hidden="true">
              {getAccountInitials(accountName)}
            </span>
            <div className="sidebar-account-info">
              <span className="sidebar-account-name">{accountName}</span>
              <span className="sidebar-account-email">{session.email}</span>
            </div>
          </div>
          {onLogout ? (
            <button
              type="button"
              className="sidebar-logout-button"
              disabled={isLoggingOut}
              onClick={onLogout}
            >
              <SidebarIcon>
                <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
                <path d="M16 17l5-5-5-5" />
                <path d="M21 12H9" />
              </SidebarIcon>
              <span>{isLoggingOut ? APP_COPY.LOGOUT_BUSY : APP_COPY.LOGOUT_BUTTON}</span>
            </button>
          ) : null}
          {logoutError ? (
            <p className="sidebar-logout-error" role="alert">
              {APP_COPY.LOGOUT_ERROR}
            </p>
          ) : null}
        </div>
      ) : null}
    </aside>
  );
}
