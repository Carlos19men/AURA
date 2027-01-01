import {
  ConflictException,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  Optional,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { DelegatedScope } from '../../common/auth/delegated-auth.constants.js';
import {
  SyncnotesCorrelationPrefix,
  SyncnotesErrorCode,
  SyncnotesErrorMessage,
  SyncnotesOperationStatusValue,
} from '../syncnotes.constants.js';
import {
  ImportMaterialAcceptedDto,
  ImportMaterialDto,
} from '../presentation/dto/import-material.dto.js';
import { validateImportMaterialInput } from '../domain/import-validation.js';
import {
  buildOperationStatusUrl,
  calculateOperationRetentionUntil,
  SyncnotesImportWorker,
} from '../infrastructure/import-worker.service.js';
import { MaterialAccessService } from './material-access.service.js';
import {
  SYNCNOTES_CLOCK,
  SYSTEM_SYNCNOTES_CLOCK,
  type SyncnotesClock,
} from '../infrastructure/syncnotes.config.js';
import {
  computeCanonicalImportFingerprint,
  extractCanonicalImportFingerprintFromOperation,
  isIdempotencyKeyUniqueViolation,
  isOperationIdempotencyWindowActive,
  parseWriteIdempotencyKey,
  type PersistedImportOperationForIdempotency,
} from '../domain/syncnotes-idempotency.utils.js';
import { rethrowSyncnotesDependencyError } from '../presentation/syncnotes-problem-details.js';
import { resolveSyncnotesCorrelationId } from '../domain/domain-events.utils.js';
import { SyncnotesRepository } from '../infrastructure/persistence/syncnotes.repository.js';
import { SyncnotesRetirementService } from './syncnotes-retirement.service.js';

/**
 * Handles asynchronous material import requests and their idempotency guarantees.
 */
@Injectable()
export class SyncnotesImportService {
  private readonly clock: SyncnotesClock;

  constructor(
    private readonly repository: SyncnotesRepository,
    private readonly importWorker: SyncnotesImportWorker,
    private readonly access: MaterialAccessService,
    @Optional()
    @Inject(SYNCNOTES_CLOCK)
    clock?: SyncnotesClock,
    @Optional()
    private readonly retirementService?: SyncnotesRetirementService,
  ) {
    this.clock = clock ?? SYSTEM_SYNCNOTES_CLOCK;
  }

  async importMaterial(
    dto: ImportMaterialDto,
    options?: {
      idempotencyKey?: string | string[];
      correlationId?: string | string[];
      authorizationHeader?: string | string[];
      headerActorId?: string;
    },
  ): Promise<ImportMaterialAcceptedDto> {
    const idempotencyKey = parseWriteIdempotencyKey(options?.idempotencyKey);
    const validated = validateImportMaterialInput(dto);

    try {
      const owner = await this.resolveImportOwner(validated.ownerId, options);

      const existingSource = await this.repository.findSourceWithMaterialOwner(
        validated.documentId,
      );
      if (existingSource && existingSource.material.ownerId !== owner.id) {
        throw new ForbiddenException({
          code: SyncnotesErrorCode.DOCUMENT_NOT_AUTHORIZED,
          message: SyncnotesErrorMessage.DOCUMENT_NOT_OWNED,
        });
      }

      const now = this.clock.now();
      let requestFingerprint: string | null = null;

      if (idempotencyKey !== null) {
        if (this.retirementService?.hasActiveIdempotencyKey(idempotencyKey, now)) {
          throw new ConflictException({
            code: SyncnotesErrorCode.IDEMPOTENCY_KEY_CONFLICT,
            message: SyncnotesErrorMessage.IDEMPOTENCY_DIFFERENT_WRITE,
          });
        }

        requestFingerprint = computeCanonicalImportFingerprint(
          owner.id,
          validated,
        );

        const replayed = await this.resolveExistingImportIdempotency(
          idempotencyKey,
          requestFingerprint,
          now,
        );
        if (replayed) {
          return replayed;
        }
      }

      const activeImport = await this.findExistingActiveImport(
        owner.id,
        validated.documentId,
      );
      if (activeImport) {
        return activeImport;
      }

      const sourceMetadata = JSON.parse(
        JSON.stringify({
          purpose: validated.purpose,
          fileName: validated.fileName,
          fileSize: validated.fileSize,
          format: validated.format,
          mediaType: validated.mediaType,
          extension: validated.extension,
          declaredMetadata: validated.metadata ?? null,
        }),
      ) as Prisma.InputJsonValue;

      const retentionUntil = calculateOperationRetentionUntil(now);

      let created: Awaited<
        ReturnType<SyncnotesRepository['createImportedMaterial']>
      >;
      try {
        created = await this.repository.createImportedMaterial({
          ownerId: owner.id,
          subjectId: validated.subjectId,
          periodId: validated.periodId,
          ...(validated.nrc !== undefined ? { nrc: validated.nrc } : {}),
          ...(validated.teacherName !== undefined
            ? { teacherName: validated.teacherName }
            : {}),
          ...(validated.termCut !== undefined ? { termCut: validated.termCut } : {}),
          ...(validated.topic !== undefined ? { topic: validated.topic } : {}),
          title: validated.title,
          visibility: this.access.getDefaultVisibility(),
          documentId: validated.documentId,
          format: validated.format,
          sourceMetadata,
          retentionUntil,
          idempotencyKey,
        });
      } catch (createError) {
        if (
          idempotencyKey !== null &&
          requestFingerprint !== null &&
          isIdempotencyKeyUniqueViolation(createError)
        ) {
          const racedReplay = await this.resolveExistingImportIdempotency(
            idempotencyKey,
            requestFingerprint,
            now,
          );
          if (racedReplay) {
            return racedReplay;
          }
          throw new ConflictException({
            code: SyncnotesErrorCode.IDEMPOTENCY_KEY_CONFLICT,
            message: SyncnotesErrorMessage.IDEMPOTENCY_DIFFERENT_IMPORT,
          });
        }
        throw createError;
      }

      const operation = created.operations?.[0];
      if (!operation) {
        throw new HttpException(
          {
            code: SyncnotesErrorCode.IMPORT_NOT_REGISTERED,
            message: SyncnotesErrorMessage.IMPORT_NOT_REGISTERED,
          },
          HttpStatus.INTERNAL_SERVER_ERROR,
        );
      }

      if (options?.correlationId !== undefined) {
        this.importWorker.enqueue(operation.id, {
          correlationId: resolveSyncnotesCorrelationId(
            options.correlationId,
            `${SyncnotesCorrelationPrefix.DEFAULT}${operation.id}`,
          ),
        });
      } else {
        this.importWorker.enqueue(operation.id);
      }

      return {
        operationId: operation.id,
        status: SyncnotesOperationStatusValue.QUEUED,
        statusUrl: buildOperationStatusUrl(operation.id),
        materialId: created.id,
        expiresAt: (operation.retentionUntil ?? retentionUntil).toISOString(),
      };
    } catch (error) {
      rethrowSyncnotesDependencyError(error);
    }
  }

  private async resolveImportOwner(
    declaredOwnerId: string,
    options?: {
      authorizationHeader?: string | string[];
      headerActorId?: string;
    },
  ): Promise<{
    id: string;
    externalId: string;
    displayName: string | null;
  }> {
    if (
      this.access.isIntegratedMode() ||
      options?.authorizationHeader !== undefined
    ) {
      const resolvedActor = await this.access.resolveActor({
        authorizationHeader: options?.authorizationHeader,
        ownerId: declaredOwnerId,
        headerActorId: options?.headerActorId,
        requiredScopes: [DelegatedScope.SYNCNOTES_WRITE],
      });
      return {
        id: resolvedActor.ownerId,
        externalId: resolvedActor.externalId,
        displayName: resolvedActor.displayName,
      };
    }

    const owner = await this.access.findOwnerByIdentifier(declaredOwnerId);
    if (!owner) {
      throw new ForbiddenException({
        code: SyncnotesErrorCode.DOCUMENT_NOT_AUTHORIZED,
        message: SyncnotesErrorMessage.DOCUMENT_NOT_OWNED,
      });
    }

    return owner;
  }

  private async findExistingActiveImport(
    ownerId: string,
    documentId: string,
  ): Promise<ImportMaterialAcceptedDto | null> {
    if (!this.repository.canFindActiveImportByOwnerAndDocument()) {
      return null;
    }

    const existing = await this.repository.findActiveImportByOwnerAndDocument(
      ownerId,
      documentId,
    );
    const operation = existing?.operations?.[0];
    if (!existing || !operation) {
      return null;
    }

    const expiresAt =
      operation.retentionUntil ??
      calculateOperationRetentionUntil(operation.createdAt);

    return {
      operationId: operation.id,
      status: SyncnotesOperationStatusValue.QUEUED,
      statusUrl: buildOperationStatusUrl(operation.id),
      materialId: existing.id,
      expiresAt: expiresAt.toISOString(),
    };
  }

  private async resolveExistingImportIdempotency(
    idempotencyKey: string,
    requestFingerprint: string,
    now: Date,
  ): Promise<ImportMaterialAcceptedDto | null> {
    if (!this.repository.canFindOperationByIdempotencyKey()) {
      return null;
    }

    const existingOperation =
      (await this.repository.findOperationWithMaterialSourceByIdempotencyKey(
        idempotencyKey,
      )) as PersistedImportOperationForIdempotency | null;

    if (!existingOperation) {
      return null;
    }

    if (!isOperationIdempotencyWindowActive(existingOperation, now)) {
      if (this.repository.canReleaseOperationIdempotencyKey()) {
        await this.repository.releaseOperationIdempotencyKey(
          existingOperation.id,
          idempotencyKey,
        );
      }
      return null;
    }

    const existingFingerprint =
      extractCanonicalImportFingerprintFromOperation(existingOperation);
    if (
      existingFingerprint === null ||
      existingFingerprint !== requestFingerprint
    ) {
      throw new ConflictException({
        code: SyncnotesErrorCode.IDEMPOTENCY_KEY_CONFLICT,
        message: SyncnotesErrorMessage.IDEMPOTENCY_DIFFERENT_IMPORT,
      });
    }

    const expiresAt =
      existingOperation.retentionUntil ??
      calculateOperationRetentionUntil(existingOperation.createdAt);

    return {
      operationId: existingOperation.id,
      status: SyncnotesOperationStatusValue.QUEUED,
      statusUrl: buildOperationStatusUrl(existingOperation.id),
      materialId: existingOperation.materialId,
      expiresAt: expiresAt.toISOString(),
    };
  }
}
