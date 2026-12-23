import { ConflictException } from '@nestjs/common';
import {
  MaterialVersionStatus,
  type OperationStatus,
  OperationType,
} from '@prisma/client';
import {
  SyncnotesErrorCode,
  SyncnotesErrorMessage,
  SyncnotesPipelineStatus,
} from '../../syncnotes.constants.js';
import type { NormalizationRepository } from '../../infrastructure/persistence/normalization.repository.js';
import type {
  MaterialNormalizationResult,
  RawContentNormalizationResult,
} from '../../domain/content-normalization.types.js';
import type { LoadedMaterialRecord } from './normalization-types.js';
import {
  isUniqueConstraintError,
  isVersionMarkedNormalized,
} from './normalization-validation.helpers.js';
import { buildResultFromExistingNormalizedVersion } from './normalization-source-resolution.helpers.js';
import { safeDeleteEmptyVersion } from './normalization-write.helpers.js';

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
