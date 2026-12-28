import type { ConversationMessage } from '../../conversations/domain/conversations.types.js';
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

/** Input required to execute one bounded assistant turn for a conversation. */
export interface ExecuteAgentTurnInput {
  conversationId: string;
  history: ConversationMessage[];
  persistAssistantMessage: (content: string) => Promise<ConversationMessage>;
}

/** Output returned when an agent turn completes successfully. */
export interface ExecuteAgentTurnResult {
  run: AgentRunRecord;
  assistantMessage: ConversationMessage;
  model: string;
}
