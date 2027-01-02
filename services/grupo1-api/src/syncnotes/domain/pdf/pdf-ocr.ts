import type { RawPdfExtractionResult } from '../pdf-extraction.types.js';
import { stripNulCharacters } from './pdf-extractor.js';
import { buildExtractedPagesAndBlocks } from './pdf-layout.js';
import { PdfResultStatus } from './pdf-parser.constants.js';
import { countMeaningfulChars } from './pdf-syntax.js';

/** Any size works: read text has no font, so no line stands out as a heading. */
const OCR_FONT_SIZE = 12;

/**
 * Turns the text read from a scanned PDF into pages and blocks, so that its
 * citations keep the page. Returns the original result when nothing was read.
 */
export function applyOcrPages(
  scanned: RawPdfExtractionResult,
  ocrPages: ReadonlyArray<{ page: number; text: string }>,
  documentId: string | null,
): RawPdfExtractionResult {
  const textByPage = new Map(ocrPages.map(({ page, text }) => [page, text]));
  const parsedPages = scanned.pages.map(({ pageNumber }) => ({
    hasImageContent: true,
    lines: toLines(textByPage.get(pageNumber) ?? ''),
  }));
  const { allBlocks, pages, pagesWithoutText } = buildExtractedPagesAndBlocks(
    parsedPages,
    OCR_FONT_SIZE,
    documentId,
  );
  if (allBlocks.length === 0) {
    return scanned;
  }

  return stripNulCharacters({
    ...scanned,
    status: PdfResultStatus.EXTRACTED,
    pages,
    blocks: allBlocks,
    pagesWithoutText,
    extractedCharCount: countMeaningfulChars(
      allBlocks.map((block) => block.text).join(' '),
    ),
    ocrRequired: false,
    requiresReview: true,
    error: null,
  });
}

function toLines(text: string) {
  return text.split(/\n\s*\n/).flatMap((paragraph) =>
    paragraph
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => line.length > 0)
      .map((line, index) => ({
        text: line,
        fontSize: OCR_FONT_SIZE,
        isBold: false,
        gapBefore: 0,
        newParagraphBefore: index === 0,
      })),
  );
}
