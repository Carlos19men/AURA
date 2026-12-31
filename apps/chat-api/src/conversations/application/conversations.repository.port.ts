import {
  AddMessageInput,
  ChatUser,
  ConversationMessage,
  ConversationSummary,
  ConversationWithMessages,
  CreateConversationInput,
  CreateImportReferenceInput,
  GetOrCreateUserInput,
  ImportReferenceRecord,
  UpdateImportReferenceStatusInput,
} from '../domain/conversations.types.js';

/** Persistence contract for chat users, conversations, ordered messages, and import references. */
export interface ConversationsRepositoryPort {
  getOrCreateUserByGoogleSub(input: GetOrCreateUserInput): Promise<ChatUser>;
  createConversation(input: CreateConversationInput): Promise<ConversationSummary>;
  listConversationsByOwner(ownerId: string): Promise<ConversationSummary[]>;
  addMessage(input: AddMessageInput): Promise<ConversationMessage | null>;
  getConversationWithMessages(
    conversationId: string,
    ownerId: string,
  ): Promise<ConversationWithMessages | null>;
  createImportReference(input: CreateImportReferenceInput): Promise<ImportReferenceRecord>;
  listImportReferencesByConversation(
    conversationId: string,
    ownerId: string,
  ): Promise<ImportReferenceRecord[]>;
  findImportReferenceById(
    importId: string,
    conversationId: string,
    ownerId: string,
  ): Promise<ImportReferenceRecord | null>;
  findImportReferenceByOperationId(
    operationId: string,
    ownerId: string,
  ): Promise<ImportReferenceRecord | null>;
  updateImportReferenceStatus(
    input: UpdateImportReferenceStatusInput,
  ): Promise<ImportReferenceRecord | null>;
}
