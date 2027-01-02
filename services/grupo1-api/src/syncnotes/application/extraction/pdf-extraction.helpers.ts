import { UnprocessableEntityException } from '@nestjs/common';
import { MaterialVersionStatus, OperationStatus } from '@prisma/client';
import { PDF_MEDIA_TYPE } from '../../domain/import-validation.js';
import type {
  ExtractedPdfBlock,
  ExtractedPdfPage,
  PdfExtractionErrorCode,
  PdfMaterialExtractionResult,
  PdfSourceLocator,
  PersistedPdfBlock,
  RawPdfExtractionResult,
} from '../../domain/pdf-extraction.types.js';
import {
  SyncnotesErrorCode,
  SyncnotesErrorMessage,
  SyncnotesExtension,
  SyncnotesFormat,
  SyncnotesPipelineStatus,
} from '../../syncnotes.constants.js';
import {
  assertNotCorruptedOrProtected,
  extractBaseSourceFields,
  isPlainObject,
  type PersistedMaterialSourceRecord,
} from './extraction-common.helpers.js';

/** Validated persisted PDF source metadata. */
export interface ValidatedPersistedPdfSource {
  documentId: string;
  declaredMetadata: Record<string, unknown> | null;
}

/** Prepared PDF block ready to be persisted with an enriched sourceLocator. */
export interface PreparedPdfBlock {
  ordinal: number;
  blockType: ExtractedPdfBlock['blockType'];
  text: string;
  sourceLocator: PdfSourceLocator;
}

/** Context required to build a failed PDF extraction response. */
export interface PdfFailureResultInput {
  status: PdfMaterialExtractionResult['status'];
  materialId: string;
  versionId: string;
  versionNumber: number;
  operationId: string;
  documentId: string;
  checksum: string | null;
  title: string | null;
  errorCode: PdfExtractionErrorCode;
  errorMessage: string;
  raw?: RawPdfExtractionResult;
}

/** Context required to build a succeeded PDF extraction response. */
export interface PdfSuccessResultInput {
  materialId: string;
  versionId: string;
  versionNumber: number;
  operationId: string;
  documentId: string;
  checksum: string | null;
  rawResult: RawPdfExtractionResult;
  pages: ExtractedPdfPage[];
  blocks: PersistedPdfBlock[];
}

/**
 * Validates that a persisted study material source represents an extractable PDF.
 */
export function validatePersistedPdfSource(
  source: PersistedMaterialSourceRecord | undefined,
): ValidatedPersistedPdfSource {
  const { documentId, metadata } = extractBaseSourceFields(source);
  const { format, mediaType, extension, declaredMetadata } = metadata;
  const labelIsPdf =
    typeof source?.label === 'string' &&
    source.label.trim().toLowerCase() === SyncnotesFormat.PDF;
  const formatIsPdf = format === SyncnotesFormat.PDF;
  const mediaTypeMatches =
    mediaType === undefined || mediaType === PDF_MEDIA_TYPE;
  const extensionMatches =
    extension === undefined || extension === SyncnotesExtension.PDF;

  if (
    !formatIsPdf ||
    !mediaTypeMatches ||
    !extensionMatches ||
    (source?.label !== null && !labelIsPdf)
  ) {
    throw new UnprocessableEntityException({
      code: SyncnotesErrorCode.MATERIAL_NOT_PDF,
      message: SyncnotesErrorMessage.MATERIAL_NOT_PDF,
    });
  }

  const normalizedDeclared = isPlainObject(declaredMetadata)
    ? declaredMetadata
    : null;
  assertNotCorruptedOrProtected(normalizedDeclared);

  return {
    documentId,
    declaredMetadata: normalizedDeclared,
  };
}

/**
 * Attaches materialId and versionNumber to every block sourceLocator in extracted pages.
 */
export function enrichPdfPages(
  pages: ExtractedPdfPage[],
  materialId: string,
  versionNumber: number,
): ExtractedPdfPage[] {
  return pages.map((page) => ({
    ...page,
    blocks: page.blocks.map((block) => ({
      ...block,
      sourceLocator: {
        ...block.sourceLocator,
        materialId,
        versionNumber,
      },
    })),
  }));
}

/**
 * Prepares extracted PDF blocks for persistence with ordinal and enriched sourceLocator.
 */
export function buildPdfBlocksToPersist(
  blocks: ExtractedPdfBlock[],
  materialId: string,
  versionNumber: number,
): PreparedPdfBlock[] {
  return blocks.map((block, ordinal) => ({
    ordinal,
    blockType: block.blockType,
    text: block.text,
    sourceLocator: {
      ...block.sourceLocator,
      materialId,
      versionNumber,
    },
  }));
}

/**
 * Maps persisted database block rows back to PersistedPdfBlock objects using prepared locators.
 */
export function mapPersistedPdfBlocks(
  persistedBlocks: Array<{
    id: string;
    versionId: string;
    ordinal: number;
    blockType: PersistedPdfBlock['blockType'];
    text: string;
  }>,
  blocksToPersist: PreparedPdfBlock[],
): PersistedPdfBlock[] {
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
 * Builds the standardized result payload for a failed PDF extraction.
 */
export function buildPdfFailureResult(
  input: PdfFailureResultInput,
): PdfMaterialExtractionResult {
  const { raw } = input;
  return {
    status: input.status,
    materialId: input.materialId,
    versionId: input.versionId,
    versionNumber: input.versionNumber,
    versionStatus: MaterialVersionStatus.FAILED,
    operationId: input.operationId,
    operationStatus: OperationStatus.FAILED,
    documentId: input.documentId,
    checksum: input.checksum,
    title: raw?.title ?? input.title,
    pageCount: raw?.pageCount ?? 0,
    pages: raw?.pages ?? [],
    blocks: [],
    pagesWithoutText: raw?.pagesWithoutText ?? [],
    extractedCharCount: raw?.extractedCharCount ?? 0,
    ocrMarked: raw?.ocrMarked ?? false,
    ocrRequired: raw?.ocrRequired ?? false,
    requiresReview: raw?.requiresReview ?? false,
    warnings: raw?.warnings ?? [],
    error: {
      code: input.errorCode,
      message: input.errorMessage,
    },
  };
}

/**
 * Builds the standardized result payload for a succeeded PDF extraction.
 */
export function buildPdfSuccessResult(
  input: PdfSuccessResultInput,
): PdfMaterialExtractionResult {
  const { rawResult } = input;
  return {
    status: SyncnotesPipelineStatus.EXTRACTED,
    materialId: input.materialId,
    versionId: input.versionId,
    versionNumber: input.versionNumber,
    versionStatus: MaterialVersionStatus.READY,
    operationId: input.operationId,
    operationStatus: OperationStatus.SUCCEEDED,
    documentId: input.documentId,
    checksum: input.checksum,
    title: rawResult.title,
    pageCount: rawResult.pageCount,
    pages: input.pages,
    blocks: input.blocks,
    pagesWithoutText: rawResult.pagesWithoutText,
    extractedCharCount: rawResult.extractedCharCount,
    ocrMarked: rawResult.ocrMarked,
    ocrRequired: rawResult.ocrRequired,
    requiresReview: rawResult.requiresReview,
    warnings: rawResult.warnings,
    error: null,
  };
}
