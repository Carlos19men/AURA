import { ContentBlockType } from '@prisma/client';
import {
  DEFAULT_XLSX_SHEET_NAME,
  SyncnotesFieldBounds,
  SyncnotesFormat,
  SyncnotesNormalizedKind,
} from '../../syncnotes.constants.js';
import { NORMALIZATION_SCHEMA_VERSION } from '../../domain/content-normalization.types.js';
import type {
  NormalizedBlockKind,
  NormalizedPdfSourceLocator,
  NormalizedSourceFormat,
  NormalizedSourceLocator,
  NormalizedXlsxSourceLocator,
  PersistedNormalizedFragment,
} from '../../domain/content-normalization.types.js';
import type { XlsxFormulaPolicy } from '../../domain/xlsx-extraction.types.js';
import type {
  LoadedBlockRow,
  LoadedMaterialRecord,
} from './normalization-types.js';
import { asRecord } from './normalization-validation.helpers.js';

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
