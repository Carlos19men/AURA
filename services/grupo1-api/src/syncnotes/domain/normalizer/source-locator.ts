import {
  NORMALIZATION_SCHEMA_VERSION,
  type NormalizationOptions,
  type NormalizedBlockKind,
  type NormalizedPdfSourceLocator,
  type NormalizedSourceFormat,
  type NormalizedSourceLocator,
  type NormalizedXlsxSourceLocator,
} from '../content-normalization.types.js';
import type { XlsxFormulaPolicy } from '../xlsx-extraction.types.js';
import {
  NORMALIZER_DEFAULTS,
  NORMALIZER_LIMITS,
} from './normalizer.constants.js';

/** Parameters required to construct a normalized PDF or XLSX source locator. */
export interface BuildLocatorParams {
  format: NormalizedSourceFormat;
  rawLocator: Record<string, unknown>;
  sourceBlockOrdinal: number;
  sourceBlockId: string | null;
  kind: NormalizedBlockKind;
  language: string | null;
  level: number | null;
  fragmentIndex: number;
  fragmentCount: number;
  options?: NormalizationOptions;
}

interface CommonLocatorFields {
  documentId: string | null;
  subjectId: string | undefined;
  periodId: string | undefined;
}

/** Build a traceable normalized source locator for a PDF or XLSX fragment. */
export function buildNormalizedSourceLocator(
  params: BuildLocatorParams,
): NormalizedSourceLocator {
  const { rawLocator, options } = params;
  const common: CommonLocatorFields = {
    documentId:
      options?.documentId ??
      (typeof rawLocator.documentId === 'string'
        ? rawLocator.documentId
        : null),
    subjectId:
      options?.subjectId ??
      (typeof rawLocator.subjectId === 'string'
        ? rawLocator.subjectId
        : undefined),
    periodId:
      options?.periodId ??
      (typeof rawLocator.periodId === 'string'
        ? rawLocator.periodId
        : undefined),
  };

  if (params.format === 'pdf') {
    return buildPdfSourceLocator(params, common);
  }
  return buildXlsxSourceLocator(params, common);
}

function buildPdfSourceLocator(
  params: BuildLocatorParams,
  common: CommonLocatorFields,
): NormalizedPdfSourceLocator {
  const {
    rawLocator,
    sourceBlockOrdinal,
    sourceBlockId,
    kind,
    language,
    level,
    fragmentIndex,
    fragmentCount,
  } = params;

  const page =
    typeof rawLocator.page === 'number' &&
    Number.isInteger(rawLocator.page) &&
    rawLocator.page > 0
      ? rawLocator.page
      : NORMALIZER_LIMITS.DEFAULT_PDF_PAGE;
  const pageCount =
    typeof rawLocator.pageCount === 'number' &&
    Number.isInteger(rawLocator.pageCount) &&
    rawLocator.pageCount > 0
      ? rawLocator.pageCount
      : null;
  const blockIndexOnPage =
    typeof rawLocator.blockIndexOnPage === 'number' &&
    Number.isInteger(rawLocator.blockIndexOnPage) &&
    rawLocator.blockIndexOnPage > 0
      ? rawLocator.blockIndexOnPage
      : sourceBlockOrdinal + 1;
  const heading =
    typeof rawLocator.heading === 'string' &&
    rawLocator.heading.trim().length > 0
      ? rawLocator.heading.trim()
      : null;

  const baseLocalizer =
    typeof rawLocator.localizer === 'string' &&
    rawLocator.localizer.trim().length > 0
      ? stripFragmentSuffix(rawLocator.localizer.trim())
      : `page:${page}#block:${blockIndexOnPage}`;
  const localizer =
    fragmentCount > 1
      ? `${baseLocalizer}#fragment:${fragmentIndex}`
      : baseLocalizer;

  const baseLocator =
    typeof rawLocator.locator === 'string' &&
    rawLocator.locator.trim().length > 0
      ? stripHumanFragmentSuffix(rawLocator.locator.trim())
      : `page ${page}, block ${blockIndexOnPage}`;
  const locator =
    fragmentCount > 1
      ? `${baseLocator}, fragment ${fragmentIndex}/${fragmentCount}`
      : baseLocator;

  return {
    normalized: true,
    schemaVersion: NORMALIZATION_SCHEMA_VERSION,
    format: 'pdf',
    page,
    pageCount,
    blockIndexOnPage,
    heading,
    kind,
    language,
    level,
    localizer,
    locator,
    sourceBlockOrdinal,
    ...(sourceBlockId ? { sourceBlockId } : {}),
    fragmentIndex,
    fragmentCount,
    documentId: common.documentId,
    ...(common.subjectId ? { subjectId: common.subjectId } : {}),
    ...(common.periodId ? { periodId: common.periodId } : {}),
  };
}

function buildXlsxSourceLocator(
  params: BuildLocatorParams,
  common: CommonLocatorFields,
): NormalizedXlsxSourceLocator {
  const {
    rawLocator,
    sourceBlockOrdinal,
    sourceBlockId,
    kind,
    language,
    level,
    fragmentIndex,
    fragmentCount,
  } = params;

  const sheetName =
    typeof rawLocator.sheetName === 'string' &&
    rawLocator.sheetName.trim().length > 0
      ? rawLocator.sheetName.trim()
      : NORMALIZER_DEFAULTS.SHEET_NAME;
  const sheetIndex =
    typeof rawLocator.sheetIndex === 'number' &&
    Number.isInteger(rawLocator.sheetIndex)
      ? rawLocator.sheetIndex
      : null;
  const sheetCount =
    typeof rawLocator.sheetCount === 'number' &&
    Number.isInteger(rawLocator.sheetCount)
      ? rawLocator.sheetCount
      : null;
  const row =
    typeof rawLocator.row === 'number' && Number.isInteger(rawLocator.row)
      ? rawLocator.row
      : null;
  const rowStart =
    typeof rawLocator.rowStart === 'number' &&
    Number.isInteger(rawLocator.rowStart)
      ? rawLocator.rowStart
      : row;
  const rowEnd =
    typeof rawLocator.rowEnd === 'number' && Number.isInteger(rawLocator.rowEnd)
      ? rawLocator.rowEnd
      : row;
  const columnStart =
    typeof rawLocator.columnStart === 'string' ? rawLocator.columnStart : null;
  const columnEnd =
    typeof rawLocator.columnEnd === 'string' ? rawLocator.columnEnd : null;
  const cell = typeof rawLocator.cell === 'string' ? rawLocator.cell : null;
  const cells = Array.isArray(rawLocator.cells)
    ? rawLocator.cells.filter((entry): entry is string => typeof entry === 'string')
    : cell
      ? [cell]
      : [];
  const range =
    typeof rawLocator.range === 'string' && rawLocator.range.trim().length > 0
      ? rawLocator.range.trim()
      : cell;
  const sheetRange =
    typeof rawLocator.sheetRange === 'string' &&
    rawLocator.sheetRange.trim().length > 0
      ? rawLocator.sheetRange.trim()
      : range
        ? formatSheetRangeRef(sheetName, range)
        : null;

  const baseLocalizer =
    typeof rawLocator.localizer === 'string' &&
    rawLocator.localizer.trim().length > 0
      ? stripFragmentSuffix(rawLocator.localizer.trim())
      : sheetRange
        ? `sheet:${sheetRange}`
        : `sheet:${sheetName}#block:${sourceBlockOrdinal + 1}`;
  const localizer =
    fragmentCount > 1
      ? `${baseLocalizer}#fragment:${fragmentIndex}`
      : baseLocalizer;

  const baseLocator =
    typeof rawLocator.locator === 'string' &&
    rawLocator.locator.trim().length > 0
      ? stripHumanFragmentSuffix(rawLocator.locator.trim())
      : cell
        ? `sheet "${sheetName}", cell ${cell}`
        : range
          ? `sheet "${sheetName}", range ${range}`
          : `sheet "${sheetName}"`;
  const locator =
    fragmentCount > 1
      ? `${baseLocator}, fragment ${fragmentIndex}/${fragmentCount}`
      : baseLocator;

  const formulaPolicy =
    rawLocator.formulaPolicy === NORMALIZER_DEFAULTS.FORMULA_POLICY_STORED
      ? (NORMALIZER_DEFAULTS.FORMULA_POLICY_STORED as XlsxFormulaPolicy)
      : undefined;
  const hasCachedValue =
    typeof rawLocator.hasCachedValue === 'boolean'
      ? rawLocator.hasCachedValue
      : undefined;
  const recalculated =
    rawLocator.recalculated === false ? (false as const) : undefined;
  const flaggedFormula =
    typeof rawLocator.flaggedFormula === 'boolean'
      ? rawLocator.flaggedFormula
      : undefined;

  return {
    normalized: true,
    schemaVersion: NORMALIZATION_SCHEMA_VERSION,
    format: 'xlsx',
    sheetName,
    sheetIndex,
    sheetCount,
    row,
    rowStart,
    rowEnd,
    columnStart,
    columnEnd,
    cell,
    cells,
    range,
    sheetRange,
    kind,
    language,
    level,
    localizer,
    locator,
    sourceBlockOrdinal,
    ...(sourceBlockId ? { sourceBlockId } : {}),
    fragmentIndex,
    fragmentCount,
    ...(formulaPolicy !== undefined ? { formulaPolicy } : {}),
    ...(hasCachedValue !== undefined ? { hasCachedValue } : {}),
    ...(recalculated !== undefined ? { recalculated } : {}),
    ...(flaggedFormula !== undefined ? { flaggedFormula } : {}),
    documentId: common.documentId,
    ...(common.subjectId ? { subjectId: common.subjectId } : {}),
    ...(common.periodId ? { periodId: common.periodId } : {}),
  };
}

function formatSheetRangeRef(sheetName: string, range: string): string {
  if (/^[A-Za-z0-9_]+$/.test(sheetName)) {
    return `${sheetName}!${range}`;
  }
  return `'${sheetName.replace(/'/g, "''")}'!${range}`;
}

function stripFragmentSuffix(localizer: string): string {
  return localizer.replace(/#fragment:\d+$/i, '');
}

function stripHumanFragmentSuffix(locator: string): string {
  return locator.replace(/,\s*fragment\s+\d+\/\d+$/i, '');
}
