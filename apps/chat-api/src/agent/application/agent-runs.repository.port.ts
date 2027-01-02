import type { AgentRunRecord, RecordAgentToolCallInput } from '../domain/agent.types.js';

/** Persistence contract for tracking agent execution lifecycle states. */
export interface AgentRunsRepositoryPort {
  createRun(conversationId: string): Promise<AgentRunRecord>;
  markRunning(runId: string, startedAt: Date): Promise<AgentRunRecord>;
  markSucceeded(runId: string, finishedAt: Date): Promise<AgentRunRecord>;
  markFailed(runId: string, finishedAt: Date, errorCode: string): Promise<AgentRunRecord>;
  markCancelled(runId: string, finishedAt: Date): Promise<AgentRunRecord>;
  listRunsByConversation(conversationId: string, ownerId: string): Promise<AgentRunRecord[]>;
  recordToolCall(input: RecordAgentToolCallInput): Promise<void>;
}
