import {
  AddMessageInput,
  ChatUser,
  ConversationMessage,
  ConversationSummary,
  ConversationWithMessages,
  CreateConversationInput,
  GetOrCreateUserInput,
} from '../domain/conversations.types.js';

/** Persistence contract for chat users, conversations, and ordered messages. */
export interface ConversationsRepositoryPort {
  getOrCreateUserByGoogleSub(input: GetOrCreateUserInput): Promise<ChatUser>;
  createConversation(input: CreateConversationInput): Promise<ConversationSummary>;
  listConversationsByOwner(ownerId: string): Promise<ConversationSummary[]>;
  addMessage(input: AddMessageInput): Promise<ConversationMessage | null>;
  getConversationWithMessages(
    conversationId: string,
    ownerId: string,
  ): Promise<ConversationWithMessages | null>;
}
