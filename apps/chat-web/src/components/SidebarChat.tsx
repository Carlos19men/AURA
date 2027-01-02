import { useState } from 'react';
import type { KeyboardEvent } from 'react';
import type { ConversationSummary } from '../api/chat-api.types';
import { CONVERSATION_TITLE_MAX_LENGTH } from '../constants/config';
import { SIDEBAR_COPY } from '../constants/copy';
import { Icon } from './Icon';

/** Props for {@link SidebarChat}. */
export interface SidebarChatProps {
  conversation: ConversationSummary;
  isActive: boolean;
  onSelect: (conversationId: string) => void;
  onRename?: (conversationId: string, title: string) => Promise<boolean>;
  onRequestDelete?: (conversation: ConversationSummary) => void;
}

/** One chat of the history, with its name editable in place. */
export function SidebarChat({
  conversation,
  isActive,
  onSelect,
  onRename,
  onRequestDelete,
}: SidebarChatProps) {
  const title = conversation.title?.trim() || SIDEBAR_COPY.UNTITLED_CONVERSATION;
  const [draft, setDraft] = useState<string | null>(null);
  const [hasError, setHasError] = useState(false);

  const save = async (): Promise<void> => {
    const nextTitle = draft?.trim();
    setDraft(null);
    setHasError(false);
    if (nextTitle && nextTitle !== title) {
      setHasError((await onRename?.(conversation.id, nextTitle)) === false);
    }
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLInputElement>): void => {
    if (event.key === 'Enter') {
      event.preventDefault();
      void save();
    }
    if (event.key === 'Escape') {
      // Escape also closes the menu on a phone.
      event.stopPropagation();
      setDraft(null);
    }
  };

  if (draft !== null) {
    return (
      <input
        className="input sidebar-chat-input"
        aria-label={SIDEBAR_COPY.RENAME_INPUT_LABEL}
        value={draft}
        maxLength={CONVERSATION_TITLE_MAX_LENGTH}
        autoFocus
        onFocus={(event) => event.target.select()}
        onChange={(event) => setDraft(event.target.value)}
        onKeyDown={handleKeyDown}
        onBlur={() => void save()}
      />
    );
  }

  return (
    <>
      <div className="sidebar-chat-row">
        <button
          type="button"
          className="sidebar-chat"
          aria-pressed={isActive}
          title={title}
          onClick={() => onSelect(conversation.id)}
        >
          {title}
        </button>
        <span className="sidebar-chat-actions">
          {onRename ? (
            <button
              type="button"
              className="icon-button"
              aria-label={`${SIDEBAR_COPY.RENAME_BUTTON}: ${title}`}
              title={SIDEBAR_COPY.RENAME_BUTTON}
              onClick={() => setDraft(title)}
            >
              <Icon name="edit" size={15} />
            </button>
          ) : null}
          {onRequestDelete ? (
            <button
              type="button"
              className="icon-button"
              aria-label={`${SIDEBAR_COPY.DELETE_BUTTON}: ${title}`}
              title={SIDEBAR_COPY.DELETE_BUTTON}
              onClick={() => onRequestDelete(conversation)}
            >
              <Icon name="trash" size={15} />
            </button>
          ) : null}
        </span>
      </div>
      {hasError ? (
        <p className="error-text" role="alert">
          {SIDEBAR_COPY.RENAME_ERROR}
        </p>
      ) : null}
    </>
  );
}
