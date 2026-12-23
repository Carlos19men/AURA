import { CONVERSATION_COPY } from '../constants/copy';
import { MessageRole } from '../demo/sample-messages';
import type { ChatMessage } from '../demo/sample-messages';

const MESSAGE_ITEM_CLASS: Record<MessageRole, string> = {
  [MessageRole.USER]: 'message-item message-item-user',
  [MessageRole.ASSISTANT]: 'message-item message-item-assistant',
};

const MESSAGE_AUTHOR_LABEL: Record<MessageRole, string> = {
  [MessageRole.USER]: CONVERSATION_COPY.AUTHOR_USER,
  [MessageRole.ASSISTANT]: CONVERSATION_COPY.AUTHOR_ASSISTANT,
};

/** Props for the MessageList component. */
export interface MessageListProps {
  messages: ChatMessage[];
}

/** Renders a list of chat messages styled by role. */
export function MessageList({ messages }: MessageListProps) {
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
