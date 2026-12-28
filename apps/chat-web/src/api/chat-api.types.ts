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

/** Lifecycle statuses persisted for an agent execution run. */
export const AgentRunStatus = {
  QUEUED: 'QUEUED',
  RUNNING: 'RUNNING',
  SUCCEEDED: 'SUCCEEDED',
  FAILED: 'FAILED',
  CANCELLED: 'CANCELLED',
} as const;

export type AgentRunStatus = (typeof AgentRunStatus)[keyof typeof AgentRunStatus];

/** Persisted agent execution run returned by chat-api. */
export interface AgentRun {
  id: string;
  conversationId: string;
  status: AgentRunStatus;
  startedAt: string | null;
  finishedAt: string | null;
  errorCode: string | null;
  createdAt: string;
}

/** Envelope returned by POST /conversations/:conversationId/messages. */
export interface SendMessageResponse {
  userMessage: ConversationMessage;
  assistantMessage: ConversationMessage;
  agentRun: AgentRun;
}

/** Machine-readable LLM and agent error codes returned by chat-api. */
export const LlmErrorCode = {
  LLM_NOT_CONFIGURED: 'LLM_NOT_CONFIGURED',
  LLM_QUOTA_EXCEEDED: 'LLM_QUOTA_EXCEEDED',
  LLM_TIMEOUT: 'LLM_TIMEOUT',
  LLM_PROVIDER_AUTH_ERROR: 'LLM_PROVIDER_AUTH_ERROR',
  LLM_PROVIDER_UNAVAILABLE: 'LLM_PROVIDER_UNAVAILABLE',
  LLM_EMPTY_RESPONSE: 'LLM_EMPTY_RESPONSE',
  AGENT_MAX_STEPS_EXCEEDED: 'AGENT_MAX_STEPS_EXCEEDED',
  AGENT_EXECUTION_FAILED: 'AGENT_EXECUTION_FAILED',
} as const;

export type LlmErrorCode = (typeof LlmErrorCode)[keyof typeof LlmErrorCode];

/** Standardized error payload returned by chat-api. */
export interface ApiErrorPayload {
  code?: string;
  message?: string;
  details?: Record<string, unknown>;
}
