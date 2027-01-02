import {
  ContentBlockType,
  MaterialVersionStatus,
  OperationStatus,
  Prisma,
} from '@prisma/client';
import { SyncnotesProcessingError } from '../infrastructure/import-worker.service.js';
import type {
  PdfExtractionErrorCode,
  PdfMaterialExtractionResult,
  PdfSourceLocator,
  RawPdfExtractionResult,
} from './pdf-extraction.types.js';
import type {
  RawXlsxExtractionResult,
  XlsxExtractionErrorCode,
  XlsxFormulaPolicy,
  XlsxMaterialExtractionResult,
  XlsxSourceLocator,
} from './xlsx-extraction.types.js';

export const NORMALIZATION_SCHEMA_VERSION = 1 as const;
export const DEFAULT_MAX_FRAGMENT_CHARS = 1200;
export const MIN_CONFIGURABLE_FRAGMENT_CHARS = 20;
export const DEFAULT_MIN_NORMALIZED_CHARS = 10;

export type NormalizedSourceFormat = 'pdf' | 'xlsx';

export type NormalizedBlockKind =
  | 'heading'
  | 'paragraph'
  | 'code'
  | 'math'
  | 'table';

export type ContentNormalizationStatus =
  | 'normalized'
  | 'insufficient_content'
  | 'failed';

export type ContentNormalizationErrorCode =
  | 'NORMALIZATION_INSUFFICIENT_CONTENT'
  | 'NORMALIZATION_NO_BLOCKS'
  | 'NORMALIZATION_SOURCE_FAILED'
  | 'NORMALIZATION_UNSUPPORTED_SOURCE'
  | 'NORMALIZATION_FAILED'
  | PdfExtractionErrorCode
  | XlsxExtractionErrorCode;

export type ContentNormalizationWarningCode =
  | 'FRAGMENT_SPLIT'
  | 'LANGUAGE_INDETERMINATE'
  | 'HEADING_LEVEL_INFERRED'
  | 'UPSTREAM_EXTRACTION_WARNING';

export const INSUFFICIENT_CONTENT_ERROR_CODES: ReadonlySet<string> = new Set([
  'PDF_OCR_REQUIRED',
  'PDF_NO_TEXT_CONTENT',
  'PDF_INSUFFICIENT_CONTENT',
  'XLSX_NO_CONTENT',
  'NORMALIZATION_INSUFFICIENT_CONTENT',
  'NORMALIZATION_NO_BLOCKS',
]);

export interface NormalizedSourceLocatorBase {
  normalized: true;
  schemaVersion: typeof NORMALIZATION_SCHEMA_VERSION;
  format: NormalizedSourceFormat;
  kind: NormalizedBlockKind;
  language: string | null;
  level: number | null;
  localizer: string;
  locator: string;
  sourceBlockOrdinal: number;
  sourceBlockId?: string | null;
  fragmentIndex: number;
  fragmentCount: number;
  documentId: string | null;
  materialId?: string;
  versionId?: string;
  versionNumber?: number;
  sourceVersionId?: string | null;
  sourceVersionNumber?: number | null;
  subjectId?: string;
  periodId?: string;
}

export interface NormalizedPdfSourceLocator extends NormalizedSourceLocatorBase {
  format: 'pdf';
  page: number;
  pageCount: number | null;
  blockIndexOnPage: number | null;
  heading: string | null;
}

export interface NormalizedXlsxSourceLocator
  extends NormalizedSourceLocatorBase {
  format: 'xlsx';
  sheetName: string;
  sheetIndex: number | null;
  sheetCount: number | null;
  row: number | null;
  rowStart: number | null;
  rowEnd: number | null;
  columnStart: string | null;
  columnEnd: string | null;
  cell: string | null;
  cells: string[];
  range: string | null;
  sheetRange: string | null;
  formulaPolicy?: XlsxFormulaPolicy;
  hasCachedValue?: boolean;
  recalculated?: false;
  flaggedFormula?: boolean;
}

export type NormalizedSourceLocator =
  | NormalizedPdfSourceLocator
  | NormalizedXlsxSourceLocator;

export interface ContentNormalizationWarning {
  code: ContentNormalizationWarningCode;
  message: string;
  upstreamCode?: string;
  sourceBlockOrdinal?: number;
}

export interface ContentNormalizationErrorDetail {
  code: ContentNormalizationErrorCode;
  message: string;
}

export interface NormalizedFragment {
  ordinal: number;
  blockType: ContentBlockType;
  kind: NormalizedBlockKind;
  text: string;
  language: string | null;
  level: number | null;
  locator: string;
  sourceLocator: NormalizedSourceLocator;
}

export interface PersistedNormalizedFragment extends NormalizedFragment {
  id: string;
  materialId: string;
  versionId: string;
  versionNumber: number;
  sourceVersionId: string | null;
  sourceVersionNumber: number | null;
}

export interface NormalizationOptions {
  maxFragmentChars?: number;
  minNormalizedChars?: number;
  defaultLanguage?: string | null;
  documentId?: string | null;
  subjectId?: string;
  periodId?: string;
}

export interface ExtractionBlockLike {
  id?: string;
  ordinal: number;
  blockType: ContentBlockType;
  text: string;
  sourceLocator:
    | Prisma.JsonValue
    | PdfSourceLocator
    | XlsxSourceLocator
    | Record<string, unknown>;
}

export type SupportedExtractionResult =
  | RawPdfExtractionResult
  | PdfMaterialExtractionResult
  | RawXlsxExtractionResult
  | XlsxMaterialExtractionResult;

export interface NormalizeBlocksInput {
  format: NormalizedSourceFormat;
  blocks: ExtractionBlockLike[];
  options?: NormalizationOptions;
  upstreamStatus?: 'extracted' | 'insufficient_content' | 'failed';
  upstreamError?: {
    code: ContentNormalizationErrorCode;
    message: string;
  } | null;
  upstreamWarnings?: Array<{ code: string; message: string }>;
  upstreamRequiresReview?: boolean;
}

export interface RawContentNormalizationResult {
  status: ContentNormalizationStatus;
  format: NormalizedSourceFormat;
  documentLanguage: string | null;
  normalizationChecksum: string;
  fragments: NormalizedFragment[];
  normalizedCharCount: number;
  sourceBlockCount: number;
  fragmentCount: number;
  requiresReview: boolean;
  warnings: ContentNormalizationWarning[];
  error: ContentNormalizationErrorDetail | null;
}

export interface NormalizeMaterialVersionInput {
  materialId: string;
  ownerId?: string;
  sourceVersionId?: string;
  sourceVersionNumber?: number;
  idempotencyKey?: string;
  forceNewVersion?: boolean;
  correlationId?: string;
  options?: NormalizationOptions;
}

export interface NormalizeExtractionResultInput {
  materialId: string;
  ownerId?: string;
  extractionResult: SupportedExtractionResult;
  sourceVersionId?: string;
  sourceVersionNumber?: number;
  idempotencyKey?: string;
  forceNewVersion?: boolean;
  correlationId?: string;
  options?: NormalizationOptions;
}

export interface GetNormalizedFragmentsInput {
  materialId: string;
  actorId?: string;
  ownerId?: string;
  scopes?: readonly string[] | string;
  versionId?: string;
  versionNumber?: number;
}

export interface NormalizedFragmentsView {
  materialId: string;
  subjectId: string;
  periodId: string;
  versionId: string;
  versionNumber: number;
  versionStatus: MaterialVersionStatus;
  sourceVersionId: string | null;
  sourceVersionNumber: number | null;
  format: NormalizedSourceFormat | null;
  checksum: string | null;
  fragments: PersistedNormalizedFragment[];
}

export interface MaterialNormalizationResult {
  status: ContentNormalizationStatus;
  deduplicated: boolean;
  format: NormalizedSourceFormat;
  materialId: string;
  subjectId: string;
  periodId: string;
  versionId: string;
  versionNumber: number;
  versionStatus: MaterialVersionStatus;
  sourceVersionId: string | null;
  sourceVersionNumber: number | null;
  operationId: string;
  operationStatus: OperationStatus;
  documentId: string | null;
  checksum: string;
  documentLanguage: string | null;
  fragments: PersistedNormalizedFragment[];
  normalizedCharCount: number;
  sourceBlockCount: number;
  fragmentCount: number;
  requiresReview: boolean;
  warnings: ContentNormalizationWarning[];
  error: ContentNormalizationErrorDetail | null;
}

export class ContentNormalizationError extends SyncnotesProcessingError {
  readonly normalizationCode: ContentNormalizationErrorCode;

  constructor(code: ContentNormalizationErrorCode, message: string) {
    super(code, message);
    this.name = 'ContentNormalizationError';
    this.normalizationCode = code;
  }
}
