import {
  MaterialVersionStatus,
  OperationStatus,
  OperationType,
} from '@prisma/client';
import {
  SyncnotesErrorCode,
  SyncnotesErrorMessage,
  SyncnotesPipelineStatus,
} from '../../syncnotes.constants.js';
import { normalizeExtractedBlocks } from '../../domain/content-normalizer.js';
import { INSUFFICIENT_CONTENT_ERROR_CODES } from '../../domain/content-normalization.types.js';
import type {
  ContentNormalizationErrorCode,
  MaterialNormalizationResult,
  NormalizationOptions,
  NormalizedFragmentsView,
  NormalizedSourceFormat,
  PersistedNormalizedFragment,
  RawContentNormalizationResult,
} from '../../domain/content-normalization.types.js';
import type {
  LoadedBlockRow,
  LoadedMaterialRecord,
  LoadedVersionSummary,
} from './normalization-types.js';
import { findLatestOperationByType } from './normalization-validation.helpers.js';

/**
 * Runs pure block normalization for either a FAILED or READY source version.
 */
export function normalizeSourceVersionBlocks(params: {
  sourceVersion: LoadedVersionSummary;
  sourceBlocks: LoadedBlockRow[];
  format: NormalizedSourceFormat;
  normalizationOptions: NormalizationOptions;
}): RawContentNormalizationResult {
  const { sourceVersion, sourceBlocks, format, normalizationOptions } = params;
  if (sourceVersion.status === MaterialVersionStatus.FAILED) {
    const extractOp = findLatestOperationByType(
      sourceVersion.operations,
      OperationType.EXTRACT,
    );
    const upstreamCode =
      (extractOp?.errorCode as ContentNormalizationErrorCode | null) ??
      SyncnotesErrorCode.NORMALIZATION_SOURCE_FAILED;
    const upstreamMessage =
      extractOp?.errorMessage ??
      SyncnotesErrorMessage.NORMALIZATION_SOURCE_FAILED;
    const isInsufficient = INSUFFICIENT_CONTENT_ERROR_CODES.has(upstreamCode);

    return normalizeExtractedBlocks({
      format,
      blocks: [],
      options: normalizationOptions,
      upstreamStatus: isInsufficient
        ? SyncnotesPipelineStatus.INSUFFICIENT_CONTENT
        : SyncnotesPipelineStatus.FAILED,
      upstreamError: {
        code: upstreamCode,
        message: upstreamMessage,
      },
      upstreamRequiresReview: isInsufficient,
    });
  }

  return normalizeExtractedBlocks({
    format,
    blocks: sourceBlocks,
    options: normalizationOptions,
    upstreamStatus: SyncnotesPipelineStatus.EXTRACTED,
  });
}

/**
 * Builds the MaterialNormalizationResult for a newly persisted normalized version.
 */
export function buildSucceededNormalizationResult(params: {
  material: LoadedMaterialRecord;
  rawNorm: RawContentNormalizationResult;
  versionId: string;
  versionNumber: number;
  sourceVersionId: string | null;
  sourceVersionNumber: number | null;
  operationId: string;
  documentId: string | null;
  persistedFragments: PersistedNormalizedFragment[];
}): MaterialNormalizationResult {
  return {
    status: SyncnotesPipelineStatus.NORMALIZED,
    deduplicated: false,
    format: params.rawNorm.format,
    materialId: params.material.id,
    subjectId: params.material.subjectId,
    periodId: params.material.periodId,
    versionId: params.versionId,
    versionNumber: params.versionNumber,
    versionStatus: MaterialVersionStatus.READY,
    sourceVersionId: params.sourceVersionId,
    sourceVersionNumber: params.sourceVersionNumber,
    operationId: params.operationId,
    operationStatus: OperationStatus.SUCCEEDED,
    documentId: params.documentId,
    checksum: params.rawNorm.normalizationChecksum,
    documentLanguage: params.rawNorm.documentLanguage,
    fragments: params.persistedFragments,
    normalizedCharCount: params.rawNorm.normalizedCharCount,
    sourceBlockCount: params.rawNorm.sourceBlockCount,
    fragmentCount: params.persistedFragments.length,
    requiresReview: params.rawNorm.requiresReview,
    warnings: params.rawNorm.warnings,
    error: null,
  };
}

/**
 * Builds the NormalizedFragmentsView returned by getNormalizedFragments.
 */
export function buildNormalizedFragmentsView(params: {
  material: LoadedMaterialRecord;
  targetVersion: LoadedVersionSummary;
  fragments: PersistedNormalizedFragment[];
  fallbackFormat: NormalizedSourceFormat | null;
}): NormalizedFragmentsView {
  const { material, targetVersion, fragments, fallbackFormat } = params;
  const firstLocator = fragments[0]?.sourceLocator;
  return {
    materialId: material.id,
    subjectId: material.subjectId,
    periodId: material.periodId,
    versionId: targetVersion.id,
    versionNumber: targetVersion.versionNumber,
    versionStatus: targetVersion.status,
    sourceVersionId: firstLocator?.sourceVersionId ?? null,
    sourceVersionNumber: firstLocator?.sourceVersionNumber ?? null,
    format: firstLocator?.format ?? fallbackFormat,
    checksum: targetVersion.checksum,
    fragments,
  };
}
