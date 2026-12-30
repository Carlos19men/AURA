import type { ConfirmationStatus } from '../../../generated/client/index.js';

/** Persisted confirmation projection returned by the confirmations repository. */
export interface ConfirmationRecord {
  id: string;
  userId: string;
  agentRunId: string | null;
  operation: string;
  /** Exact action parameters; `null` only for records created before they were stored. */
  parameters: Record<string, unknown> | null;
  parametersHash: string;
  parametersVersion: string;
  status: ConfirmationStatus;
  expiresAt: Date;
  resolvedAt: Date | null;
  consumedAt: Date | null;
  consumedIdempotencyKey: string | null;
  createdAt: Date;
}

/** Input required to persist a new pending confirmation record. */
export interface CreateConfirmationInput {
  userId: string;
  agentRunId?: string | null;
  operation: string;
  parameters: Record<string, unknown>;
  parametersHash: string;
  parametersVersion: string;
  expiresAt: Date;
}

/** Parameters for atomically transitioning a PENDING confirmation. */
export interface ResolveConfirmationInput {
  id: string;
  userId: string;
  nextStatus: ConfirmationStatus;
  resolvedAt: Date;
  now: Date;
}

/** Parameters for atomically consuming a CONFIRMED unexpired confirmation. */
export interface ConsumeConfirmationInput {
  id: string;
  userId: string;
  operation: string;
  parametersHash: string;
  parametersVersion: string;
  idempotencyKey: string | null;
  now: Date;
}

/** Persistence port encapsulating confirmation storage and atomic transitions. */
export interface ConfirmationsRepositoryPort {
  create(input: CreateConfirmationInput): Promise<ConfirmationRecord>;
  /** Returns whether the agent run exists in a conversation owned by the user. */
  isAgentRunOwnedBy(agentRunId: string, userId: string): Promise<boolean>;
  findById(id: string): Promise<ConfirmationRecord | null>;
  markExpiredIfActive(id: string, now: Date): Promise<boolean>;
  resolveIfPending(
    input: ResolveConfirmationInput,
  ): Promise<ConfirmationRecord | null>;
  consumeIfConfirmed(
    input: ConsumeConfirmationInput,
  ): Promise<ConfirmationRecord | null>;
}
