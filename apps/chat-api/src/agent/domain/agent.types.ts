import type { AuthenticatedUser } from '../../auth/domain/session.types.js';
import type {
  ConversationMessage,
  MessageCitation,
} from '../../conversations/domain/conversations.types.js';
import type { PublicStoredDocument } from '../../documents/domain/documents.types.js';
import type { AgentRunStatus, AgentToolResultStatus } from '../agent.constants.js';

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

/** Imported document alias exposed to the model without its SyncNotes material identifier. */
export interface AgentImportedDocument {
  documentId: string;
  documentName: string;
  status: string;
}

/** Server-resolved imported document and its authorized SyncNotes material identifier. */
export interface ResolvedImportedDocument extends AgentImportedDocument {
  importId: string;
  materialId: string;
}

/** Server-owned import reference captured after SyncNotes accepts an import. */
export interface AgentImportReferenceInput {
  documentId: string;
  documentName: string;
  operationId: string;
  statusUrl: string;
  materialId: string | null;
  status: string;
  errorCode: string | null;
  errorMessage: string | null;
  expiresAt: Date | null;
}

/** Sanitized audit record for a single tool execution. */
export interface RecordAgentToolCallInput {
  agentRunId: string;
  toolName: string;
  documentId: string | null;
  materialId: string | null;
  resultStatus: AgentToolResultStatus;
  errorCode: string | null;
  durationMs: number;
}

/** Live progress of a turn: a reasoning step, a tool being used, or a fragment of the answer. */
export type AgentProgressEvent =
  | { type: 'thinking' }
  | { type: 'tool'; name: string; status: 'running' | 'succeeded' | 'failed' }
  | { type: 'delta'; text: string };

/** Input required to execute one bounded assistant turn for a conversation. */
export interface ExecuteAgentTurnInput {
  /** Aborted when the student stops the answer; what was written so far becomes the reply. */
  signal?: AbortSignal;
  /** Reports what the agent is doing while the turn is still running. */
  onProgress?: (event: AgentProgressEvent) => void;
  conversationId: string;
  user: AuthenticatedUser;
  history: ConversationMessage[];
  recentDocuments?: PublicStoredDocument[];
  importedDocuments?: AgentImportedDocument[];
  resolveImportedDocument?: (documentId?: string) => Promise<ResolvedImportedDocument | null>;
  persistImportReference?: (input: AgentImportReferenceInput) => Promise<void>;
  persistAssistantMessage: (
    content: string,
    metadata?: AssistantMessageMetadata,
  ) => Promise<ConversationMessage>;
}

/** Output returned when an agent turn completes or the student stops it. */
export interface ExecuteAgentTurnResult {
  run: AgentRunRecord;
  assistantMessage: ConversationMessage;
  model: string | null;
}
