import {
  ConflictException,
  ForbiddenException,
  GoneException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfirmationRejectionReason } from '../../../common/confirmation/confirmation.constants.js';
import { MaterialStatus } from '@prisma/client';
import {
  SyncnotesErrorCode,
  SyncnotesErrorMessage,
  SyncnotesMaterialState,
} from '../../syncnotes.constants.js';
import type {
  RetireMaterialQueryDto,
  RetireMaterialResponseDto,
} from '../../presentation/dto/retire-material.dto.js';
import type { SyncnotesActorIdentityInput } from '../../domain/material-access.types.js';
import {
  buildMaterialPurgePolicy,
  buildRetirementAffectedResources,
} from '../../domain/material-retirement.utils.js';
import { calculateIdempotencyExpiresAt } from '../../infrastructure/syncnotes.config.js';
import { isOperationIdempotencyWindowActive } from '../../domain/syncnotes-idempotency.utils.js';
import type { SyncnotesRepository } from '../../infrastructure/persistence/syncnotes.repository.js';

/** In-memory record tracking a retirement idempotency key. */
export interface RetirementIdempotencyRecord {
  actorId: string;
  materialId: string;
  expectedVersion: number;
  createdAt: Date;
  expiresAt: Date;
}

/** Resolves the actor identity input from retirement query parameters and requester. */
export function resolveRetireActorInput(
  query: RetireMaterialQueryDto | undefined,
  requester?: string | SyncnotesActorIdentityInput,
): SyncnotesActorIdentityInput {
  const rawOwnerId = (query as unknown as Record<string, unknown> | undefined)
    ?.ownerId;
  if (Array.isArray(rawOwnerId)) {
    throw new ForbiddenException({
      code: SyncnotesErrorCode.MATERIAL_NOT_AUTHORIZED,
      message: SyncnotesErrorMessage.CONFLICTING_ACTOR_IDENTIFIERS,
    });
  }

  if (typeof requester === 'string') {
    return { actorId: requester };
  }
  if (requester !== undefined) {
    return requester;
  }
  if (typeof rawOwnerId === 'string') {
    return { queryActorId: rawOwnerId };
  }
  return {};
}

/** Prunes expired retirement idempotency records and returns the expired count. */
export function pruneExpiredRetirementRecords(
  records: Map<string, RetirementIdempotencyRecord>,
  now: Date,
  dryRun: boolean,
): number {
  let expiredCount = 0;
  for (const [key, record] of records.entries()) {
    if (now.getTime() >= record.expiresAt.getTime()) {
      expiredCount += 1;
      if (!dryRun) {
        records.delete(key);
      }
    }
  }
  return expiredCount;
}

/** Records a retirement idempotency key in the provided map when not already active. */
export function recordRetirementIdempotencyKey(
  records: Map<string, RetirementIdempotencyRecord>,
  params: {
    idempotencyKey: string | null;
    actorId: string;
    materialId: string;
    expectedVersion: number;
    now: Date;
  },
): void {
  const { idempotencyKey, actorId, materialId, expectedVersion, now } = params;
  if (idempotencyKey === null) {
    return;
  }
  const existing = records.get(idempotencyKey);
  if (existing && now.getTime() < existing.expiresAt.getTime()) {
    return;
  }
  records.set(idempotencyKey, {
    actorId,
    materialId,
    expectedVersion,
    createdAt: now,
    expiresAt: calculateIdempotencyExpiresAt(now),
  });
}

/**
 * Validates a retirement idempotency key against in-memory and persisted
 * operations without writing. Returns the expired operation still holding the
 * key, which the caller releases once the confirmation has been verified.
 */
export async function assertRetirementIdempotencyKey(params: {
  repository: SyncnotesRepository;
  records: Map<string, RetirementIdempotencyRecord>;
  idempotencyKey: string;
  actorId: string;
  materialId: string;
  expectedVersion: number;
  now: Date;
}): Promise<string | null> {
  const {
    repository,
    records,
    idempotencyKey,
    actorId,
    materialId,
    expectedVersion,
    now,
  } = params;

  pruneExpiredRetirementRecords(records, now, false);
  const existingRecord = records.get(idempotencyKey);
  const isConflictingRecord =
    existingRecord &&
    (existingRecord.actorId !== actorId ||
      existingRecord.materialId !== materialId ||
      existingRecord.expectedVersion !== expectedVersion);
  if (isConflictingRecord) {
    throw new ConflictException({
      code: SyncnotesErrorCode.IDEMPOTENCY_KEY_CONFLICT,
      message: SyncnotesErrorMessage.IDEMPOTENCY_DIFFERENT_RETIRE,
    });
  }

  if (!repository.canFindOperationByIdempotencyKey()) {
    return null;
  }

  const existingOperation =
    await repository.findOperationSummaryByIdempotencyKey(idempotencyKey);
  if (!existingOperation) {
    return null;
  }

  if (isOperationIdempotencyWindowActive(existingOperation, now)) {
    throw new ConflictException({
      code: SyncnotesErrorCode.IDEMPOTENCY_KEY_CONFLICT,
      message: SyncnotesErrorMessage.IDEMPOTENCY_USED_BY_OPERATION,
    });
  }

  return existingOperation.id;
}

/** Computes the affected resource counts for a material retirement response. */
export function computeRetirementAffectedResources(params: {
  versionRows: Array<{ _count?: { blocks?: number } }>;
  sourceRows: Array<{ reference: string | null }>;
  viewerPermissionsBlocked: number;
  operationsBlocked: number;
}): ReturnType<typeof buildRetirementAffectedResources> {
  const contentBlocksBlocked = params.versionRows.reduce(
    (total, version) =>
      total +
      (typeof version._count?.blocks === 'number' ? version._count.blocks : 0),
    0,
  );

  return buildRetirementAffectedResources({
    versionsBlocked: params.versionRows.length,
    contentBlocksBlocked,
    viewerPermissionsBlocked: params.viewerPermissionsBlocked,
    operationsBlocked: params.operationsBlocked,
    sourceReferences: params.sourceRows.map((source) => source.reference),
  });
}

/** Builds a standardized logical retirement response payload. */
export function buildRetirementResponse(params: {
  materialId: string;
  ownerId: string;
  ownerExternalId: string;
  previousStatus: MaterialStatus;
  version: number;
  alreadyRevoked: boolean;
  confirmationId: string;
  idempotencyKey: string | null;
  retiredAt: Date;
  affectedResources: ReturnType<typeof buildRetirementAffectedResources>;
  retentionUntil: Date | null;
}): RetireMaterialResponseDto {
  return {
    materialId: params.materialId,
    ownerId: params.ownerId,
    ownerExternalId: params.ownerExternalId,
    status: MaterialStatus.REVOKED,
    state: SyncnotesMaterialState.REVOKED,
    previousStatus: params.previousStatus,
    version: params.version,
    alreadyRevoked: params.alreadyRevoked,
    idempotentReplay: params.alreadyRevoked,
    confirmationId: params.confirmationId,
    idempotencyKey: params.idempotencyKey,
    retiredAt: params.retiredAt.toISOString(),
    affectedResources: params.affectedResources,
    purgePolicy: buildMaterialPurgePolicy(params.retentionUntil),
  };
}

/** Maps a rejected confirmation verification result to its HTTP exception. */
export function throwForRejectedConfirmation(
  reason?: string,
  message?: string,
): never {
  const code =
    reason?.trim() || ConfirmationRejectionReason.CONFIRMATION_NOT_FOUND;
  const detail =
    message?.trim() || 'Confirmation code could not be verified for this action.';

  if (code === ConfirmationRejectionReason.CONFIRMATION_ALREADY_USED) {
    throw new ConflictException({ code, message: detail });
  }
  if (code === ConfirmationRejectionReason.CONFIRMATION_EXPIRED) {
    throw new GoneException({ code, message: detail });
  }
  if (code === ConfirmationRejectionReason.CONFIRMATION_SERVICE_UNAVAILABLE) {
    throw new ServiceUnavailableException({ code, message: detail });
  }
  throw new ForbiddenException({ code, message: detail });
}
