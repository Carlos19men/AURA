import { useMemo, useState, type ReactNode, type RefObject } from 'react';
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

const ICON_SIZE = 20;
const SEARCH_ICON_SIZE = 17;
const ICON_STROKE_WIDTH = 1.6;
const MILLIS_PER_DAY = 86_400_000;
const DAYS_IN_WEEK = 7;

interface ConversationGroup {
  label: string;
  items: ConversationSummary[];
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

function getStartOfLocalDay(date: Date): number {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
}

function groupConversationsByDate(
  conversations: readonly ConversationSummary[],
  now: Date = new Date(),
): ConversationGroup[] {
  const todayStart = getStartOfLocalDay(now);
  const weekStart = todayStart - (DAYS_IN_WEEK - 1) * MILLIS_PER_DAY;

  const today: ConversationSummary[] = [];
  const thisWeek: ConversationSummary[] = [];
  const earlier: ConversationSummary[] = [];

  for (const item of conversations) {
    const parsed = new Date(item.updatedAt);
    if (Number.isNaN(parsed.getTime())) {
      earlier.push(item);
      continue;
    }
    const itemDay = getStartOfLocalDay(parsed);
    if (itemDay >= todayStart) {
      today.push(item);
    } else if (itemDay >= weekStart) {
      thisWeek.push(item);
    } else {
      earlier.push(item);
    }
  }

  const groups: ConversationGroup[] = [];
  if (today.length > 0) {
    groups.push({ label: SIDEBAR_COPY.GROUP_TODAY, items: today });
  }
  if (thisWeek.length > 0) {
    groups.push({ label: SIDEBAR_COPY.GROUP_THIS_WEEK, items: thisWeek });
  }
  if (earlier.length > 0) {
    groups.push({ label: SIDEBAR_COPY.GROUP_EARLIER, items: earlier });
  }
  return groups;
}

function RailIcon({
  children,
  size = ICON_SIZE,
}: {
  children: ReactNode;
  size?: number;
}) {
  return (
    <svg
      className="sidebar-icon"
      width={size}
      height={size}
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

/** Left desktop icon rail and searchable conversation list (drawer on mobile). */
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
  const [searchQuery, setSearchQuery] = useState('');
  const [isAccountOpen, setIsAccountOpen] = useState(false);
  const accountName = session ? getAccountDisplayName(session.displayName, session.email) : null;

  const filteredConversations = useMemo(() => {
    const normalized = searchQuery.trim().toLowerCase();
    if (!normalized) {
      return conversations;
    }
    return conversations.filter((item) => {
      const title = item.title?.trim() || SIDEBAR_COPY.UNTITLED_CONVERSATION;
      return title.toLowerCase().includes(normalized);
    });
  }, [conversations, searchQuery]);

  const groupedConversations = useMemo(
    () => groupConversationsByDate(filteredConversations),
    [filteredConversations],
  );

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
            <RailIcon>
              <path d="M18 6L6 18M6 6l12 12" />
            </RailIcon>
          </button>
        </div>
      ) : null}

      <nav className="icon-rail" aria-label={SIDEBAR_COPY.ACTIONS_HEADING}>
        <div className="rail-mark">
          <img
            className="rail-mark-logo"
            src="/ucab-isotipo.png"
            alt={SIDEBAR_COPY.LOGO_ALT}
          />
        </div>

        <button
          type="button"
          className={
            activeRoute === ROUTES.CONVERSATION ? 'rail-button rail-button-active' : 'rail-button'
          }
          aria-label={SIDEBAR_COPY.CHAT_BUTTON}
          title={SIDEBAR_COPY.CHAT_BUTTON}
          aria-current={activeRoute === ROUTES.CONVERSATION ? 'page' : undefined}
          onClick={() => onNavigate?.(ROUTES.CONVERSATION)}
        >
          <RailIcon>
            <path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12Z" />
          </RailIcon>
        </button>

        <button
          type="button"
          className={activeRoute === ROUTES.NOTES ? 'rail-button rail-button-active' : 'rail-button'}
          aria-label={SIDEBAR_COPY.ADD_NOTES_BUTTON}
          title={SIDEBAR_COPY.ADD_NOTES_BUTTON}
          aria-current={activeRoute === ROUTES.NOTES ? 'page' : undefined}
          onClick={handleNotesClick}
        >
          <RailIcon>
            <path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8zM14 3v5h5M9 13h6M9 17h4" />
          </RailIcon>
        </button>

        <button
          type="button"
          className={
            activeRoute === ROUTES.MATERIALS ? 'rail-button rail-button-active' : 'rail-button'
          }
          aria-label={SIDEBAR_COPY.NEW_MATERIAL_BUTTON}
          title={SIDEBAR_COPY.NEW_MATERIAL_BUTTON}
          aria-current={activeRoute === ROUTES.MATERIALS ? 'page' : undefined}
          onClick={handleMaterialClick}
        >
          <RailIcon>
            <path d="M12 16V4m0 0L7 9m5-5 5 5M5 20h14" />
          </RailIcon>
        </button>

        <button
          type="button"
          className={
            activeRoute === ROUTES.RESOURCES ? 'rail-button rail-button-active' : 'rail-button'
          }
          aria-label={SIDEBAR_COPY.RESOURCES_BUTTON}
          title={SIDEBAR_COPY.RESOURCES_BUTTON}
          aria-current={activeRoute === ROUTES.RESOURCES ? 'page' : undefined}
          onClick={() => onNavigate?.(ROUTES.RESOURCES)}
        >
          <RailIcon>
            <path d="M5 4h11a3 3 0 0 1 3 3v13H8a3 3 0 0 1-3-3zm0 13a3 3 0 0 1 3-3h11" />
          </RailIcon>
        </button>

        <button
          type="button"
          className={
            activeRoute === ROUTES.AGENDA ? 'rail-button rail-button-active' : 'rail-button'
          }
          aria-label={SIDEBAR_COPY.AGENDA_BUTTON}
          title={SIDEBAR_COPY.AGENDA_BUTTON}
          aria-current={activeRoute === ROUTES.AGENDA ? 'page' : undefined}
          onClick={() => onNavigate?.(ROUTES.AGENDA)}
        >
          <RailIcon>
            <rect x="3" y="5" width="18" height="16" rx="2" />
            <path d="M16 3v4M8 3v4M3 10h18" />
          </RailIcon>
        </button>

        {session && accountName ? (
          <div
            className="rail-end"
            role="region"
            aria-label={APP_COPY.PROFILE_REGION_LABEL}
            onBlur={(event) => {
              if (!event.currentTarget.contains(event.relatedTarget)) {
                setIsAccountOpen(false);
              }
            }}
            onKeyDown={(event) => {
              if (event.key === 'Escape') {
                setIsAccountOpen(false);
              }
            }}
          >
            {onLogout ? (
              <button
                type="button"
                className="rail-button"
                aria-label={isLoggingOut ? APP_COPY.LOGOUT_BUSY : APP_COPY.LOGOUT_BUTTON}
                title={isLoggingOut ? APP_COPY.LOGOUT_BUSY : APP_COPY.LOGOUT_BUTTON}
                disabled={isLoggingOut}
                onClick={onLogout}
              >
                <RailIcon>
                  <path d="M15 17l5-5-5-5m5 5H9m0-8H5a1 1 0 0 0-1 1v14a1 1 0 0 0 1 1h4" />
                </RailIcon>
              </button>
            ) : null}
            <div className="rail-account-trigger">
              <button
                type="button"
                className="rail-avatar rail-avatar-button"
                title={accountName}
                aria-label={accountName}
                aria-expanded={isAccountOpen}
                onClick={() => setIsAccountOpen((open) => !open)}
              >
                {getAccountInitials(accountName)}
              </button>
              <div
                className={
                  isAccountOpen
                    ? 'rail-account-popover rail-account-popover-open'
                    : 'rail-account-popover'
                }
              >
                <span className="rail-account-name">{accountName}</span>
                <span className="rail-account-email">{session.email}</span>
              </div>
            </div>
          </div>
        ) : null}
      </nav>

      <section className="chat-list" aria-label={SIDEBAR_COPY.HISTORY_NAV_LABEL}>
        <div className="chat-list-brand">
          <img
            className="chat-list-brand-logo"
            src="/ucab-logo.svg"
            alt={SIDEBAR_COPY.LOGO_ALT}
          />
        </div>
        <h2 className="chat-list-header">
          <span>{SIDEBAR_COPY.LIST_HEADING}</span>
          <button
            type="button"
            className="list-plus-button"
            aria-label={SIDEBAR_COPY.NEW_CHAT_BUTTON}
            title={SIDEBAR_COPY.NEW_CHAT_BUTTON}
            disabled={isCreatingConversation}
            onClick={onNewConversation}
          >
            <RailIcon>
              <path d="M12 5v14M5 12h14" />
            </RailIcon>
          </button>
        </h2>

        <label className="list-search">
          <RailIcon size={SEARCH_ICON_SIZE}>
            <circle cx="11" cy="11" r="7" />
            <path d="m20 20-4-4" />
          </RailIcon>
          <input
            type="search"
            className="list-search-input"
            aria-label={SIDEBAR_COPY.SEARCH_LABEL}
            placeholder={SIDEBAR_COPY.SEARCH_PLACEHOLDER}
            value={searchQuery}
            onChange={(event) => setSearchQuery(event.target.value)}
          />
        </label>

        {logoutError ? (
          <p className="sidebar-logout-error" role="alert">
            {APP_COPY.LOGOUT_ERROR}
          </p>
        ) : null}

        <div className="chat-list-items">
          {conversations.length === 0 ? (
            <p className="chat-list-empty">{SIDEBAR_COPY.HISTORY_EMPTY}</p>
          ) : groupedConversations.length === 0 ? (
            <p className="chat-list-empty">{SIDEBAR_COPY.SEARCH_EMPTY}</p>
          ) : (
            groupedConversations.map((group) => (
              <div key={group.label} className="chat-list-group">
                <h3 className="list-day">{group.label}</h3>
                {group.items.map((item) => {
                  const isActive = item.id === activeConversationId;
                  const title = item.title?.trim() || SIDEBAR_COPY.UNTITLED_CONVERSATION;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      className={
                        isActive ? 'list-chat-item list-chat-item-active' : 'list-chat-item'
                      }
                      aria-pressed={isActive}
                      onClick={() => onSelectConversation(item.id)}
                    >
                      {title}
                    </button>
                  );
                })}
              </div>
            ))
          )}
        </div>
      </section>
    </aside>
  );
}
