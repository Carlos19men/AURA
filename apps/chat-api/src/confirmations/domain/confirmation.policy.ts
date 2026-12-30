import { timingSafeEqual } from 'node:crypto';
import { ConfirmationStatus } from '../../../generated/client/index.js';
import { ConfirmationErrorCode } from '../confirmations.constants.js';

/** Minimal confirmation fields evaluated by pure verification policies. */
export interface ConfirmationPolicyTarget {
  userId: string;
  operation: string;
  parametersHash: string;
  parametersVersion: string;
  status: ConfirmationStatus;
  expiresAt: Date;
  consumedIdempotencyKey: string | null;
}

/** Incoming verification claims sent by a Grupo 1 module. */
export interface ConfirmationVerificationClaim {
  userId: string;
  operation: string;
  parametersHash: string;
  parametersVersion: string;
  idempotencyKey?: string | null;
  now: Date;
}

/** Outcome of evaluating whether a confirmation may be consumed. */
export type ConfirmationEvaluationResult =
  | {
      allowed: true;
      replayed: boolean;
    }
  | {
      allowed: false;
      reason: ConfirmationErrorCode;
      shouldMarkExpired: boolean;
    };

function hashesMatch(expected: string, provided: string): boolean {
  const left = Buffer.from(expected.toLowerCase(), 'utf8');
  const right = Buffer.from(provided.toLowerCase(), 'utf8');
  if (left.length !== right.length) {
    return false;
  }
  return timingSafeEqual(left, right);
}

/** Checks whether a confirmation is expired relative to `now`. */
export function isConfirmationExpired(
  target: Pick<ConfirmationPolicyTarget, 'expiresAt'>,
  now: Date,
): boolean {
  return target.expiresAt.getTime() <= now.getTime();
}

/** Checks whether a student may approve or reject a confirmation. */
export function evaluateConfirmationResolution(
  target: Pick<ConfirmationPolicyTarget, 'userId' | 'status' | 'expiresAt'>,
  actorUserId: string,
  now: Date,
):
  | { allowed: true }
  | { allowed: false; reason: ConfirmationErrorCode; shouldMarkExpired: boolean } {
  if (target.userId !== actorUserId) {
    return {
      allowed: false,
      reason: ConfirmationErrorCode.CONFIRMATION_OWNER_MISMATCH,
      shouldMarkExpired: false,
    };
  }

  if (target.status === ConfirmationStatus.EXPIRED) {
    return {
      allowed: false,
      reason: ConfirmationErrorCode.CONFIRMATION_EXPIRED,
      shouldMarkExpired: false,
    };
  }

  if (
    target.status === ConfirmationStatus.PENDING &&
    isConfirmationExpired(target, now)
  ) {
    return {
      allowed: false,
      reason: ConfirmationErrorCode.CONFIRMATION_EXPIRED,
      shouldMarkExpired: true,
    };
  }

  if (target.status !== ConfirmationStatus.PENDING) {
    return {
      allowed: false,
      reason: ConfirmationErrorCode.CONFIRMATION_INVALID_STATE,
      shouldMarkExpired: false,
    };
  }

  return { allowed: true };
}

/**
 * Evaluates all rejection rules before consuming a confirmation for a
 * privileged Grupo 1 action, supporting safe idempotent replay with the exact
 * same `Idempotency-Key`.
 */
export function evaluateConfirmationForConsumption(
  target: ConfirmationPolicyTarget | null,
  claim: ConfirmationVerificationClaim,
): ConfirmationEvaluationResult {
  if (!target) {
    return {
      allowed: false,
      reason: ConfirmationErrorCode.CONFIRMATION_NOT_FOUND,
      shouldMarkExpired: false,
    };
  }

  if (target.userId !== claim.userId) {
    return {
      allowed: false,
      reason: ConfirmationErrorCode.CONFIRMATION_OWNER_MISMATCH,
      shouldMarkExpired: false,
    };
  }

  if (target.operation !== claim.operation) {
    return {
      allowed: false,
      reason: ConfirmationErrorCode.CONFIRMATION_OPERATION_MISMATCH,
      shouldMarkExpired: false,
    };
  }

  const sameVersion = target.parametersVersion === claim.parametersVersion;
  const sameHash = hashesMatch(target.parametersHash, claim.parametersHash);
  if (!sameVersion || !sameHash) {
    return {
      allowed: false,
      reason: ConfirmationErrorCode.CONFIRMATION_PARAMETERS_MISMATCH,
      shouldMarkExpired: false,
    };
  }

  if (target.status === ConfirmationStatus.CONSUMED) {
    const normalizedClaimKey = claim.idempotencyKey?.trim() || null;
    const isSameIdempotencyKey =
      normalizedClaimKey !== null &&
      target.consumedIdempotencyKey === normalizedClaimKey;
    if (isSameIdempotencyKey) {
      return { allowed: true, replayed: true };
    }
    return {
      allowed: false,
      reason: ConfirmationErrorCode.CONFIRMATION_ALREADY_USED,
      shouldMarkExpired: false,
    };
  }

  if (target.status === ConfirmationStatus.EXPIRED) {
    return {
      allowed: false,
      reason: ConfirmationErrorCode.CONFIRMATION_EXPIRED,
      shouldMarkExpired: false,
    };
  }

  if (isConfirmationExpired(target, claim.now)) {
    return {
      allowed: false,
      reason: ConfirmationErrorCode.CONFIRMATION_EXPIRED,
      shouldMarkExpired:
        target.status === ConfirmationStatus.PENDING ||
        target.status === ConfirmationStatus.CONFIRMED,
    };
  }

  if (target.status !== ConfirmationStatus.CONFIRMED) {
    return {
      allowed: false,
      reason: ConfirmationErrorCode.CONFIRMATION_NOT_APPROVED,
      shouldMarkExpired: false,
    };
  }

  return { allowed: true, replayed: false };
}
