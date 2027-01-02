import {
  ConflictException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { MaterialStatus } from '@prisma/client';
import { PlatformDelegatedTokenVerifierService } from '../../common/auth/platform-delegated-token-verifier.service.js';
import { ChatApiConfirmationVerifierAdapter } from '../../common/confirmation/chat-api-confirmation-verifier.adapter.js';
import { computeConfirmationParametersHash } from '../../common/confirmation/confirmation-parameters.hash.js';
import {
  CONFIRMATION_VERIFIER_PORT,
  type ConfirmationVerifierPort,
} from '../../common/confirmation/confirmation-verifier.port.js';
import { CONFIRMATION_PARAMETERS_VERSION_V1 } from '../../common/confirmation/confirmation.constants.js';
import {
  SyncnotesCorrelationPrefix,
  SyncnotesErrorCode,
  SyncnotesErrorMessage,
} from '../syncnotes.constants.js';
import {
  RetireMaterialQueryDto,
  RetireMaterialResponseDto,
} from '../presentation/dto/retire-material.dto.js';
import { MaterialAccessService } from './material-access.service.js';
import type { SyncnotesActorIdentityInput } from '../domain/material-access.types.js';
import {
  resolveMaterialConcurrencyVersion,
  validateRetireMaterialInput,
} from '../domain/material-retirement.utils.js';
import {
  SYNCNOTES_CLOCK,
  SYSTEM_SYNCNOTES_CLOCK,
  type SyncnotesClock,
} from '../infrastructure/syncnotes.config.js';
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
import {
  type RetirementIdempotencyRecord,
  assertRetirementIdempotencyKey,
  buildRetirementResponse,
  computeRetirementAffectedResources,
  pruneExpiredRetirementRecords,
  recordRetirementIdempotencyKey,
  resolveRetireActorInput,
  throwForRejectedConfirmation,
} from './retirement/retirement-flow.helpers.js';

const RETIRE_MATERIAL_OPERATION_ID = 'syncnotes_retirar_material';

/**
 * Handles logical material retirement, optimistic concurrency, and retirement idempotency.
 */
@Injectable()
export class SyncnotesRetirementService {
  private readonly logger = new Logger(SyncnotesRetirementService.name);
  private readonly clock: SyncnotesClock;
  private readonly eventPublisher: SyncnotesDomainEventPublisher;
  private readonly confirmationVerifier: ConfirmationVerifierPort;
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
    @Optional()
    @Inject(CONFIRMATION_VERIFIER_PORT)
    confirmationVerifier?: ConfirmationVerifierPort,
  ) {
    this.clock = clock ?? SYSTEM_SYNCNOTES_CLOCK;
    this.eventPublisher =
      eventPublisher ??
      new SyncnotesDomainEventPublisherService(undefined, this.clock);
    this.confirmationVerifier =
      confirmationVerifier ??
      new ChatApiConfirmationVerifierAdapter(
        new PlatformDelegatedTokenVerifierService(),
      );
  }

  /** Prunes expired in-memory retirement idempotency records and returns the expired count. */
  pruneExpiredIdempotencyRecords(now: Date, dryRun: boolean): number {
    return pruneExpiredRetirementRecords(
      this.retirementIdempotencyRecords,
      now,
      dryRun,
    );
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
      const expiredKeyOperationId =
        validated.idempotencyKey === null
          ? null
          : await assertRetirementIdempotencyKey({
              repository: this.repository,
              records: this.retirementIdempotencyRecords,
              idempotencyKey: validated.idempotencyKey,
              actorId: authorized.actor.ownerId,
              materialId: authorized.material.id,
              expectedVersion: validated.expectedVersion,
              now,
            });

      const [
        versionRows,
        sourceRows,
        viewerPermissionsBlocked,
        operationsBlocked,
      ] = await Promise.all([
        this.repository.findVersionSummariesForRetirement(
          authorized.material.id,
        ),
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

      // Consumes the single-use code: key and version conflicts are rejected above,
      // and every write stays below.
      const parametersHash = computeConfirmationParametersHash(
        {
          materialId: authorized.material.id,
          expectedVersion: validated.expectedVersion,
        },
        CONFIRMATION_PARAMETERS_VERSION_V1,
      );
      const verification = await this.confirmationVerifier.verifyConfirmation({
        confirmationId: validated.confirmationId,
        actorId: authorized.actor.externalId,
        operationId: RETIRE_MATERIAL_OPERATION_ID,
        parametersHash,
        parametersVersion: CONFIRMATION_PARAMETERS_VERSION_V1,
        idempotencyKey: validated.idempotencyKey,
      });
      if (!verification.verified) {
        throwForRejectedConfirmation(verification.reason, verification.message);
      }

      if (
        validated.idempotencyKey !== null &&
        expiredKeyOperationId !== null &&
        this.repository.canReleaseOperationIdempotencyKey()
      ) {
        await this.repository.releaseOperationIdempotencyKey(
          expiredKeyOperationId,
          validated.idempotencyKey,
        );
      }

      const affectedResources = computeRetirementAffectedResources({
        versionRows,
        sourceRows,
        viewerPermissionsBlocked,
        operationsBlocked,
      });

      if (authorized.material.status === MaterialStatus.REVOKED) {
        recordRetirementIdempotencyKey(this.retirementIdempotencyRecords, {
          idempotencyKey: validated.idempotencyKey,
          actorId: authorized.actor.ownerId,
          materialId: authorized.material.id,
          expectedVersion: currentVersion,
          now,
        });

        return buildRetirementResponse({
          materialId: authorized.material.id,
          ownerId: authorized.material.ownerId,
          ownerExternalId: authorized.material.owner.externalId,
          previousStatus: MaterialStatus.REVOKED,
          version: currentVersion,
          alreadyRevoked: true,
          confirmationId: validated.confirmationId,
          idempotencyKey: validated.idempotencyKey,
          retiredAt: authorized.material.updatedAt,
          affectedResources,
          retentionUntil: authorized.material.retentionUntil,
        });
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
          recordRetirementIdempotencyKey(this.retirementIdempotencyRecords, {
            idempotencyKey: validated.idempotencyKey,
            actorId: authorized.actor.ownerId,
            materialId: authorized.material.id,
            expectedVersion: persistedVersion,
            now,
          });

          return buildRetirementResponse({
            materialId: authorized.material.id,
            ownerId: authorized.material.ownerId,
            ownerExternalId: authorized.material.owner.externalId,
            previousStatus: MaterialStatus.REVOKED,
            version: persistedVersion,
            alreadyRevoked: true,
            confirmationId: validated.confirmationId,
            idempotencyKey: validated.idempotencyKey,
            retiredAt: persisted.updatedAt,
            affectedResources,
            retentionUntil: persisted.retentionUntil,
          });
        }

        throw new ConflictException({
          code: SyncnotesErrorCode.VERSION_CONFLICT,
          message: SyncnotesErrorMessage.RETIRE_CONCURRENT_STATE_CHANGE,
        });
      }

      recordRetirementIdempotencyKey(this.retirementIdempotencyRecords, {
        idempotencyKey: validated.idempotencyKey,
        actorId: authorized.actor.ownerId,
        materialId: authorized.material.id,
        expectedVersion: currentVersion,
        now,
      });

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

      return buildRetirementResponse({
        materialId: authorized.material.id,
        ownerId: authorized.material.ownerId,
        ownerExternalId: authorized.material.owner.externalId,
        previousStatus: authorized.material.status,
        version: currentVersion,
        alreadyRevoked: false,
        confirmationId: validated.confirmationId,
        idempotencyKey: validated.idempotencyKey,
        retiredAt: persisted.updatedAt,
        affectedResources,
        retentionUntil: persisted.retentionUntil,
      });
    } catch (error) {
      rethrowSyncnotesDependencyError(error);
    }
  }
}
