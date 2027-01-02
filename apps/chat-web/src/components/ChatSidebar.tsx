import { useCallback, useMemo, useState, type RefObject } from 'react';
import type { ConversationSummary, SessionSummary } from '../api/chat-api.types';
import { APP_COPY, SIDEBAR_COPY } from '../constants/copy';
import { ROUTES } from '../constants/routes';
import { getAccountInitials, getAccountName, isAdmin } from '../utils/account';
import { ConfirmDeleteDialog } from './ConfirmDeleteDialog';
import { Icon, type IconName } from './Icon';
import { SidebarChat } from './SidebarChat';
import { Bone } from './Skeleton';

/** Props for {@link ChatSidebar}. */
export interface ChatSidebarProps {
  id?: string;
  isOpen?: boolean;
  onClose?: () => void;
  closeButtonRef?: RefObject<HTMLButtonElement | null>;
  activeRoute?: string;
  conversations: readonly ConversationSummary[];
  isLoading?: boolean;
  activeConversationId: string | null;
  onSelectConversation: (id: string) => void;
  onRenameConversation?: (id: string, title: string) => Promise<boolean>;
  onDeleteConversation?: (id: string) => Promise<boolean>;
  onNewConversation: () => void;
  isCreatingConversation?: boolean;
  onNavigate?: (route: string) => void;
  session?: SessionSummary | null;
  isLoggingOut?: boolean;
  logoutError?: boolean;
  onLogout?: () => void;
}

const SKELETON_CHAT_WIDTHS = [20, 15, 24, 18];
const MILLIS_PER_DAY = 86_400_000;
const DAYS_IN_WEEK = 7;

interface NavItem {
  route: string;
  label: string;
  icon: IconName;
}

const ADMIN_NAV_ITEM: NavItem = {
  route: ROUTES.ADMIN,
  label: SIDEBAR_COPY.ADMIN_BUTTON,
  icon: 'edit',
};

const NAV_ITEMS: readonly NavItem[] = [
  { route: ROUTES.CONVERSATION, label: SIDEBAR_COPY.CHAT_BUTTON, icon: 'chat' },
  { route: ROUTES.NOTES, label: SIDEBAR_COPY.ADD_NOTES_BUTTON, icon: 'notes' },
  { route: ROUTES.MATERIALS, label: SIDEBAR_COPY.NEW_MATERIAL_BUTTON, icon: 'files' },
  { route: ROUTES.SCHEDULE, label: 'Importar horario', icon: 'attach' },
  { route: ROUTES.AGENDA, label: SIDEBAR_COPY.AGENDA_BUTTON, icon: 'agenda' },
  { route: ROUTES.RESOURCES, label: SIDEBAR_COPY.RESOURCES_BUTTON, icon: 'resources' },
];

interface ConversationGroup {
  label: string;
  items: ConversationSummary[];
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

/** Single sidebar with navigation, conversation history, and account (drawer on mobile). */
export function ChatSidebar({
  id,
  isOpen = false,
  onClose,
  closeButtonRef,
  activeRoute = ROUTES.CONVERSATION,
  conversations,
  isLoading = false,
  activeConversationId,
  onSelectConversation,
  onRenameConversation,
  onDeleteConversation,
  onNewConversation,
  isCreatingConversation = false,
  onNavigate,
  session = null,
  isLoggingOut = false,
  logoutError = false,
  onLogout,
}: ChatSidebarProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [pendingDelete, setPendingDelete] = useState<ConversationSummary | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const closeDeleteDialog = useCallback((): void => {
    setPendingDelete(null);
    setDeleteError(null);
  }, []);

  const confirmDelete = async (): Promise<void> => {
    if (!pendingDelete || !onDeleteConversation) {
      return;
    }
    setIsDeleting(true);
    setDeleteError(null);
    const wasDeleted = await onDeleteConversation(pendingDelete.id);
    setIsDeleting(false);
    if (wasDeleted) {
      closeDeleteDialog();
    } else {
      setDeleteError(SIDEBAR_COPY.DELETE_ERROR);
    }
  };

  const accountName = session ? getAccountName(session.displayName, session.email) : null;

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

  const navItems = isAdmin(session) ? [...NAV_ITEMS, ADMIN_NAV_ITEM] : NAV_ITEMS;
  const isHistoryLoading = isLoading && conversations.length === 0;
  const logoutLabel = isLoggingOut ? APP_COPY.LOGOUT_BUSY : APP_COPY.LOGOUT_BUTTON;

  return (
    <aside
      id={id}
      className={isOpen ? 'chat-sidebar chat-sidebar-open' : 'chat-sidebar'}
      aria-label={SIDEBAR_COPY.REGION_LABEL}
    >
      <div className="sidebar-brand">
        <img className="brand-mark" src={APP_COPY.BRAND_MARK_PATH} alt={APP_COPY.BRAND_NAME} />
        {onClose ? (
          <button
            ref={closeButtonRef}
            type="button"
            className="icon-button sidebar-close"
            aria-label={SIDEBAR_COPY.CLOSE_MENU_LABEL}
            onClick={onClose}
          >
            <Icon name="close" />
          </button>
        ) : null}
      </div>

      <button
        type="button"
        className="button button-secondary sidebar-new-chat"
        disabled={isCreatingConversation}
        onClick={onNewConversation}
      >
        <Icon name="plus" />
        {SIDEBAR_COPY.NEW_CHAT_BUTTON}
      </button>

      <nav className="sidebar-nav" aria-label={SIDEBAR_COPY.ACTIONS_HEADING}>
        {navItems.map(({ route, label, icon }) => (
          <button
            key={route}
            type="button"
            className="sidebar-link"
            aria-current={activeRoute === route ? 'page' : undefined}
            onClick={() => onNavigate?.(route)}
          >
            <Icon name={icon} />
            {label}
          </button>
        ))}
      </nav>

      <section className="sidebar-history" aria-label={SIDEBAR_COPY.HISTORY_NAV_LABEL}>
        <label className="sidebar-search">
          <Icon name="search" />
          <input
            type="search"
            aria-label={SIDEBAR_COPY.SEARCH_LABEL}
            placeholder={SIDEBAR_COPY.SEARCH_PLACEHOLDER}
            value={searchQuery}
            onChange={(event) => setSearchQuery(event.target.value)}
          />
        </label>

        <div className="sidebar-chats">
          {isHistoryLoading ? (
            <div className="skeleton" aria-hidden="true">
              <p className="sidebar-day">
                <Bone width={6} />
              </p>
              {SKELETON_CHAT_WIDTHS.map((width) => (
                <span key={width} className="sidebar-chat">
                  <Bone width={width} />
                </span>
              ))}
            </div>
          ) : null}
          {!isHistoryLoading && groupedConversations.length === 0 ? (
            <p className="helper-text">
              {conversations.length === 0 ? SIDEBAR_COPY.HISTORY_EMPTY : SIDEBAR_COPY.SEARCH_EMPTY}
            </p>
          ) : null}
          {groupedConversations.map((group) => (
            <div key={group.label}>
              <h2 className="sidebar-day">{group.label}</h2>
              {group.items.map((item) => (
                <SidebarChat
                  key={item.id}
                  conversation={item}
                  isActive={item.id === activeConversationId}
                  onSelect={onSelectConversation}
                  onRename={onRenameConversation}
                  onRequestDelete={onDeleteConversation ? setPendingDelete : undefined}
                />
              ))}
            </div>
          ))}
        </div>
      </section>

      {logoutError ? (
        <p className="error-text" role="alert">
          {APP_COPY.LOGOUT_ERROR}
        </p>
      ) : null}

      {!session && isLoading ? (
        <div className="sidebar-account" aria-hidden="true">
          <span className="avatar bone" />
        </div>
      ) : null}
      {session && accountName ? (
        <div className="sidebar-account" role="region" aria-label={APP_COPY.PROFILE_REGION_LABEL}>
          <span className="account-identity" title={`${accountName}\n${session.email}`}>
            <span className="avatar" aria-hidden="true">
              {getAccountInitials(accountName)}
            </span>
            <span className="account-text">
              <span className="account-name">{accountName}</span>
              <span className="account-email">{session.email}</span>
            </span>
          </span>
          {onLogout ? (
            <button
              type="button"
              className="icon-button"
              aria-label={logoutLabel}
              title={logoutLabel}
              disabled={isLoggingOut}
              onClick={onLogout}
            >
              <Icon name="logout" />
            </button>
          ) : null}
        </div>
      ) : null}

      {pendingDelete ? (
        <ConfirmDeleteDialog
          itemName={pendingDelete.title?.trim() || SIDEBAR_COPY.UNTITLED_CONVERSATION}
          copy={SIDEBAR_COPY}
          isDeleting={isDeleting}
          error={deleteError}
          onCancel={closeDeleteDialog}
          onConfirm={() => void confirmDelete()}
        />
      ) : null}
    </aside>
  );
}
