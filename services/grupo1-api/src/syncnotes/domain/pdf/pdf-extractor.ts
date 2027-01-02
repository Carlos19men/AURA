import { DEFAULT_MAX_PDF_PAGES } from '../import-validation.js';
import {
  DEFAULT_MIN_PDF_TEXT_CHARS,
  type ExtractedPdfPage,
  type PdfExtractionOptions,
  type PdfExtractionWarning,
  type RawPdfExtractionResult,
} from '../pdf-extraction.types.js';
import { extractPageContent } from './pdf-content-stream.js';
import {
  buildExtractedPagesAndBlocks,
  detectBodyFontSize,
} from './pdf-layout.js';
import {
  PdfBlockKindValue,
  PdfOcrStatusValue,
  PdfPageWarning,
  PdfParserEnvVar,
  PdfParserErrorCode,
  PdfParserErrorMessage,
  PdfParserMessageBuilder,
  PdfParserWarningCode,
  PdfResultStatus,
} from './pdf-parser.constants.js';
import {
  InternalPdfParseError,
  type ParsedPageContent,
} from './pdf-parser.types.js';
import { parsePdfStructure } from './pdf-structure.js';
import { countMeaningfulChars, parsePositiveIntEnv } from './pdf-syntax.js';

/** Resolves the maximum allowed PDF page count from override or environment. */
export function getMaxPdfPages(override?: number): number {
  if (
    typeof override === 'number' &&
    Number.isInteger(override) &&
    override > 0
  ) {
    return override;
  }
  return parsePositiveIntEnv(
    PdfParserEnvVar.MAX_PDF_PAGES,
    DEFAULT_MAX_PDF_PAGES,
  );
}

/** Resolves the minimum extractable character count from override or environment. */
export function getMinPdfTextChars(override?: number): number {
  if (
    typeof override === 'number' &&
    Number.isInteger(override) &&
    override > 0
  ) {
    return override;
  }
  return parsePositiveIntEnv(
    PdfParserEnvVar.MIN_PDF_TEXT_CHARS,
    DEFAULT_MIN_PDF_TEXT_CHARS,
  );
}

/** Checks whether declared metadata or flags mark a PDF as requiring OCR. */
export function isDeclaredOcrMarked(
  metadata?: Record<string, unknown> | null,
  requiresOcrFlag?: boolean,
): boolean {
  if (requiresOcrFlag === true) {
    return true;
  }
  if (!metadata || typeof metadata !== 'object') {
    return false;
  }

  if (
    metadata.requiresOcr === true ||
    metadata.ocrRequired === true ||
    metadata.scanned === true ||
    metadata.isScanned === true
  ) {
    return true;
  }

  const ocrStatus =
    typeof metadata.ocrStatus === 'string'
      ? metadata.ocrStatus.trim().toLowerCase()
      : undefined;
  if (
    ocrStatus === PdfOcrStatusValue.REQUIRED ||
    ocrStatus === PdfOcrStatusValue.PENDING
  ) {
    return true;
  }

  const extractionMode =
    typeof metadata.extractionMode === 'string'
      ? metadata.extractionMode.trim().toLowerCase()
      : undefined;
  return extractionMode === PdfOcrStatusValue.EXTRACTION_MODE_OCR;
}

/** PostgreSQL rejects NUL in text columns and some real PDFs carry it in their strings. */
export function stripNulCharacters<T>(value: T): T {
  return JSON.parse(
    JSON.stringify(value, (_key, item: unknown) =>
      typeof item === 'string' ? item.replaceAll('\u0000', '') : item,
    ),
  ) as T;
}

/** Extracts structured pages, blocks, warnings, and metadata from raw PDF bytes. */
export function extractPdfContent(
  input: Buffer | Uint8Array,
  options: PdfExtractionOptions = {},
): RawPdfExtractionResult {
  return stripNulCharacters(readPdfContent(input, options));
}

function readPdfContent(
  input: Buffer | Uint8Array,
  options: PdfExtractionOptions,
): RawPdfExtractionResult {
  const buffer = Buffer.isBuffer(input) ? input : Buffer.from(input);
  const documentId = options.documentId ?? null;
  const fallbackTitle = options.fallbackTitle?.trim() || null;
  const maxPages = getMaxPdfPages(options.maxPages);
  const minExtractableChars = getMinPdfTextChars(options.minExtractableChars);
  const declaredOcrMarked = isDeclaredOcrMarked(
    options.declaredMetadata,
    options.requiresOcr,
  );

  try {
    const parsed = parsePdfStructure(buffer, maxPages);
    const title = parsed.infoTitle ?? fallbackTitle;

    if (declaredOcrMarked) {
      return buildDeclaredOcrResult(parsed.pageNodes.length, title);
    }

    const parsedPages: ParsedPageContent[] = parsed.pageNodes.map(
      (pageNode, index) =>
        extractPageContent(
          pageNode.obj,
          pageNode.inheritedResources,
          parsed.objects,
          index + 1,
        ),
    );

    const bodyFontSize = detectBodyFontSize(parsedPages);
    const pageCount = parsedPages.length;
    const { allBlocks, pages, pagesWithoutText, imageOnlyPages } =
      buildExtractedPagesAndBlocks(parsedPages, bodyFontSize, documentId);

    const firstHeading =
      allBlocks.find((b) => b.kind === PdfBlockKindValue.HEADING)?.text ?? null;
    const resolvedTitle = parsed.infoTitle ?? firstHeading ?? fallbackTitle;
    const extractedCharCount = countMeaningfulChars(
      allBlocks.map((b) => b.text).join(' '),
    );
    const hasAnyImageContent = parsedPages.some((p) => p.hasImageContent);

    if (allBlocks.length === 0) {
      return buildEmptyBlocksResult({
        title: resolvedTitle,
        pageCount,
        pages,
        pagesWithoutText,
        hasAnyImageContent,
      });
    }

    if (extractedCharCount < minExtractableChars) {
      return buildInsufficientCharsResult({
        title: resolvedTitle,
        pageCount,
        pages,
        pagesWithoutText,
        extractedCharCount,
        minExtractableChars,
        hasAnyImageContent,
      });
    }

    const warnings = buildWarnings(pagesWithoutText, imageOnlyPages);
    return {
      status: PdfResultStatus.EXTRACTED,
      title: resolvedTitle,
      pageCount,
      pages,
      blocks: allBlocks,
      pagesWithoutText,
      extractedCharCount,
      ocrMarked: false,
      ocrRequired: false,
      requiresReview: warnings.length > 0,
      warnings,
      error: null,
    };
  } catch (error) {
    return buildFailedResult(error, fallbackTitle, declaredOcrMarked);
  }
}

function buildDeclaredOcrResult(
  pageCount: number,
  title: string | null,
): RawPdfExtractionResult {
  const ocrPages: ExtractedPdfPage[] = Array.from(
    { length: pageCount },
    (_, index) => ({
      pageNumber: index + 1,
      hasText: false,
      hasImageContent: true,
      text: '',
      blocks: [],
      warning: PdfPageWarning.PAGE_IMAGE_ONLY,
    }),
  );

  return {
    status: PdfResultStatus.INSUFFICIENT_CONTENT,
    title,
    pageCount,
    pages: ocrPages,
    blocks: [],
    pagesWithoutText: ocrPages.map((p) => p.pageNumber),
    extractedCharCount: 0,
    ocrMarked: true,
    ocrRequired: true,
    requiresReview: true,
    warnings: [],
    error: {
      code: PdfParserErrorCode.PDF_OCR_REQUIRED,
      message: PdfParserErrorMessage.OCR_DECLARED,
    },
  };
}

function buildEmptyBlocksResult(params: {
  title: string | null;
  pageCount: number;
  pages: ExtractedPdfPage[];
  pagesWithoutText: number[];
  hasAnyImageContent: boolean;
}): RawPdfExtractionResult {
  if (params.hasAnyImageContent) {
    return {
      status: PdfResultStatus.INSUFFICIENT_CONTENT,
      title: params.title,
      pageCount: params.pageCount,
      pages: params.pages,
      blocks: [],
      pagesWithoutText: params.pagesWithoutText,
      extractedCharCount: 0,
      ocrMarked: true,
      ocrRequired: true,
      requiresReview: true,
      warnings: [],
      error: {
        code: PdfParserErrorCode.PDF_OCR_REQUIRED,
        message: PdfParserErrorMessage.OCR_IMAGE_ONLY,
      },
    };
  }

  return {
    status: PdfResultStatus.INSUFFICIENT_CONTENT,
    title: params.title,
    pageCount: params.pageCount,
    pages: params.pages,
    blocks: [],
    pagesWithoutText: params.pagesWithoutText,
    extractedCharCount: 0,
    ocrMarked: false,
    ocrRequired: false,
    requiresReview: true,
    warnings: [],
    error: {
      code: PdfParserErrorCode.PDF_NO_TEXT_CONTENT,
      message: PdfParserErrorMessage.NO_TEXT_CONTENT,
    },
  };
}

function buildInsufficientCharsResult(params: {
  title: string | null;
  pageCount: number;
  pages: ExtractedPdfPage[];
  pagesWithoutText: number[];
  extractedCharCount: number;
  minExtractableChars: number;
  hasAnyImageContent: boolean;
}): RawPdfExtractionResult {
  const ocrRequired = params.hasAnyImageContent;
  return {
    status: PdfResultStatus.INSUFFICIENT_CONTENT,
    title: params.title,
    pageCount: params.pageCount,
    pages: params.pages.map((p) => ({ ...p, blocks: [] })),
    blocks: [],
    pagesWithoutText: params.pagesWithoutText,
    extractedCharCount: params.extractedCharCount,
    ocrMarked: ocrRequired,
    ocrRequired,
    requiresReview: true,
    warnings: [],
    error: ocrRequired
      ? {
          code: PdfParserErrorCode.PDF_OCR_REQUIRED,
          message: PdfParserErrorMessage.OCR_INSUFFICIENT_WITH_IMAGES,
        }
      : {
          code: PdfParserErrorCode.PDF_INSUFFICIENT_CONTENT,
          message: PdfParserMessageBuilder.insufficientChars(
            params.extractedCharCount,
            params.minExtractableChars,
          ),
        },
  };
}

function buildWarnings(
  pagesWithoutText: number[],
  imageOnlyPages: number[],
): PdfExtractionWarning[] {
  const warnings: PdfExtractionWarning[] = [];
  if (pagesWithoutText.length > 0) {
    warnings.push({
      code: PdfParserWarningCode.PDF_PAGES_WITHOUT_TEXT,
      message: PdfParserMessageBuilder.pagesWithoutText(pagesWithoutText),
      pages: pagesWithoutText,
    });
  }
  if (imageOnlyPages.length > 0) {
    warnings.push({
      code: PdfParserWarningCode.PDF_PAGE_IMAGE_ONLY,
      message: PdfParserMessageBuilder.imageOnlyPages(imageOnlyPages),
      pages: imageOnlyPages,
    });
  }
  return warnings;
}

function buildFailedResult(
  error: unknown,
  fallbackTitle: string | null,
  declaredOcrMarked: boolean,
): RawPdfExtractionResult {
  if (error instanceof InternalPdfParseError) {
    return {
      status: PdfResultStatus.FAILED,
      title: fallbackTitle,
      pageCount: 0,
      pages: [],
      blocks: [],
      pagesWithoutText: [],
      extractedCharCount: 0,
      ocrMarked: declaredOcrMarked,
      ocrRequired: false,
      requiresReview: false,
      warnings: [],
      error: {
        code: error.code,
        message: error.message,
      },
    };
  }

  const message =
    error instanceof Error && error.message.trim().length > 0
      ? error.message.trim()
      : PdfParserErrorMessage.UNEXPECTED_ERROR;
  return {
    status: PdfResultStatus.FAILED,
    title: fallbackTitle,
    pageCount: 0,
    pages: [],
    blocks: [],
    pagesWithoutText: [],
    extractedCharCount: 0,
    ocrMarked: declaredOcrMarked,
    ocrRequired: false,
    requiresReview: false,
    warnings: [],
    error: {
      code: PdfParserErrorCode.PDF_EXTRACTION_FAILED,
      message,
    },
  };
}
