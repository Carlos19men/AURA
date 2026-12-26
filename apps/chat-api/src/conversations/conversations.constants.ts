/** Dependency injection token for the conversations repository port. */
export const CONVERSATIONS_REPOSITORY = Symbol('CONVERSATIONS_REPOSITORY');

/** First sequence number assigned to a message in a new conversation. */
export const INITIAL_MESSAGE_SEQUENCE = 1;

/** Roles assignable to a chat user. */
export const ChatUserRole = {
  USER: 'USER',
  ADMIN: 'ADMIN',
} as const;

export type ChatUserRole = (typeof ChatUserRole)[keyof typeof ChatUserRole];

/** Roles assignable to a conversation message. */
export const ChatMessageRole = {
  USER: 'USER',
  ASSISTANT: 'ASSISTANT',
  SYSTEM: 'SYSTEM',
  TOOL: 'TOOL',
} as const;

export type ChatMessageRole = (typeof ChatMessageRole)[keyof typeof ChatMessageRole];
