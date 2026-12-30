import { MOCK_CHAT_HISTORY, SIDEBAR_COPY } from '../constants/copy';
import { ROUTES } from '../constants/routes';

/** Props for {@link ChatSidebar}. */
export interface ChatSidebarProps {
  activeRoute?: string;
  activeHistoryId: string;
  onSelectHistory: (id: string) => void;
  onNavigate?: (route: string) => void;
  onAddNotes?: () => void;
  onNewMaterial?: () => void;
}

/** Left sidebar providing navigation to chat, notes, materials, and resources above mocked chat history. */
export function ChatSidebar({
  activeRoute = ROUTES.CONVERSATION,
  activeHistoryId,
  onSelectHistory,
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
          {MOCK_CHAT_HISTORY.map((item) => {
            const isActive = item.id === activeHistoryId;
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
                onClick={() => onSelectHistory(item.id)}
              >
                <span className="sidebar-history-title">{item.title}</span>
                <span className="sidebar-history-meta">{item.meta}</span>
              </button>
            );
          })}
        </nav>
      </div>
    </aside>
  );
}
