import {
  ConflictException,
  type Logger,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import {
  MaterialVersionStatus,
  OperationStatus,
  OperationType,
} from '@prisma/client';
import {
  SyncnotesCorrelationPrefix,
  SyncnotesErrorCode,
  SyncnotesErrorMessage,
  SyncnotesPipelineStatus,
  UNKNOWN_ERROR_MESSAGE,
} from '../../syncnotes.constants.js';
import type { NormalizationRepository } from '../../infrastructure/persistence/normalization.repository.js';
import type {
  ContentNormalizationErrorCode,
  MaterialNormalizationResult,
  NormalizedSourceFormat,
  NormalizeMaterialVersionInput,
  RawContentNormalizationResult,
} from '../../domain/content-normalization.types.js';
import { safePublishSyncnotesEvent } from '../../infrastructure/domain-event-publisher.service.js';
import type { SyncnotesDomainEventPublisher } from '../../domain/domain-events.types.js';
import { resolveSyncnotesCorrelationId } from '../../domain/domain-events.utils.js';
import type { SyncnotesClock } from '../../infrastructure/syncnotes.config.js';
import { isUuid } from '../extraction/extraction-common.helpers.js';
import type {
  LoadedMaterialRecord,
  LoadedVersionSummary,
} from './normalization-types.js';
import {
  asRecord,
  isUniqueConstraintError,
  isVersionMarkedNormalized,
  sanitizeNormalizationErrorMessage,
} from './normalization-validation.helpers.js';
import {
  buildExistingNormalizationResult,
  buildFailedNormalizationResult,
  enrichNormalizedFragments,
  mapPersistedNormalizedFragments,
} from './normalization-mapping.helpers.js';
import { buildSucceededNormalizationResult } from './normalization-orchestration.helpers.js';

/** Builds a normalization result from an already persisted normalized version. */
export async function buildResultFromExistingNormalizedVersion(
  repository: NormalizationRepository,
  params: {
    material: LoadedMaterialRecord;
    version: LoadedVersionSummary;
    existingOperation?: {
      id: string;
      status: OperationStatus;
      errorCode: string | null;
      errorMessage: string | null;
    };
    deduplicated: boolean;
    fallbackFormat: NormalizedSourceFormat | null;
    fallbackSourceVersionId?: string | null;
    fallbackSourceVersionNumber?: number | null;
    fallbackWarnings?: RawContentNormalizationResult['warnings'];
    fallbackDocumentLanguage?: string | null;
    fallbackSourceBlockCount?: number;
  },
): Promise<MaterialNormalizationResult> {
  const blocks = await repository.findContentBlocksByVersion(params.version.id);
  return buildExistingNormalizationResult({ ...params, blocks });
}

/** Checks whether a material version already contains normalized fragments. */
export async function isVersionNormalized(
  repository: NormalizationRepository,
  version: LoadedVersionSummary,
): Promise<boolean> {
  if (isVersionMarkedNormalized(version)) {
    return true;
  }
  if (version.status !== MaterialVersionStatus.READY) {
    return false;
  }
  const sampleBlocks = await repository.findFirstContentBlockByVersion(
    version.id,
  );
  const first = sampleBlocks[0];
  if (!first) {
    return false;
  }
  return asRecord(first.sourceLocator).normalized === true;
}

/** Resolves the source material version to normalize or returns an already-normalized one. */
export async function resolveNormalizationSourceVersion(
  repository: NormalizationRepository,
  material: LoadedMaterialRecord,
  input: NormalizeMaterialVersionInput,
): Promise<{ version: LoadedVersionSummary; alreadyNormalized: boolean }> {
  if (input.sourceVersionId !== undefined) {
    const trimmedId = input.sourceVersionId.trim();
    if (!isUuid(trimmedId)) {
      throw new NotFoundException({
        code: SyncnotesErrorCode.SOURCE_VERSION_NOT_FOUND,
        message: SyncnotesErrorMessage.SOURCE_VERSION_NOT_FOUND,
      });
    }
    const matched = material.versions.find(
      (version) => version.id === trimmedId,
    );
    if (!matched) {
      throw new NotFoundException({
        code: SyncnotesErrorCode.SOURCE_VERSION_NOT_FOUND,
        message: SyncnotesErrorMessage.SOURCE_VERSION_NOT_FOUND,
      });
    }
    const alreadyNormalized = await isVersionNormalized(repository, matched);
    return { version: matched, alreadyNormalized };
  }

  if (input.sourceVersionNumber !== undefined) {
    const isValidVersionNumber =
      Number.isInteger(input.sourceVersionNumber) &&
      input.sourceVersionNumber > 0;
    if (!isValidVersionNumber) {
      throw new NotFoundException({
        code: SyncnotesErrorCode.SOURCE_VERSION_NOT_FOUND,
        message: SyncnotesErrorMessage.SOURCE_VERSION_NOT_FOUND,
      });
    }
    const matched = material.versions.find(
      (version) => version.versionNumber === input.sourceVersionNumber,
    );
    if (!matched) {
      throw new NotFoundException({
        code: SyncnotesErrorCode.SOURCE_VERSION_NOT_FOUND,
        message: SyncnotesErrorMessage.SOURCE_VERSION_NOT_FOUND,
      });
    }
    const alreadyNormalized = await isVersionNormalized(repository, matched);
    return { version: matched, alreadyNormalized };
  }

  for (const version of material.versions) {
    if (!(await isVersionNormalized(repository, version))) {
      return { version, alreadyNormalized: false };
    }
  }

  if (!input.forceNewVersion && material.versions.length > 0) {
    return { version: material.versions[0]!, alreadyNormalized: true };
  }

  throw new UnprocessableEntityException({
    code: SyncnotesErrorCode.SOURCE_VERSION_NOT_FOUND,
    message: SyncnotesErrorMessage.NO_EXTRACTED_VERSION_AVAILABLE,
  });
}

/** Deduplicates normalization using an explicit idempotency key or throws on conflict. */
export async function tryDeduplicateByExplicitKey(params: {
  repository: NormalizationRepository;
  material: LoadedMaterialRecord;
  rawNorm: RawContentNormalizationResult;
  explicitIdempotencyKey: string;
  sourceVersionId: string | null;
  sourceVersionNumber: number | null;
}): Promise<MaterialNormalizationResult | null> {
  const {
    repository,
    material,
    rawNorm,
    explicitIdempotencyKey,
    sourceVersionId,
    sourceVersionNumber,
  } = params;

  const existingByKey = await repository.findOperationByIdempotencyKey(
    explicitIdempotencyKey,
  );
  if (!existingByKey) {
    return null;
  }

  const existingVersion =
    existingByKey.versionId !== null
      ? material.versions.find((v) => v.id === existingByKey.versionId)
      : undefined;

  const samePayload =
    existingByKey.materialId === material.id &&
    existingByKey.operationType === OperationType.NORMALIZE &&
    existingVersion !== undefined &&
    existingVersion.checksum === rawNorm.normalizationChecksum;

  if (!samePayload) {
    throw new ConflictException({
      code: SyncnotesErrorCode.NORMALIZATION_IDEMPOTENCY_CONFLICT,
      message: SyncnotesErrorMessage.NORMALIZATION_IDEMPOTENCY_CONFLICT,
    });
  }

  return buildResultFromExistingNormalizedVersion(repository, {
    material,
    version: existingVersion,
    existingOperation: existingByKey,
    deduplicated: true,
    fallbackFormat: rawNorm.format,
    fallbackSourceVersionId: sourceVersionId,
    fallbackSourceVersionNumber: sourceVersionNumber,
    fallbackWarnings: rawNorm.warnings,
    fallbackDocumentLanguage: rawNorm.documentLanguage,
    fallbackSourceBlockCount: rawNorm.sourceBlockCount,
  });
}

/** Deduplicates normalization by checksum or automatic idempotency key. */
export async function tryDeduplicateByChecksumOrKey(params: {
  repository: NormalizationRepository;
  material: LoadedMaterialRecord;
  rawNorm: RawContentNormalizationResult;
  effectiveIdempotencyKey: string | null;
  sourceVersionId: string | null;
  sourceVersionNumber: number | null;
}): Promise<MaterialNormalizationResult | null> {
  const {
    repository,
    material,
    rawNorm,
    effectiveIdempotencyKey,
    sourceVersionId,
    sourceVersionNumber,
  } = params;

  const expectedVersionStatus: MaterialVersionStatus =
    rawNorm.status === SyncnotesPipelineStatus.NORMALIZED
      ? MaterialVersionStatus.READY
      : MaterialVersionStatus.FAILED;

  const existingNormalized = material.versions.find(
    (version) =>
      version.checksum === rawNorm.normalizationChecksum &&
      version.status === expectedVersionStatus &&
      isVersionMarkedNormalized(version),
  );
  if (existingNormalized) {
    return buildResultFromExistingNormalizedVersion(repository, {
      material,
      version: existingNormalized,
      deduplicated: true,
      fallbackFormat: rawNorm.format,
      fallbackSourceVersionId: sourceVersionId,
      fallbackSourceVersionNumber: sourceVersionNumber,
      fallbackWarnings: rawNorm.warnings,
      fallbackDocumentLanguage: rawNorm.documentLanguage,
      fallbackSourceBlockCount: rawNorm.sourceBlockCount,
    });
  }

  if (effectiveIdempotencyKey === null) {
    return null;
  }

  const existingAutoOp = await repository.findOperationByIdempotencyKey(
    effectiveIdempotencyKey,
  );
  if (
    !existingAutoOp ||
    existingAutoOp.materialId !== material.id ||
    existingAutoOp.versionId === null
  ) {
    return null;
  }

  const existingVersion = await repository.findVersionWithOperations(
    existingAutoOp.versionId,
  );
  if (!existingVersion) {
    return null;
  }

  return buildResultFromExistingNormalizedVersion(repository, {
    material,
    version: existingVersion,
    existingOperation: existingAutoOp,
    deduplicated: true,
    fallbackFormat: rawNorm.format,
    fallbackSourceVersionId: sourceVersionId,
    fallbackSourceVersionNumber: sourceVersionNumber,
    fallbackWarnings: rawNorm.warnings,
    fallbackDocumentLanguage: rawNorm.documentLanguage,
    fallbackSourceBlockCount: rawNorm.sourceBlockCount,
  });
}

/** Creates a NORMALIZE operation or returns the winning deduplicated result on race. */
export async function createNormalizeOperationOrDeduplicate(params: {
  repository: NormalizationRepository;
  material: LoadedMaterialRecord;
  newVersionId: string;
  effectiveIdempotencyKey: string | null;
  rawNorm: RawContentNormalizationResult;
  sourceVersionId: string | null;
  sourceVersionNumber: number | null;
}): Promise<
  { id: string; status: OperationStatus } | MaterialNormalizationResult
> {
  try {
    return await params.repository.createNormalizeOperation({
      materialId: params.material.id,
      versionId: params.newVersionId,
      idempotencyKey: params.effectiveIdempotencyKey,
    });
  } catch (createOpError) {
    await safeDeleteEmptyVersion(params.repository, params.newVersionId);
    if (
      !isUniqueConstraintError(createOpError) ||
      params.effectiveIdempotencyKey === null
    ) {
      throw createOpError;
    }

    const winningOp = await params.repository.findOperationByIdempotencyKey(
      params.effectiveIdempotencyKey,
    );
    if (winningOp && winningOp.versionId) {
      const winningVersion = await params.repository.findVersionWithOperations(
        winningOp.versionId,
      );
      if (
        winningVersion &&
        winningOp.materialId === params.material.id &&
        winningVersion.checksum === params.rawNorm.normalizationChecksum
      ) {
        return buildResultFromExistingNormalizedVersion(params.repository, {
          material: params.material,
          version: winningVersion,
          existingOperation: winningOp,
          deduplicated: true,
          fallbackFormat: params.rawNorm.format,
          fallbackSourceVersionId: params.sourceVersionId,
          fallbackSourceVersionNumber: params.sourceVersionNumber,
          fallbackWarnings: params.rawNorm.warnings,
          fallbackDocumentLanguage: params.rawNorm.documentLanguage,
          fallbackSourceBlockCount: params.rawNorm.sourceBlockCount,
        });
      }
    }

    throw new ConflictException({
      code: SyncnotesErrorCode.NORMALIZATION_IDEMPOTENCY_CONFLICT,
      message: SyncnotesErrorMessage.NORMALIZATION_IDEMPOTENCY_CONFLICT,
    });
  }
}

/** Persists normalized fragments, marks operation succeeded, and publishes domain event. */
export async function persistNormalizedFragments(params: {
  repository: NormalizationRepository;
  eventPublisher: SyncnotesDomainEventPublisher;
  clock: SyncnotesClock;
  logger: Logger;
  material: LoadedMaterialRecord;
  rawNorm: RawContentNormalizationResult;
  newVersionId: string;
  newVersionNumber: number;
  operationId: string;
  sourceVersionId: string | null;
  sourceVersionNumber: number | null;
  documentId: string | null;
  explicitIdempotencyKey: string | null;
  correlationId?: string;
}): Promise<MaterialNormalizationResult> {
  const {
    repository,
    eventPublisher,
    clock,
    logger,
    material,
    rawNorm,
    newVersionId,
    newVersionNumber,
    operationId,
    sourceVersionId,
    sourceVersionNumber,
    documentId,
    explicitIdempotencyKey,
    correlationId,
  } = params;

  try {
    const enrichedFragments = enrichNormalizedFragments(rawNorm.fragments, {
      material,
      versionId: newVersionId,
      versionNumber: newVersionNumber,
      sourceVersionId,
      sourceVersionNumber,
      documentId,
    });

    const updatedVersion = await repository.markVersionReadyWithBlocks(
      newVersionId,
      enrichedFragments.map((fragment) => ({
        ordinal: fragment.ordinal,
        blockType: fragment.blockType,
        text: fragment.text,
        sourceLocator: fragment.sourceLocator,
      })),
    );

    const completedAt = clock.now();
    await repository.markOperationSucceeded(operationId, completedAt);

    await safePublishSyncnotesEvent(
      () =>
        eventPublisher.publishMaterialIndexed({
          materialId: material.id,
          resourceVersion: updatedVersion.versionNumber,
          ownerId: material.ownerId,
          operationId,
          correlationId: resolveSyncnotesCorrelationId(
            correlationId,
            `${SyncnotesCorrelationPrefix.DEFAULT}${operationId}`,
          ),
          occurredAt: completedAt,
        }),
      logger,
      `content normalization completion for material ${material.id} v${updatedVersion.versionNumber}`,
    );

    const persistedFragments = mapPersistedNormalizedFragments(
      updatedVersion.blocks,
      enrichedFragments,
      {
        materialId: material.id,
        versionNumber: updatedVersion.versionNumber,
        sourceVersionId,
        sourceVersionNumber,
      },
    );

    return buildSucceededNormalizationResult({
      material,
      rawNorm,
      versionId: updatedVersion.id,
      versionNumber: updatedVersion.versionNumber,
      sourceVersionId,
      sourceVersionNumber,
      operationId,
      documentId,
      persistedFragments,
    });
  } catch (persistError) {
    const errorMessage = sanitizeNormalizationErrorMessage(
      persistError instanceof Error && persistError.message.trim().length > 0
        ? persistError.message
        : SyncnotesErrorMessage.NORMALIZATION_PERSIST_FAILED,
    );
    await markNormalizationFailed({
      repository,
      logger,
      versionId: newVersionId,
      operationId,
      errorCode: SyncnotesErrorCode.NORMALIZATION_FAILED,
      errorMessage,
      clearIdempotencyKey: explicitIdempotencyKey === null,
    });

    return buildFailedNormalizationResult({
      status: SyncnotesPipelineStatus.FAILED,
      material,
      rawNorm,
      versionId: newVersionId,
      versionNumber: newVersionNumber,
      sourceVersionId,
      sourceVersionNumber,
      operationId,
      documentId,
      errorCode: SyncnotesErrorCode.NORMALIZATION_FAILED,
      errorMessage,
      normalizedCharCount: 0,
      requiresReview: false,
    });
  }
}

/** Marks a normalization version and operation as failed without throwing. */
export async function markNormalizationFailed(params: {
  repository: NormalizationRepository;
  logger: Logger;
  versionId: string;
  operationId: string;
  errorCode: ContentNormalizationErrorCode;
  errorMessage: string;
  clearIdempotencyKey: boolean;
}): Promise<void> {
  const {
    repository,
    logger,
    versionId,
    operationId,
    errorCode,
    errorMessage,
    clearIdempotencyKey,
  } = params;
  try {
    await repository.markVersionFailed(versionId);
    await repository.markOperationFailed({
      operationId,
      errorCode,
      errorMessage,
      clearIdempotencyKey,
    });
  } catch (persistError) {
    logger.error(
      `Failed to persist FAILED normalization state for operation ${operationId}: ${
        persistError instanceof Error
          ? persistError.message
          : UNKNOWN_ERROR_MESSAGE
      }`,
    );
  }
}

/** Best-effort cleanup for an empty version created during a concurrent race. */
export async function safeDeleteEmptyVersion(
  repository: NormalizationRepository,
  versionId: string,
): Promise<void> {
  try {
    await repository.deleteVersion(versionId);
  } catch {
    // Best-effort cleanup after concurrent race
  }
}
