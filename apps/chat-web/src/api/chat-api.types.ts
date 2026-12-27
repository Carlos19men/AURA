/** Message author roles returned by chat-api. */
export const ChatMessageRole = {
  USER: 'USER',
  ASSISTANT: 'ASSISTANT',
  SYSTEM: 'SYSTEM',
  TOOL: 'TOOL',
} as const;

export type ChatMessageRole = (typeof ChatMessageRole)[keyof typeof ChatMessageRole];

/** Summary representation of a private conversation. */
export interface ConversationSummary {
  id: string;
  ownerId: string;
  title: string | null;
  createdAt: string;
  updatedAt: string;
}

/** Persisted message ordered inside a conversation. */
export interface ConversationMessage {
  id: string;
  conversationId: string;
  role: ChatMessageRole;
  content: string;
  sequence: number;
  createdAt: string;
}

/** Conversation detail including its messages ordered by sequence ascending. */
export interface ConversationDetail extends ConversationSummary {
  messages: ConversationMessage[];
}

/** Standardized error payload returned by chat-api. */
export interface ApiErrorPayload {
  code?: string;
  message?: string;
  details?: Record<string, unknown>;
}
