import type { ConversationSummary } from '../api/chat-api.types';
import { SIDEBAR_COPY } from '../constants/copy';
import { ROUTES } from '../constants/routes';

/** Props for {@link ChatSidebar}. */
export interface ChatSidebarProps {
  activeRoute?: string;
  conversations: readonly ConversationSummary[];
  activeConversationId: string | null;
  onSelectConversation: (id: string) => void;
  onNewConversation: () => void;
  isCreatingConversation?: boolean;
  onNavigate?: (route: string) => void;
  onAddNotes?: () => void;
  onNewMaterial?: () => void;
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

/** Left sidebar providing navigation and the student's real conversation history. */
export function ChatSidebar({
  activeRoute = ROUTES.CONVERSATION,
  conversations,
  activeConversationId,
  onSelectConversation,
  onNewConversation,
  isCreatingConversation = false,
  onNavigate,
  onAddNotes,
  onNewMaterial,
}: ChatSidebarProps) {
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
    <aside className="chat-sidebar" aria-label={SIDEBAR_COPY.REGION_LABEL}>
      <div className="sidebar-actions">
        <h2 className="sidebar-section-title">{SIDEBAR_COPY.ACTIONS_HEADING}</h2>
        <button
          type="button"
          className="sidebar-action-button"
          disabled={isCreatingConversation}
          onClick={onNewConversation}
        >
          <span aria-hidden="true">+</span>
          <span>{SIDEBAR_COPY.NEW_CHAT_BUTTON}</span>
        </button>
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
          <span aria-hidden="true">+</span>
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
          <span aria-hidden="true">+</span>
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
          <span>{SIDEBAR_COPY.RESOURCES_BUTTON}</span>
        </button>
      </div>

      <div>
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
    </aside>
  );
}
