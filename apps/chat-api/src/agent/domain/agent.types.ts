import type { AuthenticatedUser } from '../../auth/domain/session.types.js';
import type {
  ConversationMessage,
  MessageCitation,
} from '../../conversations/domain/conversations.types.js';
import type { PublicStoredDocument } from '../../documents/domain/documents.types.js';
import type { AgentRunStatus } from '../agent.constants.js';

/** Persisted record of a single agent execution run linked to a conversation. */
export interface AgentRunRecord {
  id: string;
  conversationId: string;
  status: AgentRunStatus;
  startedAt: Date | null;
  finishedAt: Date | null;
  errorCode: string | null;
  createdAt: Date;
}

/** Configurable execution budgets applied to every agent turn. */
export interface AgentExecutionLimits {
  maxContextMessages: number;
  maxContextChars: number;
  timeoutMs: number;
  maxSteps: number;
  maxOutputTokens: number;
}

/** Optional consultation metadata persisted alongside the assistant reply. */
export interface AssistantMessageMetadata {
  answerStatus?: string | null;
  citations?: MessageCitation[] | null;
  limitations?: string[] | null;
}

/** Input required to execute one bounded assistant turn for a conversation. */
export interface ExecuteAgentTurnInput {
  conversationId: string;
  user: AuthenticatedUser;
  history: ConversationMessage[];
  recentDocuments?: PublicStoredDocument[];
  persistAssistantMessage: (
    content: string,
    metadata?: AssistantMessageMetadata,
  ) => Promise<ConversationMessage>;
}

/** Output returned when an agent turn completes successfully. */
export interface ExecuteAgentTurnResult {
  run: AgentRunRecord;
  assistantMessage: ConversationMessage;
  model: string;
}
