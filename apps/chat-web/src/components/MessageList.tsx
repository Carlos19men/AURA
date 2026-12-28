import { ChatMessageRole } from '../api/chat-api.types';
import type { ConversationMessage } from '../api/chat-api.types';
import { CONVERSATION_COPY } from '../constants/copy';

const MESSAGE_ITEM_CLASS: Record<ChatMessageRole, string> = {
  [ChatMessageRole.USER]: 'message-item message-item-user',
  [ChatMessageRole.ASSISTANT]: 'message-item message-item-assistant',
  [ChatMessageRole.SYSTEM]: 'message-item message-item-assistant',
  [ChatMessageRole.TOOL]: 'message-item message-item-assistant',
};

const MESSAGE_AUTHOR_LABEL: Record<ChatMessageRole, string> = {
  [ChatMessageRole.USER]: CONVERSATION_COPY.AUTHOR_USER,
  [ChatMessageRole.ASSISTANT]: CONVERSATION_COPY.AUTHOR_ASSISTANT,
  [ChatMessageRole.SYSTEM]: CONVERSATION_COPY.AUTHOR_SYSTEM,
  [ChatMessageRole.TOOL]: CONVERSATION_COPY.AUTHOR_SYSTEM,
};

/** Props for the {@link MessageList} component. */
export interface MessageListProps {
  messages: ConversationMessage[];
}

/** Renders persisted conversation messages styled by role, or an empty notice. */
export function MessageList({ messages }: MessageListProps) {
  if (messages.length === 0) {
    return <p className="helper-text">{CONVERSATION_COPY.EMPTY}</p>;
  }

  return (
    <ul className="message-list" aria-label={CONVERSATION_COPY.MESSAGE_LIST_LABEL}>
      {messages.map((message) => (
        <li key={message.id} className={MESSAGE_ITEM_CLASS[message.role]}>
          <span className="message-author">{MESSAGE_AUTHOR_LABEL[message.role]}</span>
          <p className="message-content">{message.content}</p>
        </li>
      ))}
    </ul>
  );
}
