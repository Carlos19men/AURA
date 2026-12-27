/** Dependency injection token for the conversations repository port. */
export const CONVERSATIONS_REPOSITORY = Symbol('CONVERSATIONS_REPOSITORY');

/** First sequence number assigned to a message in a new conversation. */
export const INITIAL_MESSAGE_SEQUENCE = 1;

/** Base route prefix for private conversation endpoints. */
export const CONVERSATIONS_ROUTE_PREFIX = 'conversations';

/** Route parameter name identifying a conversation UUID. */
export const CONVERSATION_ID_PARAM = 'conversationId';

/** Route segment for fetching a single conversation with its messages. */
export const CONVERSATION_DETAIL_ROUTE = `:${CONVERSATION_ID_PARAM}`;

/** Route segment for appending a message to a conversation. */
export const CONVERSATION_MESSAGES_ROUTE = `:${CONVERSATION_ID_PARAM}/messages`;

/** Route segment for listing persisted agent runs of a conversation. */
export const CONVERSATION_RUNS_ROUTE = `:${CONVERSATION_ID_PARAM}/runs`;

/** OpenAPI tag grouping private conversation endpoints. */
export const CONVERSATIONS_SWAGGER_TAG = 'Conversations';

/** Maximum character length accepted for an optional conversation title. */
export const CONVERSATION_TITLE_MAX_LENGTH = 200;

/** Minimum trimmed character length required for a user message. */
export const MESSAGE_CONTENT_MIN_LENGTH = 1;

/** Maximum trimmed character length accepted for a user message. */
export const MESSAGE_CONTENT_MAX_LENGTH = 10_000;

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

/** Stable, machine-readable error codes exposed by the conversations module. */
export const ConversationErrorCode = {
  CONVERSATION_NOT_FOUND: 'CONVERSATION_NOT_FOUND',
  CONVERSATION_INVALID_ID: 'CONVERSATION_INVALID_ID',
  CONVERSATION_VALIDATION_ERROR: 'CONVERSATION_VALIDATION_ERROR',
} as const;

export type ConversationErrorCode =
  (typeof ConversationErrorCode)[keyof typeof ConversationErrorCode];

/** Default human-readable message for every conversations error code. */
export const CONVERSATION_ERROR_MESSAGES: Record<ConversationErrorCode, string> = {
  [ConversationErrorCode.CONVERSATION_NOT_FOUND]: 'Conversation was not found.',
  [ConversationErrorCode.CONVERSATION_INVALID_ID]: 'Conversation ID must be a valid UUID.',
  [ConversationErrorCode.CONVERSATION_VALIDATION_ERROR]: 'Request payload validation failed.',
};

/** Standardized error response payload for conversations failures. */
export interface ConversationErrorBody {
  code: ConversationErrorCode;
  message: string;
  details?: Record<string, unknown>;
}
