import {
  ContentBlockType,
  MaterialVersionStatus,
  OperationStatus,
} from '@prisma/client';
import { SyncnotesProcessingError } from '../infrastructure/import-worker.service.js';

/**
 * Injection token for a decoupled platform document binary reader.
 *
 * SyncNotes never fetches arbitrary URLs; callers either pass validated PDF
 * bytes directly or bind an authorized document reader for `documentId`.
 */
export const SYNCNOTES_PDF_DOCUMENT_READER = Symbol(
  'SYNCNOTES_PDF_DOCUMENT_READER',
);

export const DEFAULT_MIN_PDF_TEXT_CHARS = 10;

export type PdfBlockKind = 'heading' | 'paragraph';

export type PdfExtractionStatus =
  | 'extracted'
  | 'insufficient_content'
  | 'failed';

export type PdfExtractionErrorCode =
  | 'PDF_CORRUPT'
  | 'PDF_ENCRYPTED'
  | 'PDF_PAGE_LIMIT_EXCEEDED'
  | 'PDF_OCR_REQUIRED'
  | 'PDF_NO_TEXT_CONTENT'
  | 'PDF_INSUFFICIENT_CONTENT'
  | 'PDF_DOCUMENT_UNAVAILABLE'
  | 'PDF_EXTRACTION_FAILED';

export type PdfExtractionWarningCode =
  | 'PDF_PAGES_WITHOUT_TEXT'
  | 'PDF_PAGE_IMAGE_ONLY';

/**
 * Structured locator persisted in `ContentBlock.sourceLocator` (JsonB).
 * Preserves page number, canonical localizer, structural context, and
 * material/version provenance for downstream normalization and citations.
 */
export interface PdfSourceLocator {
  format: 'pdf';
  page: number;
  pageCount: number;
  blockIndexOnPage: number;
  localizer: string;
  locator: string;
  kind: PdfBlockKind;
  heading: string | null;
  documentId: string | null;
  materialId?: string;
  versionNumber?: number;
}

export interface ExtractedPdfBlock {
  ordinal: number;
  blockType: ContentBlockType;
  kind: PdfBlockKind;
  text: string;
  page: number;
  sourceLocator: PdfSourceLocator;
}

export interface ExtractedPdfPage {
  pageNumber: number;
  hasText: boolean;
  hasImageContent: boolean;
  text: string;
  blocks: ExtractedPdfBlock[];
  warning: 'PAGE_WITHOUT_TEXT' | 'PAGE_IMAGE_ONLY' | null;
}

export interface PdfExtractionWarning {
  code: PdfExtractionWarningCode;
  message: string;
  pages: number[];
}

export interface PdfExtractionErrorDetail {
  code: PdfExtractionErrorCode;
  message: string;
}

export interface PdfExtractionOptions {
  documentId?: string | null;
  fallbackTitle?: string | null;
  maxPages?: number;
  minExtractableChars?: number;
  declaredMetadata?: Record<string, unknown> | null;
  requiresOcr?: boolean;
}

export interface RawPdfExtractionResult {
  status: PdfExtractionStatus;
  title: string | null;
  pageCount: number;
  pages: ExtractedPdfPage[];
  blocks: ExtractedPdfBlock[];
  pagesWithoutText: number[];
  extractedCharCount: number;
  ocrMarked: boolean;
  ocrRequired: boolean;
  requiresReview: boolean;
  warnings: PdfExtractionWarning[];
  error: PdfExtractionErrorDetail | null;
}

export interface PdfDocumentReadRequest {
  documentId: string;
  ownerId: string;
  materialId: string;
}

export interface PdfDocumentPayload {
  content: Buffer | Uint8Array;
  requiresOcr?: boolean;
}

export interface PdfDocumentReader {
  readPdf(request: PdfDocumentReadRequest): Promise<PdfDocumentPayload>;
}

export interface ExtractMaterialPdfInput {
  materialId: string;
  ownerId?: string;
  content?: Buffer | Uint8Array;
  requiresOcr?: boolean;
  minExtractableChars?: number;
  maxPages?: number;
  correlationId?: string;
}

export interface PersistedPdfBlock {
  id: string;
  versionId: string;
  ordinal: number;
  blockType: ContentBlockType;
  text: string;
  sourceLocator: PdfSourceLocator;
}

/**
 * Internal contract returned by `PdfExtractionService.extractMaterialPdf`.
 * Always preserves material, version, operation, and source references even
 * when extraction reports insufficient content or fails.
 */
export interface PdfMaterialExtractionResult {
  status: PdfExtractionStatus;
  materialId: string;
  versionId: string;
  versionNumber: number;
  versionStatus: MaterialVersionStatus;
  operationId: string;
  operationStatus: OperationStatus;
  documentId: string;
  checksum: string | null;
  title: string | null;
  pageCount: number;
  pages: ExtractedPdfPage[];
  blocks: PersistedPdfBlock[];
  pagesWithoutText: number[];
  extractedCharCount: number;
  ocrMarked: boolean;
  ocrRequired: boolean;
  requiresReview: boolean;
  warnings: PdfExtractionWarning[];
  error: PdfExtractionErrorDetail | null;
}

export class PdfExtractionError extends SyncnotesProcessingError {
  readonly extractionCode: PdfExtractionErrorCode;

  constructor(code: PdfExtractionErrorCode, message: string) {
    super(code, message);
    this.name = 'PdfExtractionError';
    this.extractionCode = code;
  }
}
