import { USER_RATE_LIMIT_NAME } from '../common/rate-limit/rate-limit.constants.js';

/** Dependency injection token for the conversations repository port. */
export const CONVERSATIONS_REPOSITORY = Symbol('CONVERSATIONS_REPOSITORY');

/** First sequence number assigned to a message in a new conversation. */
export const INITIAL_MESSAGE_SEQUENCE = 1;

/** Base route prefix for private conversation endpoints. */
export const CONVERSATIONS_ROUTE_PREFIX = 'conversations';

/** Route parameter name identifying a conversation UUID. */
export const CONVERSATION_ID_PARAM = 'conversationId';

/** Route parameter name identifying a persisted import reference UUID. */
export const IMPORT_ID_PARAM = 'importId';

/** Route segment for fetching a single conversation with its messages. */
export const CONVERSATION_DETAIL_ROUTE = `:${CONVERSATION_ID_PARAM}`;

/** Route segment for appending a message to a conversation. */
export const CONVERSATION_MESSAGES_ROUTE = `:${CONVERSATION_ID_PARAM}/messages`;

/** Route segment for stopping the answer being written in a conversation. */
export const CONVERSATION_STOP_ROUTE = `:${CONVERSATION_ID_PARAM}/messages/stop`;

/** Route segment for listing persisted agent runs of a conversation. */
export const CONVERSATION_RUNS_ROUTE = `:${CONVERSATION_ID_PARAM}/runs`;

/** Route segment for consulting private SyncNotes notes within a conversation. */
export const CONVERSATION_SYNCNOTES_CONSULTATIONS_ROUTE = `:${CONVERSATION_ID_PARAM}/g1/syncnotes/consultations`;

/** Route segment for creating and listing private SyncNotes import references within a conversation. */
export const CONVERSATION_SYNCNOTES_IMPORTS_ROUTE = `:${CONVERSATION_ID_PARAM}/g1/syncnotes/imports`;

/** Route segment for refreshing the status of a persisted SyncNotes import reference. */
export const CONVERSATION_SYNCNOTES_IMPORT_STATUS_ROUTE = `:${CONVERSATION_ID_PARAM}/g1/syncnotes/imports/:${IMPORT_ID_PARAM}/status`;

/** Service identifier recorded on SyncNotes import references. */
export const IMPORT_SERVICE_SYNCNOTES = 'g1.syncnotes';

/** Fallback SyncNotes purpose when a document was uploaded with a non-SyncNotes purpose. */
export const DEFAULT_NOTES_IMPORT_PURPOSE = 'study';

/** Normalized asynchronous status values for SyncNotes material imports. */
export const NotesImportStatus = {
  QUEUED: 'queued',
  PROCESSING: 'processing',
  SUCCEEDED: 'succeeded',
  FAILED: 'failed',
} as const;

export type NotesImportStatus = (typeof NotesImportStatus)[keyof typeof NotesImportStatus];

/** OpenAPI tag grouping private conversation endpoints. */
export const CONVERSATIONS_SWAGGER_TAG = 'Conversations';

/** Maximum character length accepted for an optional conversation title. */
export const CONVERSATION_TITLE_MAX_LENGTH = 200;

/** Maximum character length of a title taken from the first question. */
export const AUTOMATIC_TITLE_MAX_LENGTH = 60;

/** Minimum trimmed character length required for a user message. */
export const MESSAGE_CONTENT_MIN_LENGTH = 1;

/** Maximum trimmed character length accepted for a user message. */
export const MESSAGE_CONTENT_MAX_LENGTH = 10_000;

/** Throttler bucket name applied to the message sending route. */
export const MESSAGE_RATE_LIMIT_NAME = USER_RATE_LIMIT_NAME;

/** Rate-limit window in milliseconds for sending messages (1 minute). */
export const MESSAGE_RATE_LIMIT_TTL_MS = 60_000;

/** Maximum number of messages an authenticated user may send per rate-limit window. */
export const MESSAGE_RATE_LIMIT_MAX = 20;

/** Minimum trimmed character length required for a SyncNotes consultation question. */
export const SYNCNOTES_QUESTION_MIN_LENGTH = 1;

/** Maximum trimmed character length accepted for a SyncNotes consultation question. */
export const SYNCNOTES_QUESTION_MAX_LENGTH = 2_000;

/** Minimum value accepted for maxCitations when consulting SyncNotes. */
export const SYNCNOTES_MAX_CITATIONS_MIN = 1;

/** Maximum value accepted for maxCitations when consulting SyncNotes. */
export const SYNCNOTES_MAX_CITATIONS_MAX = 10;

/** Answer status values emitted by SyncNotes consultations. */
export const NotesAnswerStatus = {
  ANSWERED: 'answered',
  INSUFFICIENT_EVIDENCE: 'insufficient_evidence',
} as const;

export type NotesAnswerStatus = (typeof NotesAnswerStatus)[keyof typeof NotesAnswerStatus];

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
  IMPORT_NOT_FOUND: 'IMPORT_NOT_FOUND',
  IMPORT_INVALID_ID: 'IMPORT_INVALID_ID',
  MESSAGE_RATE_LIMIT_EXCEEDED: 'MESSAGE_RATE_LIMIT_EXCEEDED',
} as const;

export type ConversationErrorCode =
  (typeof ConversationErrorCode)[keyof typeof ConversationErrorCode];

/** Default human-readable message for every conversations error code. */
export const CONVERSATION_ERROR_MESSAGES: Record<ConversationErrorCode, string> = {
  [ConversationErrorCode.CONVERSATION_NOT_FOUND]: 'Conversation was not found.',
  [ConversationErrorCode.CONVERSATION_INVALID_ID]: 'Conversation ID must be a valid UUID.',
  [ConversationErrorCode.CONVERSATION_VALIDATION_ERROR]: 'Request payload validation failed.',
  [ConversationErrorCode.IMPORT_NOT_FOUND]: 'Import reference was not found.',
  [ConversationErrorCode.IMPORT_INVALID_ID]: 'Import ID must be a valid UUID.',
  [ConversationErrorCode.MESSAGE_RATE_LIMIT_EXCEEDED]:
    'Message rate limit exceeded. Please wait before sending more messages.',
};

/** Standardized error response payload for conversations failures. */
export interface ConversationErrorBody {
  code: ConversationErrorCode;
  message: string;
  details?: Record<string, unknown>;
}
