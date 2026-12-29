import {
  DigitalPdfPattern,
  ILLEGIBLE_NON_PRINTABLE_RATIO,
  PDF_BUFFER_ENCODING,
} from '../syncacademia.constants.js';
import type { DigitalPdfTextLine } from './digital-pdf-extraction.types.js';

const CHAR_CODE_TAB = 9;
const CHAR_CODE_LF = 10;
const CHAR_CODE_CR = 13;
const CHAR_CODE_SPACE = 32;
const CHAR_CODE_DEL = 127;
const CHAR_CODE_REPLACEMENT = 0xfffd;

const PAGE_CONTENTS_ARRAY_PATTERN = /\/Contents\s*\[([^\]]+)\]/;
const PAGE_CONTENTS_REF_PATTERN = /\/Contents\s+(\d+)\s+\d+\s+R/;
const OBJECT_REF_PATTERN = /(\d+)\s+\d+\s+R/g;
const COMBINED_TEXT_OPERATOR_PATTERN =
  /\(((?:\\.|[^\\()])*)\)\s*Tj\b|\[((?:\\.|[^[\]])*)\]\s*TJ\b/g;

interface PdfObjectEntry {
  id: number;
  body: string;
  offset: number;
}

function unescapePdfString(raw: string): string {
  return raw
    .replace(/\\n/g, '\n')
    .replace(/\\r/g, '\r')
    .replace(/\\t/g, '\t')
    .replace(/\\\(/g, '(')
    .replace(/\\\)/g, ')')
    .replace(/\\\\/g, '\\');
}

function isNonPrintableCode(code: number): boolean {
  if (
    code === CHAR_CODE_TAB ||
    code === CHAR_CODE_LF ||
    code === CHAR_CODE_CR
  ) {
    return false;
  }
  return (
    code < CHAR_CODE_SPACE ||
    code === CHAR_CODE_DEL ||
    code === CHAR_CODE_REPLACEMENT
  );
}

/** Detects lines whose ratio of non-printable/replacement characters is high. */
export function isIllegibleTextLine(text: string): boolean {
  const trimmed = text.trim();
  if (trimmed.length === 0) {
    return false;
  }

  let nonPrintableCount = 0;
  for (let i = 0; i < trimmed.length; i += 1) {
    if (isNonPrintableCode(trimmed.charCodeAt(i))) {
      nonPrintableCount += 1;
    }
  }

  return nonPrintableCount / trimmed.length >= ILLEGIBLE_NON_PRINTABLE_RATIO;
}

function parsePdfObjects(content: string): Map<number, PdfObjectEntry> {
  const objects = new Map<number, PdfObjectEntry>();
  const pattern = new RegExp(DigitalPdfPattern.OBJECT_BLOCK.source, 'g');
  let match: RegExpExecArray | null = pattern.exec(content);

  while (match !== null) {
    const id = Number.parseInt(match[1] ?? '', 10);
    const body = match[2] ?? '';
    if (Number.isSafeInteger(id)) {
      objects.set(id, { id, body, offset: match.index });
    }
    match = pattern.exec(content);
  }

  return objects;
}

function extractTextFromTextBlock(block: string): string[] {
  const lines: string[] = [];
  const pattern = new RegExp(COMBINED_TEXT_OPERATOR_PATTERN.source, 'g');
  let match: RegExpExecArray | null = pattern.exec(block);

  while (match !== null) {
    if (match[1] !== undefined) {
      lines.push(unescapePdfString(match[1]));
    } else if (match[2] !== undefined) {
      const partPattern = new RegExp(DigitalPdfPattern.PAREN_STRING.source, 'g');
      const parts: string[] = [];
      let partMatch: RegExpExecArray | null = partPattern.exec(match[2]);

      while (partMatch !== null) {
        parts.push(unescapePdfString(partMatch[1] ?? ''));
        partMatch = partPattern.exec(match[2]);
      }

      if (parts.length > 0) {
        lines.push(parts.join(''));
      }
    }
    match = pattern.exec(block);
  }

  return lines;
}

function extractLinesFromStreamBody(
  body: string,
  page: number,
  baseOffset: number,
): DigitalPdfTextLine[] {
  const result: DigitalPdfTextLine[] = [];
  const textBlockPattern = new RegExp(DigitalPdfPattern.TEXT_BLOCK.source, 'g');
  let blockMatch: RegExpExecArray | null = textBlockPattern.exec(body);
  let lineNumber = 1;

  while (blockMatch !== null) {
    const blockText = blockMatch[1] ?? '';
    const blockOffset = baseOffset + blockMatch.index;
    const rawLines = extractTextFromTextBlock(blockText);

    for (const rawLine of rawLines) {
      for (const segment of rawLine.split(/\r?\n/)) {
        const cleaned = segment.trim();
        if (!cleaned) {
          continue;
        }
        result.push({
          page,
          line: lineNumber,
          offset: blockOffset,
          length: cleaned.length,
          text: cleaned,
          isIllegible: isIllegibleTextLine(cleaned),
        });
        lineNumber += 1;
      }
    }

    blockMatch = textBlockPattern.exec(body);
  }

  return result;
}

function resolvePageContentObjectIds(pageBody: string): number[] {
  const arrayMatch = PAGE_CONTENTS_ARRAY_PATTERN.exec(pageBody);
  if (arrayMatch) {
    const refIds: number[] = [];
    const refPattern = new RegExp(OBJECT_REF_PATTERN.source, 'g');
    let refMatch: RegExpExecArray | null = refPattern.exec(arrayMatch[1] ?? '');

    while (refMatch !== null) {
      const id = Number.parseInt(refMatch[1] ?? '', 10);
      if (Number.isSafeInteger(id)) {
        refIds.push(id);
      }
      refMatch = refPattern.exec(arrayMatch[1] ?? '');
    }
    return refIds;
  }

  const singleMatch = PAGE_CONTENTS_REF_PATTERN.exec(pageBody);
  if (!singleMatch) {
    return [];
  }
  const singleId = Number.parseInt(singleMatch[1] ?? '', 10);
  return Number.isSafeInteger(singleId) ? [singleId] : [];
}

/**
 * Extracts uncompressed text lines from a digital PDF buffer while preserving
 * page, line number, byte offset, and length locators for every line.
 */
export function extractDigitalPdfLines(buffer: Buffer): DigitalPdfTextLine[] {
  if (buffer.length === 0) {
    return [];
  }

  const content = buffer.toString(PDF_BUFFER_ENCODING);
  const objects = parsePdfObjects(content);
  const pageObjects = [...objects.values()].filter((entry) =>
    DigitalPdfPattern.PAGE_OBJECT.test(entry.body),
  );

  const lines: DigitalPdfTextLine[] = [];
  let pageIndex = 1;

  for (const pageEntry of pageObjects) {
    const contentIds = resolvePageContentObjectIds(pageEntry.body);
    let hasPageContent = false;

    for (const contentObjId of contentIds) {
      const contentEntry = objects.get(contentObjId);
      if (!contentEntry) {
        continue;
      }
      hasPageContent = true;
      lines.push(
        ...extractLinesFromStreamBody(
          contentEntry.body,
          pageIndex,
          contentEntry.offset,
        ),
      );
    }

    if (hasPageContent) {
      pageIndex += 1;
    }
  }

  if (lines.length > 0) {
    return lines;
  }

  return extractLinesFromStreamBody(content, 1, 0);
}
