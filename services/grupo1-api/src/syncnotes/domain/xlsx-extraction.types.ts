import {
  ContentBlockType,
  MaterialVersionStatus,
  OperationStatus,
} from '@prisma/client';
import { SyncnotesProcessingError } from '../infrastructure/import-worker.service.js';

/**
 * Injection token for a decoupled platform document binary reader.
 *
 * SyncNotes never fetches arbitrary URLs; callers either pass validated XLSX
 * bytes directly or bind an authorized document reader for `documentId`.
 */
export const SYNCNOTES_XLSX_DOCUMENT_READER = Symbol(
  'SYNCNOTES_XLSX_DOCUMENT_READER',
);

/**
 * Explicit SN-08 formula handling policy:
 *
 * - Macros are NEVER executed; workbooks containing VBA/XLM macro parts are rejected.
 * - Formulas are NEVER executed or recalculated.
 * - When a formula cell carries a stored/cached value (`<v>`) written by the
 *   spreadsheet tool, SyncNotes preserves that stored value as-is alongside the
 *   inert formula expression (`recalculated: false`).
 * - When a formula cell has no stored cached value, SyncNotes does NOT compute
 *   or invent a value (`cachedValue: null`, `hasCachedValue: false`) and emits a
 *   warning so downstream consumers know recalculation was not performed.
 */
export const XLSX_FORMULA_POLICY = 'stored_value_no_recalculation' as const;

export type XlsxFormulaPolicy = typeof XLSX_FORMULA_POLICY;

export type XlsxBlockKind = 'table_row' | 'formula_cell';

export type XlsxCellDataType =
  | 'string'
  | 'number'
  | 'boolean'
  | 'date'
  | 'error'
  | 'formula';

export type XlsxSheetState = 'visible' | 'hidden' | 'veryHidden';

export type XlsxExtractionStatus =
  | 'extracted'
  | 'insufficient_content'
  | 'failed';

export type XlsxExtractionErrorCode =
  | 'XLSX_CORRUPT'
  | 'XLSX_ENCRYPTED'
  | 'XLSX_LEGACY_XLS_NOT_SUPPORTED'
  | 'XLSX_MACROS_NOT_ALLOWED'
  | 'XLSX_SHEET_LIMIT_EXCEEDED'
  | 'XLSX_NO_CONTENT'
  | 'XLSX_DOCUMENT_UNAVAILABLE'
  | 'XLSX_EXTRACTION_FAILED';

export type XlsxExtractionWarningCode =
  | 'XLSX_EMPTY_SHEETS'
  | 'XLSX_FORMULA_WITHOUT_CACHED_VALUE'
  | 'XLSX_UNSAFE_FORMULA_FLAGGED'
  | 'XLSX_FORMULA_ERROR_VALUE';

/**
 * Structured locator persisted in `ContentBlock.sourceLocator` (JsonB).
 * Preserves sheet, row, cell, range, qualified sheet range, formula policy
 * metadata, and material/version/subject/period provenance.
 */
export interface XlsxSourceLocator {
  format: 'xlsx';
  sheetName: string;
  sheetIndex: number;
  sheetCount: number;
  row: number;
  rowStart: number;
  rowEnd: number;
  columnStart: string;
  columnEnd: string;
  cell: string | null;
  cells: string[];
  range: string;
  sheetRange: string;
  localizer: string;
  locator: string;
  kind: XlsxBlockKind;
  formulaPolicy?: XlsxFormulaPolicy;
  hasCachedValue?: boolean;
  recalculated?: false;
  flaggedFormula?: boolean;
  documentId: string | null;
  materialId?: string;
  versionNumber?: number;
  subjectId?: string;
  periodId?: string;
}

export interface ExtractedXlsxCell {
  address: string;
  row: number;
  column: string;
  columnIndex: number;
  dataType: XlsxCellDataType;
  /**
   * Extracted literal value, or the stored cached value for a formula cell
   * when present in the workbook XML. Always `null` for formula cells without
   * a stored cached value (never recalculated or invented).
   */
  value: string | null;
  formula: string | null;
  hasCachedValue: boolean;
  cachedValue: string | null;
  recalculated: false;
  flaggedFormula: boolean;
}

export interface ExtractedXlsxRow {
  rowNumber: number;
  range: string;
  sheetRange: string;
  cells: ExtractedXlsxCell[];
}

export interface ExtractedXlsxBlock {
  ordinal: number;
  blockType: ContentBlockType;
  kind: XlsxBlockKind;
  text: string;
  sheetName: string;
  sheetIndex: number;
  row: number;
  range: string;
  sourceLocator: XlsxSourceLocator;
}

export interface ExtractedXlsxSheet {
  sheetName: string;
  sheetIndex: number;
  sheetId: string;
  state: XlsxSheetState;
  hasContent: boolean;
  declaredDimension: string | null;
  usedRange: string | null;
  rowCount: number;
  cellCount: number;
  formulaCount: number;
  rows: ExtractedXlsxRow[];
  blocks: ExtractedXlsxBlock[];
  warning: 'SHEET_EMPTY' | null;
}

export interface XlsxExtractionWarning {
  code: XlsxExtractionWarningCode;
  message: string;
  sheets?: string[];
  cells?: string[];
}

export interface XlsxExtractionErrorDetail {
  code: XlsxExtractionErrorCode;
  message: string;
}

export interface XlsxExtractionOptions {
  documentId?: string | null;
  fallbackTitle?: string | null;
  subjectId?: string | null;
  periodId?: string | null;
  maxSheets?: number;
  maxUncompressedBytes?: number;
  declaredMetadata?: Record<string, unknown> | null;
}

export interface RawXlsxExtractionResult {
  status: XlsxExtractionStatus;
  title: string | null;
  formulaPolicy: XlsxFormulaPolicy;
  sheetCount: number;
  sheets: ExtractedXlsxSheet[];
  emptySheets: string[];
  totalRows: number;
  totalCells: number;
  totalFormulas: number;
  blocks: ExtractedXlsxBlock[];
  requiresReview: boolean;
  warnings: XlsxExtractionWarning[];
  error: XlsxExtractionErrorDetail | null;
}

export interface XlsxDocumentReadRequest {
  documentId: string;
  ownerId: string;
  materialId: string;
}

export interface XlsxDocumentPayload {
  content: Buffer | Uint8Array;
}

export interface XlsxDocumentReader {
  readXlsx(request: XlsxDocumentReadRequest): Promise<XlsxDocumentPayload>;
}

export interface ExtractMaterialXlsxInput {
  materialId: string;
  ownerId?: string;
  content?: Buffer | Uint8Array;
  maxSheets?: number;
  maxUncompressedBytes?: number;
  correlationId?: string;
}

export interface PersistedXlsxBlock {
  id: string;
  versionId: string;
  ordinal: number;
  blockType: ContentBlockType;
  text: string;
  sourceLocator: XlsxSourceLocator;
}

/**
 * Internal contract returned by `XlsxExtractionService.extractMaterialXlsx`.
 * Always preserves material, subject, period, version, operation, and source
 * references even when extraction reports insufficient content or fails.
 */
export interface XlsxMaterialExtractionResult {
  status: XlsxExtractionStatus;
  materialId: string;
  subjectId: string;
  periodId: string;
  versionId: string;
  versionNumber: number;
  versionStatus: MaterialVersionStatus;
  operationId: string;
  operationStatus: OperationStatus;
  documentId: string;
  checksum: string | null;
  title: string | null;
  formulaPolicy: XlsxFormulaPolicy;
  sheetCount: number;
  sheets: ExtractedXlsxSheet[];
  emptySheets: string[];
  totalRows: number;
  totalCells: number;
  totalFormulas: number;
  blocks: PersistedXlsxBlock[];
  requiresReview: boolean;
  warnings: XlsxExtractionWarning[];
  error: XlsxExtractionErrorDetail | null;
}

export class XlsxExtractionError extends SyncnotesProcessingError {
  readonly extractionCode: XlsxExtractionErrorCode;

  constructor(code: XlsxExtractionErrorCode, message: string) {
    super(code, message);
    this.name = 'XlsxExtractionError';
    this.extractionCode = code;
  }
}
