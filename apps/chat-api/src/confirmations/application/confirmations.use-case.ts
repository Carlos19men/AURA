import { HttpException, Inject, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ConfirmationStatus } from '../../../generated/client/index.js';
import {
  DEFAULT_CHAT_CONFIRMATION_TTL_SECONDS,
  EnvKey,
} from '../../common/constants/app.constants.js';
import {
  CONFIRMATION_ERROR_MESSAGES,
  CONFIRMATION_ERROR_STATUS,
  CONFIRMATION_PARAMETERS_VERSION_V1,
  CONFIRMATIONS_REPOSITORY,
  ConfirmationErrorCode,
  MILLISECONDS_PER_SECOND,
} from '../confirmations.constants.js';
import { computeConfirmationParametersHash } from '../domain/confirmation-parameters.hash.js';
import {
  evaluateConfirmationForConsumption,
  evaluateConfirmationResolution,
} from '../domain/confirmation.policy.js';
import type {
  ConfirmationRecord,
  ConfirmationsRepositoryPort,
} from './confirmations.repository.port.js';

/** Input accepted when a student requests a new pending confirmation. */
export interface RequestConfirmationInput {
  userId: string;
  operation: string;
  parameters: Record<string, unknown>;
  parametersVersion?: string;
  agentRunId?: string | null;
}

/** Input sent by a Grupo 1 module to verify and atomically consume a code. */
export interface VerifyConfirmationInput {
  confirmationId: string;
  userId: string;
  operation: string;
  parametersHash: string;
  parametersVersion?: string;
  idempotencyKey?: string | null;
}

/** Structured outcome returned to internal Grupo 1 verification callers. */
export type VerifyConfirmationResult =
  | {
      verified: true;
      replayed: boolean;
      confirmationId: string;
      status: ConfirmationStatus;
    }
  | {
      verified: false;
      replayed: false;
      reason: ConfirmationErrorCode;
      message: string;
    };

/** Application error carrying a stable confirmation error code and HTTP status. */
export class ConfirmationException extends HttpException {
  readonly code: ConfirmationErrorCode;

  constructor(code: ConfirmationErrorCode) {
    super(
      {
        code,
        message: CONFIRMATION_ERROR_MESSAGES[code],
      },
      CONFIRMATION_ERROR_STATUS[code],
    );
    this.code = code;
  }
}

/**
 * Use case managing creation, explicit student approval/rejection, and atomic
 * single-use verification of action confirmations.
 */
@Injectable()
export class ConfirmationsUseCase {
  constructor(
    @Inject(CONFIRMATIONS_REPOSITORY)
    private readonly repository: ConfirmationsRepositoryPort,
    private readonly config: ConfigService,
  ) {}

  /** Creates a pending confirmation bound to user, operation, hash, and TTL. */
  async request(input: RequestConfirmationInput): Promise<ConfirmationRecord> {
    const version = input.parametersVersion?.trim() || CONFIRMATION_PARAMETERS_VERSION_V1;
    let parametersHash: string;
    try {
      parametersHash = computeConfirmationParametersHash(input.parameters, version);
    } catch {
      throw new ConfirmationException(ConfirmationErrorCode.CONFIRMATION_INVALID_PARAMETERS);
    }

    const agentRunId = input.agentRunId ?? null;
    if (
      agentRunId !== null &&
      !(await this.repository.isAgentRunOwnedBy(agentRunId, input.userId))
    ) {
      throw new ConfirmationException(ConfirmationErrorCode.CONFIRMATION_AGENT_RUN_NOT_FOUND);
    }

    const ttlSeconds =
      this.config.get<number>(EnvKey.CHAT_CONFIRMATION_TTL_SECONDS) ??
      DEFAULT_CHAT_CONFIRMATION_TTL_SECONDS;
    const expiresAt = new Date(Date.now() + ttlSeconds * MILLISECONDS_PER_SECOND);

    return this.repository.create({
      userId: input.userId,
      agentRunId,
      operation: input.operation.trim(),
      parameters: input.parameters,
      parametersHash,
      parametersVersion: version,
      expiresAt,
    });
  }

  /**
   * Creates an already approved confirmation for an action the user has just accepted in
   * the interface. Only routes with a user session may call it, never the agent.
   */
  async requestApproved(input: RequestConfirmationInput): Promise<ConfirmationRecord> {
    const pending = await this.request(input);
    return this.approve(pending.id, input.userId);
  }

  /** Returns a confirmation owned by the requesting student. */
  async getById(confirmationId: string, userId: string): Promise<ConfirmationRecord> {
    const record = await this.repository.findById(confirmationId);
    if (!record) {
      throw new ConfirmationException(ConfirmationErrorCode.CONFIRMATION_NOT_FOUND);
    }
    if (record.userId !== userId) {
      throw new ConfirmationException(ConfirmationErrorCode.CONFIRMATION_OWNER_MISMATCH);
    }
    return record;
  }

  /** Approves a pending confirmation strictly on behalf of the owning student. */
  async approve(confirmationId: string, userId: string): Promise<ConfirmationRecord> {
    return this.resolve(confirmationId, userId, ConfirmationStatus.CONFIRMED);
  }

  /** Rejects a pending confirmation strictly on behalf of the owning student. */
  async reject(confirmationId: string, userId: string): Promise<ConfirmationRecord> {
    return this.resolve(confirmationId, userId, ConfirmationStatus.REJECTED);
  }

  /**
   * Verifies every claim against persisted confirmation state and atomically
   * marks it CONSUMED on success (or allows idempotent replay for the exact
   * same `Idempotency-Key`).
   */
  async verifyAndConsume(input: VerifyConfirmationInput): Promise<VerifyConfirmationResult> {
    const now = new Date();
    const version = input.parametersVersion?.trim() || CONFIRMATION_PARAMETERS_VERSION_V1;
    const normalizedKey = input.idempotencyKey?.trim() || null;

    const record = await this.repository.findById(input.confirmationId);
    const evaluation = evaluateConfirmationForConsumption(record, {
      userId: input.userId,
      operation: input.operation.trim(),
      parametersHash: input.parametersHash.trim().toLowerCase(),
      parametersVersion: version,
      idempotencyKey: normalizedKey,
      now,
    });

    if (!evaluation.allowed) {
      if (evaluation.shouldMarkExpired && record) {
        await this.repository.markExpiredIfActive(record.id, now);
      }
      return this.buildRejection(evaluation.reason);
    }

    if (evaluation.replayed && record) {
      return {
        verified: true,
        replayed: true,
        confirmationId: record.id,
        status: ConfirmationStatus.CONSUMED,
      };
    }

    const consumed = await this.repository.consumeIfConfirmed({
      id: input.confirmationId,
      userId: input.userId,
      operation: input.operation.trim(),
      parametersHash: input.parametersHash.trim().toLowerCase(),
      parametersVersion: version,
      idempotencyKey: normalizedKey,
      now,
    });

    if (consumed) {
      return {
        verified: true,
        replayed: false,
        confirmationId: consumed.id,
        status: consumed.status,
      };
    }

    const latest = await this.repository.findById(input.confirmationId);
    const retryEvaluation = evaluateConfirmationForConsumption(latest, {
      userId: input.userId,
      operation: input.operation.trim(),
      parametersHash: input.parametersHash.trim().toLowerCase(),
      parametersVersion: version,
      idempotencyKey: normalizedKey,
      now: new Date(),
    });
    if (retryEvaluation.allowed && retryEvaluation.replayed && latest) {
      return {
        verified: true,
        replayed: true,
        confirmationId: latest.id,
        status: ConfirmationStatus.CONSUMED,
      };
    }

    const reason = retryEvaluation.allowed
      ? ConfirmationErrorCode.CONFIRMATION_ALREADY_USED
      : retryEvaluation.reason;
    return this.buildRejection(reason);
  }

  private async resolve(
    confirmationId: string,
    userId: string,
    nextStatus: ConfirmationStatus,
  ): Promise<ConfirmationRecord> {
    const now = new Date();
    const record = await this.repository.findById(confirmationId);
    if (!record) {
      throw new ConfirmationException(ConfirmationErrorCode.CONFIRMATION_NOT_FOUND);
    }

    const evaluation = evaluateConfirmationResolution(record, userId, now);
    if (!evaluation.allowed) {
      if (evaluation.shouldMarkExpired) {
        await this.repository.markExpiredIfActive(record.id, now);
      }
      throw new ConfirmationException(evaluation.reason);
    }

    const updated = await this.repository.resolveIfPending({
      id: confirmationId,
      userId,
      nextStatus,
      resolvedAt: now,
      now,
    });
    if (!updated) {
      throw new ConfirmationException(ConfirmationErrorCode.CONFIRMATION_INVALID_STATE);
    }
    return updated;
  }

  private buildRejection(reason: ConfirmationErrorCode): VerifyConfirmationResult {
    return {
      verified: false,
      replayed: false,
      reason,
      message: CONFIRMATION_ERROR_MESSAGES[reason],
    };
  }
}
