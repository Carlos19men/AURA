import { ChatMessageRole, ChatUserRole, NotesImportStatus } from '../conversations.constants.js';

/** Chat user persisted by the chat platform. */
export interface ChatUser {
  id: string;
  googleSub: string;
  email: string;
  displayName: string | null;
  role: ChatUserRole;
  createdAt: Date;
  updatedAt: Date;
}

/** Input required to retrieve or create a user by Google subject identifier. */
export interface GetOrCreateUserInput {
  googleSub: string;
  email: string;
  displayName?: string | null;
}

/** Conversation owned by a single chat user. */
export interface ConversationSummary {
  id: string;
  ownerId: string;
  title: string | null;
  createdAt: Date;
  updatedAt: Date;
}

/** Input required to create a new conversation. */
export interface CreateConversationInput {
  ownerId: string;
  title?: string | null;
}

/** Sanitized verifiable citation persisted alongside an assistant notes consultation reply. */
export interface MessageCitation {
  materialId: string;
  fragmentId?: string;
  blockId?: string;
  versionId?: string;
  versionNumber?: number;
  title: string;
  subjectId?: string;
  periodId?: string;
  locator?: string;
  excerpt?: string;
  documentId?: string | null;
  contributorName?: string | null;
  url?: string;
}

/** Single ordered message within a conversation. */
export interface ConversationMessage {
  id: string;
  conversationId: string;
  role: ChatMessageRole;
  content: string;
  sequence: number;
  answerStatus?: string | null;
  citations?: MessageCitation[] | null;
  limitations?: string[] | null;
  createdAt: Date;
}

/** Input required to append a message to a conversation owned by ownerId. */
export interface AddMessageInput {
  conversationId: string;
  ownerId: string;
  role: ChatMessageRole;
  content: string;
  answerStatus?: string | null;
  citations?: MessageCitation[] | null;
  limitations?: string[] | null;
}

/** Conversation along with its messages ordered by sequence ascending. */
export interface ConversationWithMessages extends ConversationSummary {
  messages: ConversationMessage[];
}

/** Persisted import reference tracking an asynchronous Grupo 1 SyncNotes import operation. */
export interface ImportReferenceRecord {
  id: string;
  ownerId: string;
  /** Null once the conversation it was imported from is deleted. */
  conversationId: string | null;
  documentId: string;
  documentName: string;
  service: string;
  operationId: string;
  statusUrl: string;
  materialId: string | null;
  status: NotesImportStatus;
  errorCode: string | null;
  errorMessage: string | null;
  expiresAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

/** Sanitized public import reference returned by conversation SyncNotes import endpoints. */
export interface PublicImportReference {
  importId: string;
  documentId: string;
  documentName: string;
  operationId: string;
  statusUrl: string;
  materialId: string | null;
  status: NotesImportStatus;
  errorCode: string | null;
  errorMessage: string | null;
  expiresAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

/** Input required to persist a newly accepted SyncNotes import reference. */
export interface CreateImportReferenceInput {
  ownerId: string;
  conversationId: string;
  documentId: string;
  documentName: string;
  service: string;
  operationId: string;
  statusUrl: string;
  materialId: string | null;
  status: NotesImportStatus;
  errorCode: string | null;
  errorMessage: string | null;
  expiresAt: Date | null;
}

/** Input required to persist refreshed status fields for an owned import reference. */
export interface UpdateImportReferenceStatusInput {
  id: string;
  conversationId: string;
  ownerId: string;
  status: NotesImportStatus;
  statusUrl: string;
  materialId: string | null;
  errorCode: string | null;
  errorMessage: string | null;
  expiresAt: Date | null;
}
