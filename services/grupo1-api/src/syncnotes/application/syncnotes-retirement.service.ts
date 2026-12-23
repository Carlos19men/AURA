import {
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { MaterialStatus } from '@prisma/client';
import {
  SyncnotesCorrelationPrefix,
  SyncnotesErrorCode,
  SyncnotesErrorMessage,
  SyncnotesMaterialState,
} from '../syncnotes.constants.js';
import {
  RetireMaterialQueryDto,
  RetireMaterialResponseDto,
} from '../presentation/dto/retire-material.dto.js';
import { MaterialAccessService } from './material-access.service.js';
import type { SyncnotesActorIdentityInput } from '../domain/material-access.types.js';
import {
  buildMaterialPurgePolicy,
  buildRetirementAffectedResources,
  resolveMaterialConcurrencyVersion,
  validateRetireMaterialInput,
} from '../domain/material-retirement.utils.js';
import {
  SYNCNOTES_CLOCK,
  SYSTEM_SYNCNOTES_CLOCK,
  calculateIdempotencyExpiresAt,
  type SyncnotesClock,
} from '../infrastructure/syncnotes.config.js';
import { isOperationIdempotencyWindowActive } from '../domain/syncnotes-idempotency.utils.js';
import { rethrowSyncnotesDependencyError } from '../presentation/syncnotes-problem-details.js';
import {
  SyncnotesDomainEventPublisherService,
  safePublishSyncnotesEvent,
} from '../infrastructure/domain-event-publisher.service.js';
import {
  SYNCNOTES_DOMAIN_EVENT_PUBLISHER,
  type SyncnotesDomainEventPublisher,
} from '../domain/domain-events.types.js';
import { resolveSyncnotesCorrelationId } from '../domain/domain-events.utils.js';
import { SyncnotesRepository } from '../infrastructure/persistence/syncnotes.repository.js';

interface RetirementIdempotencyRecord {
  actorId: string;
  materialId: string;
  expectedVersion: number;
  createdAt: Date;
  expiresAt: Date;
}

/**
 * Handles logical material retirement, optimistic concurrency, and retirement idempotency.
 */
@Injectable()
export class SyncnotesRetirementService {
  private readonly logger = new Logger(SyncnotesRetirementService.name);
  private readonly clock: SyncnotesClock;
  private readonly eventPublisher: SyncnotesDomainEventPublisher;
  private readonly retirementIdempotencyRecords = new Map<
    string,
    RetirementIdempotencyRecord
  >();

  constructor(
    private readonly repository: SyncnotesRepository,
    private readonly access: MaterialAccessService,
    @Optional()
    @Inject(SYNCNOTES_CLOCK)
    clock?: SyncnotesClock,
    @Optional()
    @Inject(SYNCNOTES_DOMAIN_EVENT_PUBLISHER)
    eventPublisher?: SyncnotesDomainEventPublisher,
  ) {
    this.clock = clock ?? SYSTEM_SYNCNOTES_CLOCK;
    this.eventPublisher =
      eventPublisher ??
      new SyncnotesDomainEventPublisherService(undefined, this.clock);
  }

  /** Prunes expired in-memory retirement idempotency records and returns the expired count. */
  pruneExpiredIdempotencyRecords(now: Date, dryRun: boolean): number {
    let expiredCount = 0;
    for (const [key, record] of this.retirementIdempotencyRecords.entries()) {
      if (now.getTime() >= record.expiresAt.getTime()) {
        expiredCount += 1;
        if (!dryRun) {
          this.retirementIdempotencyRecords.delete(key);
        }
      }
    }
    return expiredCount;
  }

  /** Prunes expired records and returns whether the given idempotency key is active. */
  hasActiveIdempotencyKey(idempotencyKey: string, now: Date): boolean {
    this.pruneExpiredIdempotencyRecords(now, false);
    return this.retirementIdempotencyRecords.has(idempotencyKey);
  }

  async retireMaterial(
    materialId: string,
    query?: RetireMaterialQueryDto,
    options?: {
      requester?: string | SyncnotesActorIdentityInput;
      confirmationId?: string | string[];
      idempotencyKey?: string | string[];
      correlationId?: string | string[];
    },
  ): Promise<RetireMaterialResponseDto> {
    const actorInput = resolveRetireActorInput(query, options?.requester);

    try {
      const authorized = await this.access.authorizeMaterialRetirement(
        materialId,
        actorInput,
      );

      const validated = validateRetireMaterialInput({
        query,
        confirmationIdHeader: options?.confirmationId,
        idempotencyKeyHeader: options?.idempotencyKey,
      });

      const now = this.clock.now();

      if (validated.idempotencyKey !== null) {
        await this.assertRetirementIdempotencyKey(
          validated.idempotencyKey,
          authorized.actor.ownerId,
          authorized.material.id,
          validated.expectedVersion,
          now,
        );
      }

      const [
        versionRows,
        sourceRows,
        viewerPermissionsBlocked,
        operationsBlocked,
      ] = await Promise.all([
        this.repository.findVersionSummariesForRetirement(authorized.material.id),
        this.repository.findSourceReferencesByMaterial(authorized.material.id),
        this.repository.countPermissionsByMaterial(authorized.material.id),
        this.repository.countOperationsByMaterial(authorized.material.id),
      ]);

      const currentVersion = resolveMaterialConcurrencyVersion(versionRows);
      if (validated.expectedVersion !== currentVersion) {
        throw new ConflictException({
          code: SyncnotesErrorCode.VERSION_CONFLICT,
          message: `Material version mismatch: expected version ${validated.expectedVersion}, current version is ${currentVersion}`,
        });
      }

      const contentBlocksBlocked = versionRows.reduce(
        (total, version) =>
          total +
          (typeof version._count?.blocks === 'number'
            ? version._count.blocks
            : 0),
        0,
      );

      const affectedResources = buildRetirementAffectedResources({
        versionsBlocked: versionRows.length,
        contentBlocksBlocked,
        viewerPermissionsBlocked,
        operationsBlocked,
        sourceReferences: sourceRows.map((source) => source.reference),
      });

      if (authorized.material.status === MaterialStatus.REVOKED) {
        this.recordIdempotencyKey(
          validated.idempotencyKey,
          authorized.actor.ownerId,
          authorized.material.id,
          currentVersion,
          now,
        );

        return {
          materialId: authorized.material.id,
          ownerId: authorized.material.ownerId,
          ownerExternalId: authorized.material.owner.externalId,
          status: 'REVOKED',
          state: 'revoked',
          previousStatus: 'REVOKED',
          version: currentVersion,
          alreadyRevoked: true,
          idempotentReplay: true,
          confirmationId: validated.confirmationId,
          idempotencyKey: validated.idempotencyKey,
          retiredAt: authorized.material.updatedAt.toISOString(),
          affectedResources,
          purgePolicy: buildMaterialPurgePolicy(
            authorized.material.retentionUntil,
          ),
        };
      }

      const updateResult = await this.repository.retireMaterialAtomically({
        materialId: authorized.material.id,
        ownerId: authorized.actor.ownerId,
        expectedVersion: validated.expectedVersion,
      });

      const persisted = await this.repository.findMaterialRetirementState(
        authorized.material.id,
      );

      if (!persisted) {
        throw new NotFoundException({
          code: SyncnotesErrorCode.MATERIAL_NOT_FOUND,
          message: SyncnotesErrorMessage.MATERIAL_NOT_FOUND,
        });
      }

      if (updateResult.count === 0) {
        const persistedVersion = resolveMaterialConcurrencyVersion(
          persisted.versions,
        );
        if (persistedVersion !== validated.expectedVersion) {
          throw new ConflictException({
            code: SyncnotesErrorCode.VERSION_CONFLICT,
            message: `Material version mismatch: expected version ${validated.expectedVersion}, current version is ${persistedVersion}`,
          });
        }

        if (persisted.status === MaterialStatus.REVOKED) {
          this.recordIdempotencyKey(
            validated.idempotencyKey,
            authorized.actor.ownerId,
            authorized.material.id,
            persistedVersion,
            now,
          );

          return {
            materialId: authorized.material.id,
            ownerId: authorized.material.ownerId,
            ownerExternalId: authorized.material.owner.externalId,
            status: MaterialStatus.REVOKED,
            state: SyncnotesMaterialState.REVOKED,
            previousStatus: MaterialStatus.REVOKED,
            version: persistedVersion,
            alreadyRevoked: true,
            idempotentReplay: true,
            confirmationId: validated.confirmationId,
            idempotencyKey: validated.idempotencyKey,
            retiredAt: persisted.updatedAt.toISOString(),
            affectedResources,
            purgePolicy: buildMaterialPurgePolicy(persisted.retentionUntil),
          };
        }

        throw new ConflictException({
          code: SyncnotesErrorCode.VERSION_CONFLICT,
          message: SyncnotesErrorMessage.RETIRE_CONCURRENT_STATE_CHANGE,
        });
      }

      this.recordIdempotencyKey(
        validated.idempotencyKey,
        authorized.actor.ownerId,
        authorized.material.id,
        currentVersion,
        now,
      );

      await safePublishSyncnotesEvent(
        () =>
          this.eventPublisher.publishMaterialRetired({
            materialId: authorized.material.id,
            resourceVersion: currentVersion,
            ownerId: authorized.material.ownerId,
            operationId: null,
            correlationId: resolveSyncnotesCorrelationId(
              options?.correlationId,
              `${SyncnotesCorrelationPrefix.RETIRE}${authorized.material.id}-v${currentVersion}`,
            ),
            occurredAt: persisted.updatedAt,
          }),
        this.logger,
        `logical retirement for material ${authorized.material.id}`,
      );

      return {
        materialId: authorized.material.id,
        ownerId: authorized.material.ownerId,
        ownerExternalId: authorized.material.owner.externalId,
        status: MaterialStatus.REVOKED,
        state: SyncnotesMaterialState.REVOKED,
        previousStatus: authorized.material.status,
        version: currentVersion,
        alreadyRevoked: false,
        idempotentReplay: false,
        confirmationId: validated.confirmationId,
        idempotencyKey: validated.idempotencyKey,
        retiredAt: persisted.updatedAt.toISOString(),
        affectedResources,
        purgePolicy: buildMaterialPurgePolicy(persisted.retentionUntil),
      };
    } catch (error) {
      rethrowSyncnotesDependencyError(error);
    }
  }

  private async assertRetirementIdempotencyKey(
    idempotencyKey: string,
    actorId: string,
    materialId: string,
    expectedVersion: number,
    now: Date,
  ): Promise<void> {
    this.pruneExpiredIdempotencyRecords(now, false);
    const existingRecord = this.retirementIdempotencyRecords.get(idempotencyKey);
    if (
      existingRecord &&
      (existingRecord.actorId !== actorId ||
        existingRecord.materialId !== materialId ||
        existingRecord.expectedVersion !== expectedVersion)
    ) {
      throw new ConflictException({
        code: SyncnotesErrorCode.IDEMPOTENCY_KEY_CONFLICT,
        message: SyncnotesErrorMessage.IDEMPOTENCY_DIFFERENT_RETIRE,
      });
    }

    if (!this.repository.canFindOperationByIdempotencyKey()) {
      return;
    }

    const existingOperation =
      await this.repository.findOperationSummaryByIdempotencyKey(idempotencyKey);
    if (!existingOperation) {
      return;
    }

    if (isOperationIdempotencyWindowActive(existingOperation, now)) {
      throw new ConflictException({
        code: SyncnotesErrorCode.IDEMPOTENCY_KEY_CONFLICT,
        message: SyncnotesErrorMessage.IDEMPOTENCY_USED_BY_OPERATION,
      });
    }

    if (this.repository.canReleaseOperationIdempotencyKey()) {
      await this.repository.releaseOperationIdempotencyKey(
        existingOperation.id,
        idempotencyKey,
      );
    }
  }

  private recordIdempotencyKey(
    idempotencyKey: string | null,
    actorId: string,
    materialId: string,
    expectedVersion: number,
    now: Date,
  ): void {
    if (idempotencyKey === null) {
      return;
    }
    const existing = this.retirementIdempotencyRecords.get(idempotencyKey);
    if (existing && now.getTime() < existing.expiresAt.getTime()) {
      return;
    }
    this.retirementIdempotencyRecords.set(idempotencyKey, {
      actorId,
      materialId,
      expectedVersion,
      createdAt: now,
      expiresAt: calculateIdempotencyExpiresAt(now),
    });
  }
}

function resolveRetireActorInput(
  query: RetireMaterialQueryDto | undefined,
  requester?: string | SyncnotesActorIdentityInput,
): SyncnotesActorIdentityInput {
  const rawOwnerId = (
    query as unknown as Record<string, unknown> | undefined
  )?.ownerId;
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
