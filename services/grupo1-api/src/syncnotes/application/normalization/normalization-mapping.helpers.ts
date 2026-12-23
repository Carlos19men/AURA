import {
  ContentBlockType,
  MaterialVersionStatus,
  OperationStatus,
  OperationType,
} from '@prisma/client';
import {
  DEFAULT_XLSX_SHEET_NAME,
  SyncnotesErrorCode,
  SyncnotesErrorMessage,
  SyncnotesFieldBounds,
  SyncnotesFormat,
  SyncnotesNormalizedKind,
  SyncnotesPipelineStatus,
} from '../../syncnotes.constants.js';
import { countMeaningfulChars } from '../../domain/content-normalizer.js';
import {
  INSUFFICIENT_CONTENT_ERROR_CODES,
  NORMALIZATION_SCHEMA_VERSION,
} from '../../domain/content-normalization.types.js';
import type {
  ContentNormalizationErrorCode,
  ContentNormalizationStatus,
  MaterialNormalizationResult,
  NormalizedBlockKind,
  NormalizedFragment,
  NormalizedPdfSourceLocator,
  NormalizedSourceFormat,
  NormalizedSourceLocator,
  NormalizedXlsxSourceLocator,
  PersistedNormalizedFragment,
  RawContentNormalizationResult,
} from '../../domain/content-normalization.types.js';
import type { XlsxFormulaPolicy } from '../../domain/xlsx-extraction.types.js';
import type {
  LoadedBlockRow,
  LoadedMaterialRecord,
  LoadedVersionSummary,
} from './normalization-types.js';
import {
  asRecord,
  findLatestOperationByType,
  resolveVersionFormat,
} from './normalization-validation.helpers.js';

interface SharedLocatorFields {
  kind: NormalizedBlockKind;
  language: string | null;
  level: number | null;
  sourceBlockOrdinal: number;
  sourceBlockId: string | null;
  fragmentIndex: number;
  fragmentCount: number;
  documentId: string | null;
  materialId: string;
  versionId: string;
  versionNumber: number;
  sourceVersionId: string | null;
  sourceVersionNumber: number | null;
  subjectId: string;
  periodId: string;
}

/**
 * Hydrates a persisted ContentBlock row into a typed PersistedNormalizedFragment.
 */
export function hydratePersistedFragment(
  block: LoadedBlockRow,
  material: LoadedMaterialRecord,
  versionNumber: number,
  fallbackFormat: NormalizedSourceFormat,
): PersistedNormalizedFragment {
  const raw = asRecord(block.sourceLocator);
  const format: NormalizedSourceFormat =
    raw.format === SyncnotesFormat.XLSX || raw.format === SyncnotesFormat.PDF
      ? raw.format
      : fallbackFormat;

  const kind = resolveKindFromPersisted(raw.kind, block.blockType);
  const language =
    typeof raw.language === 'string' && raw.language.trim().length > 0
      ? raw.language.trim()
      : null;
  const level =
    kind === SyncnotesNormalizedKind.HEADING &&
    typeof raw.level === 'number' &&
    Number.isInteger(raw.level) &&
    raw.level >= SyncnotesFieldBounds.MIN_HEADING_LEVEL &&
    raw.level <= SyncnotesFieldBounds.MAX_HEADING_LEVEL
      ? raw.level
      : null;

  const shared: SharedLocatorFields = {
    kind,
    language,
    level,
    sourceBlockOrdinal:
      typeof raw.sourceBlockOrdinal === 'number' &&
      Number.isInteger(raw.sourceBlockOrdinal)
        ? raw.sourceBlockOrdinal
        : block.ordinal,
    sourceBlockId:
      typeof raw.sourceBlockId === 'string' ? raw.sourceBlockId : null,
    fragmentIndex:
      typeof raw.fragmentIndex === 'number' &&
      Number.isInteger(raw.fragmentIndex)
        ? raw.fragmentIndex
        : 1,
    fragmentCount:
      typeof raw.fragmentCount === 'number' &&
      Number.isInteger(raw.fragmentCount)
        ? raw.fragmentCount
        : 1,
    documentId:
      typeof raw.documentId === 'string'
        ? raw.documentId
        : (material.sources[0]?.reference?.trim() ?? null),
    materialId: material.id,
    versionId: block.versionId,
    versionNumber,
    sourceVersionId:
      typeof raw.sourceVersionId === 'string' ? raw.sourceVersionId : null,
    sourceVersionNumber:
      typeof raw.sourceVersionNumber === 'number' &&
      Number.isInteger(raw.sourceVersionNumber)
        ? raw.sourceVersionNumber
        : null,
    subjectId: material.subjectId,
    periodId: material.periodId,
  };

  const sourceLocator: NormalizedSourceLocator =
    format === SyncnotesFormat.PDF
      ? buildPdfSourceLocator(raw, block.ordinal, shared)
      : buildXlsxSourceLocator(raw, shared);

  return {
    id: block.id,
    materialId: material.id,
    versionId: block.versionId,
    versionNumber,
    sourceVersionId: shared.sourceVersionId,
    sourceVersionNumber: shared.sourceVersionNumber,
    ordinal: block.ordinal,
    blockType: block.blockType,
    kind,
    text: block.text,
    language,
    level,
    locator: sourceLocator.localizer,
    sourceLocator,
  };
}

function buildPdfSourceLocator(
  raw: Record<string, unknown>,
  ordinal: number,
  shared: SharedLocatorFields,
): NormalizedPdfSourceLocator {
  const page =
    typeof raw.page === 'number' && Number.isInteger(raw.page) ? raw.page : 1;
  const pageCount =
    typeof raw.pageCount === 'number' && Number.isInteger(raw.pageCount)
      ? raw.pageCount
      : null;
  const blockIndexOnPage =
    typeof raw.blockIndexOnPage === 'number' &&
    Number.isInteger(raw.blockIndexOnPage)
      ? raw.blockIndexOnPage
      : ordinal + 1;
  const localizer =
    typeof raw.localizer === 'string' && raw.localizer.trim().length > 0
      ? raw.localizer.trim()
      : `page:${page}#block:${blockIndexOnPage}`;
  const locator =
    typeof raw.locator === 'string' && raw.locator.trim().length > 0
      ? raw.locator.trim()
      : `page ${page}, block ${blockIndexOnPage}`;

  return {
    normalized: true,
    schemaVersion: NORMALIZATION_SCHEMA_VERSION,
    format: SyncnotesFormat.PDF,
    page,
    pageCount,
    blockIndexOnPage,
    heading: typeof raw.heading === 'string' ? raw.heading : null,
    kind: shared.kind,
    language: shared.language,
    level: shared.level,
    localizer,
    locator,
    sourceBlockOrdinal: shared.sourceBlockOrdinal,
    ...(shared.sourceBlockId ? { sourceBlockId: shared.sourceBlockId } : {}),
    fragmentIndex: shared.fragmentIndex,
    fragmentCount: shared.fragmentCount,
    documentId: shared.documentId,
    materialId: shared.materialId,
    versionId: shared.versionId,
    versionNumber: shared.versionNumber,
    sourceVersionId: shared.sourceVersionId,
    sourceVersionNumber: shared.sourceVersionNumber,
    subjectId: shared.subjectId,
    periodId: shared.periodId,
  };
}

function buildXlsxSourceLocator(
  raw: Record<string, unknown>,
  shared: SharedLocatorFields,
): NormalizedXlsxSourceLocator {
  const sheetName =
    typeof raw.sheetName === 'string' && raw.sheetName.trim().length > 0
      ? raw.sheetName.trim()
      : DEFAULT_XLSX_SHEET_NAME;
  const cell = typeof raw.cell === 'string' ? raw.cell : null;
  const range = typeof raw.range === 'string' ? raw.range : cell;
  const sheetRange = typeof raw.sheetRange === 'string' ? raw.sheetRange : null;
  const localizer =
    typeof raw.localizer === 'string' && raw.localizer.trim().length > 0
      ? raw.localizer.trim()
      : sheetRange
        ? `sheet:${sheetRange}`
        : `sheet:${sheetName}`;
  const locator =
    typeof raw.locator === 'string' && raw.locator.trim().length > 0
      ? raw.locator.trim()
      : `sheet "${sheetName}"`;

  return {
    normalized: true,
    schemaVersion: NORMALIZATION_SCHEMA_VERSION,
    format: SyncnotesFormat.XLSX,
    sheetName,
    sheetIndex: typeof raw.sheetIndex === 'number' ? raw.sheetIndex : null,
    sheetCount: typeof raw.sheetCount === 'number' ? raw.sheetCount : null,
    row: typeof raw.row === 'number' ? raw.row : null,
    rowStart: typeof raw.rowStart === 'number' ? raw.rowStart : null,
    rowEnd: typeof raw.rowEnd === 'number' ? raw.rowEnd : null,
    columnStart: typeof raw.columnStart === 'string' ? raw.columnStart : null,
    columnEnd: typeof raw.columnEnd === 'string' ? raw.columnEnd : null,
    cell,
    cells: Array.isArray(raw.cells)
      ? raw.cells.filter((entry): entry is string => typeof entry === 'string')
      : [],
    range,
    sheetRange,
    kind: shared.kind,
    language: shared.language,
    level: shared.level,
    localizer,
    locator,
    sourceBlockOrdinal: shared.sourceBlockOrdinal,
    ...(shared.sourceBlockId ? { sourceBlockId: shared.sourceBlockId } : {}),
    fragmentIndex: shared.fragmentIndex,
    fragmentCount: shared.fragmentCount,
    ...(raw.formulaPolicy === 'stored_value_no_recalculation'
      ? { formulaPolicy: raw.formulaPolicy as XlsxFormulaPolicy }
      : {}),
    ...(typeof raw.hasCachedValue === 'boolean'
      ? { hasCachedValue: raw.hasCachedValue }
      : {}),
    ...(raw.recalculated === false ? { recalculated: false as const } : {}),
    ...(typeof raw.flaggedFormula === 'boolean'
      ? { flaggedFormula: raw.flaggedFormula }
      : {}),
    documentId: shared.documentId,
    materialId: shared.materialId,
    versionId: shared.versionId,
    versionNumber: shared.versionNumber,
    sourceVersionId: shared.sourceVersionId,
    sourceVersionNumber: shared.sourceVersionNumber,
    subjectId: shared.subjectId,
    periodId: shared.periodId,
  };
}

/**
 * Resolves the normalized block kind from persisted JSON or Prisma ContentBlockType.
 */
export function resolveKindFromPersisted(
  rawKind: unknown,
  blockType: ContentBlockType,
): NormalizedBlockKind {
  if (
    rawKind === SyncnotesNormalizedKind.HEADING ||
    rawKind === SyncnotesNormalizedKind.PARAGRAPH ||
    rawKind === SyncnotesNormalizedKind.CODE ||
    rawKind === SyncnotesNormalizedKind.MATH ||
    rawKind === SyncnotesNormalizedKind.TABLE
  ) {
    return rawKind;
  }
  switch (blockType) {
    case ContentBlockType.CODE:
      return SyncnotesNormalizedKind.CODE;
    case ContentBlockType.FORMULA:
      return SyncnotesNormalizedKind.MATH;
    case ContentBlockType.TABLE:
      return SyncnotesNormalizedKind.TABLE;
    default:
      return SyncnotesNormalizedKind.PARAGRAPH;
  }
}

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
