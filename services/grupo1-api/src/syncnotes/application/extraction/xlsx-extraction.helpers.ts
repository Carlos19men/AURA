import { UnprocessableEntityException } from '@nestjs/common';
import { MaterialVersionStatus, OperationStatus } from '@prisma/client';
import { XLSX_MEDIA_TYPE } from '../../domain/import-validation.js';
import {
  XLSX_FORMULA_POLICY,
  type ExtractedXlsxBlock,
  type ExtractedXlsxSheet,
  type PersistedXlsxBlock,
  type RawXlsxExtractionResult,
  type XlsxExtractionErrorCode,
  type XlsxMaterialExtractionResult,
  type XlsxSourceLocator,
} from '../../domain/xlsx-extraction.types.js';
import {
  LEGACY_XLS_MEDIA_TYPES,
  SyncnotesErrorCode,
  SyncnotesErrorMessage,
  SyncnotesExtension,
  SyncnotesFormat,
  SyncnotesPipelineStatus,
  XLSX_MACRO_ENABLED_MEDIA_TOKEN,
} from '../../syncnotes.constants.js';
import {
  assertNotCorruptedOrProtected,
  extractBaseSourceFields,
  isPlainObject,
  type PersistedMaterialSourceRecord,
} from './extraction-common.helpers.js';

/** Validated persisted XLSX source metadata. */
export interface ValidatedPersistedXlsxSource {
  documentId: string;
  declaredMetadata: Record<string, unknown> | null;
}

/** Traceability identifiers added to every XLSX block sourceLocator. */
export interface XlsxTraceabilityContext {
  materialId: string;
  versionNumber: number;
  subjectId: string;
  periodId: string;
}

/** Prepared XLSX block ready to be persisted with an enriched sourceLocator. */
export interface PreparedXlsxBlock {
  ordinal: number;
  blockType: ExtractedXlsxBlock['blockType'];
  text: string;
  sourceLocator: XlsxSourceLocator;
}

/** Context required to build a failed XLSX extraction response. */
export interface XlsxFailureResultInput {
  status: XlsxMaterialExtractionResult['status'];
  materialId: string;
  subjectId: string;
  periodId: string;
  versionId: string;
  versionNumber: number;
  operationId: string;
  documentId: string;
  checksum: string | null;
  title: string | null;
  errorCode: XlsxExtractionErrorCode;
  errorMessage: string;
  raw?: RawXlsxExtractionResult;
}

/** Context required to build a succeeded XLSX extraction response. */
export interface XlsxSuccessResultInput {
  materialId: string;
  subjectId: string;
  periodId: string;
  versionId: string;
  versionNumber: number;
  operationId: string;
  documentId: string;
  checksum: string | null;
  rawResult: RawXlsxExtractionResult;
  sheets: ExtractedXlsxSheet[];
  blocks: PersistedXlsxBlock[];
}

function normalizeOptionalString(value: unknown): string | undefined {
  return typeof value === 'string' ? value.trim().toLowerCase() : undefined;
}

/**
 * Validates that a persisted study material source represents an extractable XLSX workbook.
 */
export function validatePersistedXlsxSource(
  source: PersistedMaterialSourceRecord | undefined,
): ValidatedPersistedXlsxSource {
  const { documentId, metadata } = extractBaseSourceFields(source);
  const { format, mediaType, extension, fileName, declaredMetadata } = metadata;
  const normalizedFormat = normalizeOptionalString(format);
  const normalizedMediaType = normalizeOptionalString(mediaType);
  const normalizedExtension = normalizeOptionalString(extension);
  const normalizedFileName = normalizeOptionalString(fileName);
  const normalizedLabel = normalizeOptionalString(source?.label);

  if (
    normalizedFormat === SyncnotesFormat.XLS ||
    normalizedExtension === SyncnotesExtension.XLS ||
    normalizedExtension === SyncnotesFormat.XLS ||
    normalizedLabel === SyncnotesFormat.XLS ||
    (normalizedMediaType !== undefined &&
      LEGACY_XLS_MEDIA_TYPES.has(normalizedMediaType)) ||
    (normalizedFileName !== undefined &&
      normalizedFileName.endsWith(SyncnotesExtension.XLS))
  ) {
    throw new UnprocessableEntityException({
      code: SyncnotesErrorCode.LEGACY_XLS_NOT_SUPPORTED,
      message: SyncnotesErrorMessage.LEGACY_XLS_NOT_SUPPORTED,
    });
  }

  if (
    normalizedExtension === SyncnotesExtension.XLSM ||
    normalizedExtension === SyncnotesFormat.XLSM ||
    (normalizedMediaType !== undefined &&
      normalizedMediaType.includes(XLSX_MACRO_ENABLED_MEDIA_TOKEN)) ||
    (normalizedFileName !== undefined &&
      normalizedFileName.endsWith(SyncnotesExtension.XLSM))
  ) {
    throw new UnprocessableEntityException({
      code: SyncnotesErrorCode.MACROS_NOT_ALLOWED,
      message: SyncnotesErrorMessage.MACROS_NOT_ALLOWED,
    });
  }

  const formatIsXlsx = normalizedFormat === SyncnotesFormat.XLSX;
  const mediaTypeMatches =
    mediaType === undefined || normalizedMediaType === XLSX_MEDIA_TYPE;
  const extensionMatches =
    extension === undefined || normalizedExtension === SyncnotesExtension.XLSX;
  const labelMatches =
    source?.label === null || normalizedLabel === SyncnotesFormat.XLSX;

  if (
    !formatIsXlsx ||
    !mediaTypeMatches ||
    !extensionMatches ||
    !labelMatches
  ) {
    throw new UnprocessableEntityException({
      code: SyncnotesErrorCode.MATERIAL_NOT_XLSX,
      message: SyncnotesErrorMessage.MATERIAL_NOT_XLSX,
    });
  }

  const normalizedDeclared = isPlainObject(declaredMetadata)
    ? declaredMetadata
    : null;
  assertNotCorruptedOrProtected(normalizedDeclared);

  if (normalizedDeclared?.hasMacros === true) {
    throw new UnprocessableEntityException({
      code: SyncnotesErrorCode.MACROS_NOT_ALLOWED,
      message: SyncnotesErrorMessage.WORKBOOK_MACROS_NOT_ALLOWED,
    });
  }

  return {
    documentId,
    declaredMetadata: normalizedDeclared,
  };
}

/**
 * Attaches material, version, subject, and period traceability to extracted sheet blocks.
 */
export function enrichXlsxSheets(
  sheets: ExtractedXlsxSheet[],
  context: XlsxTraceabilityContext,
): ExtractedXlsxSheet[] {
  return sheets.map((sheet) => ({
    ...sheet,
    blocks: sheet.blocks.map((block) => ({
      ...block,
      sourceLocator: {
        ...block.sourceLocator,
        ...context,
      },
    })),
  }));
}

/**
 * Prepares extracted XLSX blocks for persistence with ordinal and enriched sourceLocator.
 */
export function buildXlsxBlocksToPersist(
  blocks: ExtractedXlsxBlock[],
  context: XlsxTraceabilityContext,
): PreparedXlsxBlock[] {
  return blocks.map((block, ordinal) => ({
    ordinal,
    blockType: block.blockType,
    text: block.text,
    sourceLocator: {
      ...block.sourceLocator,
      ...context,
    },
  }));
}

/**
 * Maps persisted database block rows back to PersistedXlsxBlock objects using prepared locators.
 */
export function mapPersistedXlsxBlocks(
  persistedBlocks: Array<{
    id: string;
    versionId: string;
    ordinal: number;
    blockType: PersistedXlsxBlock['blockType'];
    text: string;
  }>,
  blocksToPersist: PreparedXlsxBlock[],
): PersistedXlsxBlock[] {
  return persistedBlocks.map((persisted, index) => ({
    id: persisted.id,
    versionId: persisted.versionId,
    ordinal: persisted.ordinal,
    blockType: persisted.blockType,
    text: persisted.text,
    sourceLocator: blocksToPersist[index]!.sourceLocator,
  }));
}

/**
 * Builds the standardized result payload for a failed XLSX extraction.
 */
export function buildXlsxFailureResult(
  input: XlsxFailureResultInput,
): XlsxMaterialExtractionResult {
  const { raw } = input;
  return {
    status: input.status,
    materialId: input.materialId,
    subjectId: input.subjectId,
    periodId: input.periodId,
    versionId: input.versionId,
    versionNumber: input.versionNumber,
    versionStatus: MaterialVersionStatus.FAILED,
    operationId: input.operationId,
    operationStatus: OperationStatus.FAILED,
    documentId: input.documentId,
    checksum: input.checksum,
    title: raw?.title ?? input.title,
    formulaPolicy: raw?.formulaPolicy ?? XLSX_FORMULA_POLICY,
    sheetCount: raw?.sheetCount ?? 0,
    sheets: raw?.sheets ?? [],
    emptySheets: raw?.emptySheets ?? [],
    totalRows: raw?.totalRows ?? 0,
    totalCells: raw?.totalCells ?? 0,
    totalFormulas: raw?.totalFormulas ?? 0,
    blocks: [],
    requiresReview: raw?.requiresReview ?? false,
    warnings: raw?.warnings ?? [],
    error: {
      code: input.errorCode,
      message: input.errorMessage,
    },
  };
}

/**
 * Builds the standardized result payload for a succeeded XLSX extraction.
 */
export function buildXlsxSuccessResult(
  input: XlsxSuccessResultInput,
): XlsxMaterialExtractionResult {
  const { rawResult } = input;
  return {
    status: SyncnotesPipelineStatus.EXTRACTED,
    materialId: input.materialId,
    subjectId: input.subjectId,
    periodId: input.periodId,
    versionId: input.versionId,
    versionNumber: input.versionNumber,
    versionStatus: MaterialVersionStatus.READY,
    operationId: input.operationId,
    operationStatus: OperationStatus.SUCCEEDED,
    documentId: input.documentId,
    checksum: input.checksum,
    title: rawResult.title,
    formulaPolicy: rawResult.formulaPolicy,
    sheetCount: rawResult.sheetCount,
    sheets: input.sheets,
    emptySheets: rawResult.emptySheets,
    totalRows: rawResult.totalRows,
    totalCells: rawResult.totalCells,
    totalFormulas: rawResult.totalFormulas,
    blocks: input.blocks,
    requiresReview: rawResult.requiresReview,
    warnings: rawResult.warnings,
    error: null,
  };
}
