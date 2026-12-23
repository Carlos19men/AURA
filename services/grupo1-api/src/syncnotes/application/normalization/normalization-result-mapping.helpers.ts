import {
  MaterialVersionStatus,
  OperationStatus,
  OperationType,
} from '@prisma/client';
import {
  SyncnotesErrorCode,
  SyncnotesErrorMessage,
  SyncnotesFormat,
  SyncnotesNormalizedKind,
  SyncnotesPipelineStatus,
} from '../../syncnotes.constants.js';
import { countMeaningfulChars } from '../../domain/content-normalizer.js';
import { INSUFFICIENT_CONTENT_ERROR_CODES } from '../../domain/content-normalization.types.js';
import type {
  ContentNormalizationErrorCode,
  ContentNormalizationStatus,
  MaterialNormalizationResult,
  NormalizedFragment,
  NormalizedSourceFormat,
  NormalizedSourceLocator,
  PersistedNormalizedFragment,
  RawContentNormalizationResult,
} from '../../domain/content-normalization.types.js';
import type {
  LoadedBlockRow,
  LoadedMaterialRecord,
  LoadedVersionSummary,
} from './normalization-types.js';
import {
  findLatestOperationByType,
  resolveVersionFormat,
} from './normalization-validation.helpers.js';
import { hydratePersistedFragment } from './normalization-fragment-hydration.helpers.js';

/**
 * Attaches material, version, source, and academic context metadata to each fragment locator.
 */
export function enrichNormalizedFragments(
  fragments: NormalizedFragment[],
  context: {
    material: LoadedMaterialRecord;
    versionId: string;
    versionNumber: number;
    sourceVersionId: string | null;
    sourceVersionNumber: number | null;
    documentId: string | null;
  },
): Array<NormalizedFragment & { sourceLocator: NormalizedSourceLocator }> {
  return fragments.map((fragment) => {
    const enrichedLocator: NormalizedSourceLocator = {
      ...fragment.sourceLocator,
      materialId: context.material.id,
      versionId: context.versionId,
      versionNumber: context.versionNumber,
      sourceVersionId: context.sourceVersionId,
      sourceVersionNumber: context.sourceVersionNumber,
      subjectId: context.material.subjectId,
      periodId: context.material.periodId,
      documentId: fragment.sourceLocator.documentId ?? context.documentId,
    };
    return {
      ...fragment,
      sourceLocator: enrichedLocator,
    };
  });
}

/**
 * Combines persisted ContentBlock rows with their enriched normalization metadata.
 */
export function mapPersistedNormalizedFragments(
  blocks: LoadedBlockRow[],
  enrichedFragments: Array<
    NormalizedFragment & { sourceLocator: NormalizedSourceLocator }
  >,
  context: {
    materialId: string;
    versionNumber: number;
    sourceVersionId: string | null;
    sourceVersionNumber: number | null;
  },
): PersistedNormalizedFragment[] {
  return blocks.map((persisted, index) => {
    const enriched = enrichedFragments[index]!;
    return {
      id: persisted.id,
      materialId: context.materialId,
      versionId: persisted.versionId,
      versionNumber: context.versionNumber,
      sourceVersionId: context.sourceVersionId,
      sourceVersionNumber: context.sourceVersionNumber,
      ordinal: persisted.ordinal,
      blockType: persisted.blockType,
      kind: enriched.kind,
      text: persisted.text,
      language: enriched.language,
      level: enriched.level,
      locator: enriched.locator,
      sourceLocator: enriched.sourceLocator,
    };
  });
}

/**
 * Builds a MaterialNormalizationResult for a FAILED or INSUFFICIENT_CONTENT run.
 */
export function buildFailedNormalizationResult(params: {
  status: ContentNormalizationStatus;
  material: LoadedMaterialRecord;
  rawNorm: RawContentNormalizationResult;
  versionId: string;
  versionNumber: number;
  sourceVersionId: string | null;
  sourceVersionNumber: number | null;
  operationId: string;
  documentId: string | null;
  errorCode: ContentNormalizationErrorCode;
  errorMessage: string;
  normalizedCharCount: number;
  requiresReview: boolean;
}): MaterialNormalizationResult {
  return {
    status: params.status,
    deduplicated: false,
    format: params.rawNorm.format,
    materialId: params.material.id,
    subjectId: params.material.subjectId,
    periodId: params.material.periodId,
    versionId: params.versionId,
    versionNumber: params.versionNumber,
    versionStatus: MaterialVersionStatus.FAILED,
    sourceVersionId: params.sourceVersionId,
    sourceVersionNumber: params.sourceVersionNumber,
    operationId: params.operationId,
    operationStatus: OperationStatus.FAILED,
    documentId: params.documentId,
    checksum: params.rawNorm.normalizationChecksum,
    documentLanguage: params.rawNorm.documentLanguage,
    fragments: [],
    normalizedCharCount: params.normalizedCharCount,
    sourceBlockCount: params.rawNorm.sourceBlockCount,
    fragmentCount: 0,
    requiresReview: params.requiresReview,
    warnings: params.rawNorm.warnings,
    error: {
      code: params.errorCode,
      message: params.errorMessage,
    },
  };
}

/**
 * Builds a MaterialNormalizationResult from an already persisted normalized version.
 */
export function buildExistingNormalizationResult(params: {
  material: LoadedMaterialRecord;
  version: LoadedVersionSummary;
  blocks: LoadedBlockRow[];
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
}): MaterialNormalizationResult {
  const { material, version, blocks } = params;
  const format =
    resolveVersionFormat(blocks, material.sources[0]) ??
    params.fallbackFormat ??
    SyncnotesFormat.PDF;
  const fragments = blocks.map((block) =>
    hydratePersistedFragment(block, material, version.versionNumber, format),
  );

  const normalizeOp =
    params.existingOperation ??
    findLatestOperationByType(version.operations, OperationType.NORMALIZE);

  const errorCode =
    (normalizeOp?.errorCode as ContentNormalizationErrorCode | null) ?? null;
  const errorMessage = normalizeOp?.errorMessage ?? null;

  let status: ContentNormalizationStatus;
  let requiresReview = false;
  if (version.status === MaterialVersionStatus.READY) {
    status = SyncnotesPipelineStatus.NORMALIZED;
  } else if (
    errorCode !== null &&
    INSUFFICIENT_CONTENT_ERROR_CODES.has(errorCode)
  ) {
    status = SyncnotesPipelineStatus.INSUFFICIENT_CONTENT;
    requiresReview = true;
  } else {
    status = SyncnotesPipelineStatus.FAILED;
  }

  const firstLocator = fragments[0]?.sourceLocator;
  const sourceVersionId =
    firstLocator?.sourceVersionId ?? params.fallbackSourceVersionId ?? null;
  const sourceVersionNumber =
    firstLocator?.sourceVersionNumber ??
    params.fallbackSourceVersionNumber ??
    null;
  const documentId =
    firstLocator?.documentId ?? material.sources[0]?.reference?.trim() ?? null;
  const documentLanguage =
    params.fallbackDocumentLanguage ??
    fragments.find(
      (fragment) =>
        (fragment.kind === SyncnotesNormalizedKind.PARAGRAPH ||
          fragment.kind === SyncnotesNormalizedKind.HEADING) &&
        fragment.language !== null,
    )?.language ??
    null;
  const normalizedCharCount = countMeaningfulChars(
    fragments.map((fragment) => fragment.text).join(' '),
  );
  const distinctSourceBlocks = new Set(
    fragments.map((fragment) => fragment.sourceLocator.sourceBlockOrdinal),
  ).size;

  return {
    status,
    deduplicated: params.deduplicated,
    format,
    materialId: material.id,
    subjectId: material.subjectId,
    periodId: material.periodId,
    versionId: version.id,
    versionNumber: version.versionNumber,
    versionStatus: version.status,
    sourceVersionId,
    sourceVersionNumber,
    operationId: normalizeOp?.id ?? version.id,
    operationStatus:
      normalizeOp?.status ??
      (version.status === MaterialVersionStatus.READY
        ? OperationStatus.SUCCEEDED
        : OperationStatus.FAILED),
    documentId,
    checksum: version.checksum ?? '',
    documentLanguage,
    fragments,
    normalizedCharCount,
    sourceBlockCount: params.fallbackSourceBlockCount ?? distinctSourceBlocks,
    fragmentCount: fragments.length,
    requiresReview,
    warnings: params.fallbackWarnings ?? [],
    error:
      status === SyncnotesPipelineStatus.NORMALIZED
        ? null
        : {
            code: errorCode ?? SyncnotesErrorCode.NORMALIZATION_FAILED,
            message: errorMessage ?? SyncnotesErrorMessage.NORMALIZATION_FAILED,
          },
  };
}
