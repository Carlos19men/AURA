import {
  PDF_DOC_ENCODING_HIGH,
  PdfKeyword,
  PdfParserLimits,
} from './pdf-parser.constants.js';
import type { PdfObjectRef } from './pdf-parser.types.js';

/** Formats an indirect object reference as its map lookup key. */
export function refKey(ref: PdfObjectRef): string {
  return `${ref.objNum} ${ref.genNum}`;
}

/** Parses a positive integer environment variable, falling back when invalid. */
export function parsePositiveIntEnv(name: string, fallback: number): number {
  const raw = process.env[name];
  if (raw === undefined || raw.trim() === '') {
    return fallback;
  }
  const trimmed = raw.trim();
  if (!/^\d+$/.test(trimmed)) {
    return fallback;
  }
  const parsed = Number(trimmed);
  if (!Number.isSafeInteger(parsed) || parsed <= 0) {
    return fallback;
  }
  return parsed;
}

/** Normalizes inline whitespace by collapsing newlines, tabs, and runs of spaces. */
export function normalizeInlineWhitespace(value: string): string {
  return value.replace(/[\r\n\t]+/g, ' ').replace(/\s{2,}/g, ' ').trim();
}

/** Counts Unicode letter and digit characters in extracted text. */
export function countMeaningfulChars(value: string): number {
  const matches = value.match(/[\p{L}\p{N}]/gu);
  return matches ? matches.length : 0;
}

/** Returns true when `ch` is a PDF whitespace character. */
export function isWhitespace(ch: string): boolean {
  return (
    ch === ' ' ||
    ch === '\t' ||
    ch === '\n' ||
    ch === '\r' ||
    ch === '\f' ||
    ch === '\0'
  );
}

/** Returns true when `ch` is a PDF delimiter or whitespace character. */
export function isDelimiterOrWhitespace(ch: string): boolean {
  return (
    isWhitespace(ch) ||
    ch === '(' ||
    ch === ')' ||
    ch === '<' ||
    ch === '>' ||
    ch === '[' ||
    ch === ']' ||
    ch === '{' ||
    ch === '}' ||
    ch === '/' ||
    ch === '%'
  );
}

/** Advances past a `%` PDF comment to the next line break. */
export function skipComment(raw: string, startIndex: number): number {
  let i = startIndex + 1;
  while (i < raw.length && raw[i] !== '\n' && raw[i] !== '\r') {
    i += 1;
  }
  return i;
}

/** Advances past a parenthesized PDF literal string, honoring escapes and nesting. */
export function skipLiteralString(raw: string, startIndex: number): number {
  let i = startIndex + 1;
  let depth = 1;
  while (i < raw.length && depth > 0) {
    if (raw[i] === '\\') {
      i += 2;
      continue;
    }
    if (raw[i] === '(') {
      depth += 1;
    } else if (raw[i] === ')') {
      depth -= 1;
    }
    i += 1;
  }
  return i;
}

/** Advances past an angle-bracket PDF hex string. */
export function skipHexString(raw: string, startIndex: number): number {
  const end = raw.indexOf('>', startIndex + 1);
  return end === -1 ? raw.length : end + 1;
}

/** Finds the index immediately after the `>>` matching the `<<` at `startIndex`. */
export function findMatchingDictEnd(raw: string, startIndex: number): number {
  let i = startIndex;
  let depth = 0;
  while (i < raw.length) {
    if (raw[i] === '(') {
      i = skipLiteralString(raw, i);
      continue;
    }
    if (raw[i] === '<' && raw[i + 1] === '<') {
      depth += 1;
      i += 2;
      continue;
    }
    if (raw[i] === '>' && raw[i + 1] === '>') {
      depth -= 1;
      i += 2;
      if (depth === 0) {
        return i;
      }
      continue;
    }
    i += 1;
  }
  return -1;
}

/** Returns true when `keyword` occurs at `index` bounded by PDF delimiters. */
export function isKeywordAt(
  raw: string,
  index: number,
  keyword: string,
): boolean {
  if (!raw.startsWith(keyword, index)) {
    return false;
  }
  const prev = index > 0 ? raw[index - 1]! : ' ';
  const next =
    index + keyword.length < raw.length ? raw[index + keyword.length]! : ' ';
  return isDelimiterOrWhitespace(prev) && isDelimiterOrWhitespace(next);
}

/** Finds the next delimiter-bounded occurrence of `keyword` from `fromIndex`. */
export function findNextKeyword(
  raw: string,
  fromIndex: number,
  keyword: string,
): number {
  let idx = raw.indexOf(keyword, fromIndex);
  while (idx !== -1) {
    if (isKeywordAt(raw, idx, keyword)) {
      return idx;
    }
    idx = raw.indexOf(keyword, idx + keyword.length);
  }
  return -1;
}

/** Finds the index immediately after the `EI` marker ending an inline image. */
export function findInlineImageEnd(stream: string, fromIndex: number): number {
  let idx = stream.indexOf(PdfKeyword.EI, fromIndex);
  while (idx !== -1) {
    if (isKeywordAt(stream, idx, PdfKeyword.EI)) {
      return idx + 2;
    }
    idx = stream.indexOf(PdfKeyword.EI, idx + 2);
  }
  return -1;
}

/** Decodes raw PDF string bytes from UTF-16BE (with BOM) or PDFDocEncoding. */
export function decodePdfBytesToString(bytes: Buffer): string {
  if (
    bytes.length >= 2 &&
    bytes[0] === PdfParserLimits.UTF16_BOM_FIRST &&
    bytes[1] === PdfParserLimits.UTF16_BOM_SECOND
  ) {
    const codeUnits: number[] = [];
    for (let i = 2; i + 1 < bytes.length; i += 2) {
      codeUnits.push((bytes[i]! << 8) | bytes[i + 1]!);
    }
    return String.fromCharCode(...codeUnits);
  }

  let result = '';
  for (let i = 0; i < bytes.length; i += 1) {
    const byte = bytes[i]!;
    result += PDF_DOC_ENCODING_HIGH[byte] ?? String.fromCharCode(byte);
  }
  return result;
}

function readEscapedLiteralByte(
  raw: string,
  index: number,
): { byte: number | null; advance: number } {
  const next = raw[index + 1];
  if (next === undefined) {
    return { byte: null, advance: 1 };
  }
  if (next === 'n') {
    return { byte: PdfParserLimits.ESC_LF_BYTE, advance: 2 };
  }
  if (next === 'r') {
    return { byte: PdfParserLimits.ESC_CR_BYTE, advance: 2 };
  }
  if (next === 't') {
    return { byte: PdfParserLimits.ESC_TAB_BYTE, advance: 2 };
  }
  if (next === 'b') {
    return { byte: PdfParserLimits.ESC_BS_BYTE, advance: 2 };
  }
  if (next === 'f') {
    return { byte: PdfParserLimits.ESC_FF_BYTE, advance: 2 };
  }
  if (next === '(' || next === ')' || next === '\\') {
    return { byte: next.charCodeAt(0), advance: 2 };
  }
  if (next === '\r') {
    return { byte: null, advance: raw[index + 2] === '\n' ? 3 : 2 };
  }
  if (next === '\n') {
    return { byte: null, advance: 2 };
  }
  if (next >= '0' && next <= '7') {
    let oct = next;
    let advance = 2;
    if (
      raw[index + 2] !== undefined &&
      raw[index + 2]! >= '0' &&
      raw[index + 2]! <= '7'
    ) {
      oct += raw[index + 2]!;
      advance += 1;
      if (
        raw[index + 3] !== undefined &&
        raw[index + 3]! >= '0' &&
        raw[index + 3]! <= '7'
      ) {
        oct += raw[index + 3]!;
        advance += 1;
      }
    }
    return {
      byte: parseInt(oct, 8) & PdfParserLimits.BYTE_MASK,
      advance,
    };
  }
  return { byte: next.charCodeAt(0) & PdfParserLimits.BYTE_MASK, advance: 2 };
}

/** Reads and decodes a parenthesized PDF literal string starting at `startIndex`. */
export function readLiteralString(
  raw: string,
  startIndex: number,
): { value: string; nextIndex: number } {
  const bytes: number[] = [];
  let depth = 1;
  let i = startIndex + 1;

  while (i < raw.length && depth > 0) {
    const ch = raw[i]!;
    if (ch === '\\') {
      if (raw[i + 1] === undefined) {
        i += 1;
        break;
      }
      const escaped = readEscapedLiteralByte(raw, i);
      if (escaped.byte !== null) {
        bytes.push(escaped.byte);
      }
      i += escaped.advance;
      continue;
    }

    if (ch === '(') {
      depth += 1;
      bytes.push(PdfParserLimits.OPEN_PAREN_BYTE);
      i += 1;
      continue;
    }
    if (ch === ')') {
      depth -= 1;
      if (depth > 0) {
        bytes.push(PdfParserLimits.CLOSE_PAREN_BYTE);
      }
      i += 1;
      continue;
    }

    bytes.push(ch.charCodeAt(0) & PdfParserLimits.BYTE_MASK);
    i += 1;
  }

  return {
    value: decodePdfBytesToString(Buffer.from(bytes)),
    nextIndex: i,
  };
}

/** Reads and decodes an angle-bracket PDF hex string starting at `startIndex`. */
export function readHexString(
  raw: string,
  startIndex: number,
): { value: string; nextIndex: number } {
  const end = raw.indexOf('>', startIndex + 1);
  if (end === -1) {
    return { value: '', nextIndex: raw.length };
  }
  const hex = raw.slice(startIndex + 1, end).replace(/\s+/g, '');
  if (!/^[0-9a-fA-F]*$/.test(hex)) {
    return { value: '', nextIndex: end + 1 };
  }
  const padded = hex.length % 2 === 1 ? `${hex}0` : hex;
  return {
    value: decodePdfBytesToString(Buffer.from(padded, 'hex')),
    nextIndex: end + 1,
  };
}
