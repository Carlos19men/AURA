import type {
  ExtractedPdfBlock,
  ExtractedPdfPage,
  PdfBlockKind,
} from '../pdf-extraction.types.js';
import {
  PdfBlockKindValue,
  PdfBlockMeta,
  PdfPageWarning,
  PdfParserLimits,
} from './pdf-parser.constants.js';
import type { ParsedPageContent, RawTextLine } from './pdf-parser.types.js';
import { normalizeInlineWhitespace } from './pdf-syntax.js';

/** Detects the dominant body font size across all parsed pages. */
export function detectBodyFontSize(pages: ParsedPageContent[]): number {
  const histogram = new Map<number, number>();
  for (const page of pages) {
    for (const line of page.lines) {
      const rounded =
        Math.round(line.fontSize * PdfParserLimits.BODY_FONT_ROUND_FACTOR) /
        PdfParserLimits.BODY_FONT_ROUND_FACTOR;
      histogram.set(rounded, (histogram.get(rounded) ?? 0) + line.text.length);
    }
  }

  let bestSize: number = PdfParserLimits.DEFAULT_FONT_SIZE;
  let bestWeight = -1;
  for (const [size, weight] of histogram.entries()) {
    if (weight > bestWeight) {
      bestWeight = weight;
      bestSize = size;
    }
  }
  return bestSize;
}

/** Groups raw text lines into ordered heading and paragraph blocks. */
export function groupLinesIntoBlocks(
  lines: RawTextLine[],
  bodyFontSize: number,
): Array<{ kind: PdfBlockKind; text: string }> {
  const blocks: Array<{ kind: PdfBlockKind; text: string }> = [];
  let currentParagraphLines: string[] = [];

  const flushParagraph = () => {
    if (currentParagraphLines.length > 0) {
      const joined = normalizeInlineWhitespace(currentParagraphLines.join(' '));
      if (joined.length > 0) {
        blocks.push({ kind: PdfBlockKindValue.PARAGRAPH, text: joined });
      }
      currentParagraphLines = [];
    }
  };

  for (const line of lines) {
    const text = normalizeInlineWhitespace(line.text);
    if (text.length === 0) {
      continue;
    }

    const isHeading = isHeadingLine(line, text, bodyFontSize);
    if (isHeading) {
      flushParagraph();
      blocks.push({ kind: PdfBlockKindValue.HEADING, text });
      continue;
    }

    if (
      currentParagraphLines.length > 0 &&
      (line.newParagraphBefore ||
        line.gapBefore > bodyFontSize * PdfParserLimits.PARAGRAPH_GAP_RATIO)
    ) {
      flushParagraph();
    }

    currentParagraphLines.push(text);
  }

  flushParagraph();
  return blocks;
}

function isHeadingLine(
  line: RawTextLine,
  text: string,
  bodyFontSize: number,
): boolean {
  if (text.length > PdfParserLimits.MAX_HEADING_LENGTH) {
    return false;
  }
  if (line.fontSize >= bodyFontSize * PdfParserLimits.HEADING_FONT_RATIO) {
    return true;
  }
  if (
    line.isBold &&
    text.length <= PdfParserLimits.MAX_BOLD_HEADING_LENGTH &&
    !/[.;:]$/.test(text)
  ) {
    return true;
  }
  return false;
}

/** Builds structured extracted pages, blocks, and page-level warnings. */
export function buildExtractedPagesAndBlocks(
  parsedPages: ParsedPageContent[],
  bodyFontSize: number,
  documentId: string | null,
): {
  allBlocks: ExtractedPdfBlock[];
  pages: ExtractedPdfPage[];
  pagesWithoutText: number[];
  imageOnlyPages: number[];
} {
  const pageCount = parsedPages.length;
  const allBlocks: ExtractedPdfBlock[] = [];
  const pages: ExtractedPdfPage[] = [];
  const pagesWithoutText: number[] = [];
  const imageOnlyPages: number[] = [];

  let currentHeading: string | null = null;
  let ordinal = 0;

  for (let i = 0; i < parsedPages.length; i += 1) {
    const pageNumber = i + 1;
    const parsedPage = parsedPages[i]!;
    const grouped = groupLinesIntoBlocks(parsedPage.lines, bodyFontSize);

    if (grouped.length === 0) {
      pagesWithoutText.push(pageNumber);
      if (parsedPage.hasImageContent) {
        imageOnlyPages.push(pageNumber);
      }
      pages.push({
        pageNumber,
        hasText: false,
        hasImageContent: parsedPage.hasImageContent,
        text: '',
        blocks: [],
        warning: parsedPage.hasImageContent
          ? PdfPageWarning.PAGE_IMAGE_ONLY
          : PdfPageWarning.PAGE_WITHOUT_TEXT,
      });
      continue;
    }

    const pageBlocks: ExtractedPdfBlock[] = [];
    for (let blockIdx = 0; blockIdx < grouped.length; blockIdx += 1) {
      const entry = grouped[blockIdx]!;
      if (entry.kind === PdfBlockKindValue.HEADING) {
        currentHeading = entry.text;
      }
      const blockIndexOnPage = blockIdx + 1;
      const block: ExtractedPdfBlock = {
        ordinal,
        blockType: PdfBlockMeta.BLOCK_TYPE_TEXT,
        kind: entry.kind,
        text: entry.text,
        page: pageNumber,
        sourceLocator: {
          format: PdfBlockMeta.FORMAT_PDF,
          page: pageNumber,
          pageCount,
          blockIndexOnPage,
          localizer: `page:${pageNumber}#block:${blockIndexOnPage}`,
          locator: `page ${pageNumber}, block ${blockIndexOnPage}`,
          kind: entry.kind,
          heading: currentHeading,
          documentId,
        },
      };
      ordinal += 1;
      pageBlocks.push(block);
      allBlocks.push(block);
    }

    pages.push({
      pageNumber,
      hasText: true,
      hasImageContent: parsedPage.hasImageContent,
      text: pageBlocks.map((b) => b.text).join('\n\n'),
      blocks: pageBlocks,
      warning: null,
    });
  }

  return { allBlocks, pages, pagesWithoutText, imageOnlyPages };
}
