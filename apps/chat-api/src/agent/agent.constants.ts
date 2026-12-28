import { HttpStatus } from '@nestjs/common';

/** Dependency injection token for the agent runs persistence repository port. */
export const AGENT_RUNS_REPOSITORY = Symbol('AGENT_RUNS_REPOSITORY');

/** Lifecycle statuses persisted for an agent execution run. */
export const AgentRunStatus = {
  QUEUED: 'QUEUED',
  RUNNING: 'RUNNING',
  SUCCEEDED: 'SUCCEEDED',
  FAILED: 'FAILED',
  CANCELLED: 'CANCELLED',
} as const;

export type AgentRunStatus = (typeof AgentRunStatus)[keyof typeof AgentRunStatus];

/** Stable, machine-readable error codes emitted by the agent execution layer. */
export const AgentErrorCode = {
  AGENT_MAX_STEPS_EXCEEDED: 'AGENT_MAX_STEPS_EXCEEDED',
  AGENT_EXECUTION_FAILED: 'AGENT_EXECUTION_FAILED',
} as const;

export type AgentErrorCode = (typeof AgentErrorCode)[keyof typeof AgentErrorCode];

/** Human-readable error messages for agent-level failures. */
export const AGENT_ERROR_MESSAGES: Record<AgentErrorCode, string> = {
  [AgentErrorCode.AGENT_MAX_STEPS_EXCEEDED]:
    'The assistant exceeded the maximum allowed reasoning steps.',
  [AgentErrorCode.AGENT_EXECUTION_FAILED]:
    'The assistant failed to complete the request. Please try again.',
};

/** HTTP status codes mapped to agent-level failures. */
export const AGENT_ERROR_HTTP_STATUS: Record<AgentErrorCode, HttpStatus> = {
  [AgentErrorCode.AGENT_MAX_STEPS_EXCEEDED]: HttpStatus.UNPROCESSABLE_ENTITY,
  [AgentErrorCode.AGENT_EXECUTION_FAILED]: HttpStatus.INTERNAL_SERVER_ERROR,
};

/** System instruction guiding AURA's conversational responses. */
export const AURA_SYSTEM_PROMPT =
  'You are AURA, the academic assistant for UCAB students. Answer clearly and concisely in the same language as the student. Do not invent institutional schedules, grades, or course documents that have not been provided in the conversation.';
