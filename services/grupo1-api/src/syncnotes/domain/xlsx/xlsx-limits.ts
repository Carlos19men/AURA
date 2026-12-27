import { DEFAULT_MAX_XLSX_SHEETS } from '../import-validation.js';
import { InternalXlsxParseError } from './xlsx-errors.js';
import {
  DEFAULT_MAX_XLSX_UNCOMPRESSED_BYTES,
  XlsxParserEnvVar,
  XlsxParserErrorCode,
  XlsxParserLimits,
  XlsxParserMessageBuilder,
} from './xlsx-parser.constants.js';

/** Returns the maximum number of worksheets allowed, checking override then env. */
export function getMaxXlsxSheets(override?: number): number {
  if (
    typeof override === 'number' &&
    Number.isInteger(override) &&
    override > 0
  ) {
    return override;
  }
  return parsePositiveIntEnv(
    XlsxParserEnvVar.MAX_XLSX_SHEETS,
    DEFAULT_MAX_XLSX_SHEETS,
  );
}

/** Returns the maximum uncompressed byte budget, checking override then env. */
export function getMaxXlsxUncompressedBytes(override?: number): number {
  if (
    typeof override === 'number' &&
    Number.isInteger(override) &&
    override > 0
  ) {
    return override;
  }
  return parsePositiveIntEnv(
    XlsxParserEnvVar.MAX_XLSX_UNCOMPRESSED_BYTES,
    DEFAULT_MAX_XLSX_UNCOMPRESSED_BYTES,
  );
}

/** Converts a 1-based column index into Excel column letters (e.g. 1 -> "A"). */
export function columnIndexToLetters(columnIndex: number): string {
  let index = columnIndex;
  let letters = '';
  while (index > 0) {
    const remainder = (index - 1) % XlsxParserLimits.ALPHABET_SIZE;
    letters =
      String.fromCharCode(XlsxParserLimits.ASCII_A + remainder) + letters;
    index = Math.floor((index - 1) / XlsxParserLimits.ALPHABET_SIZE);
  }
  return letters || 'A';
}

/** Converts Excel column letters into a 1-based column index (e.g. "A" -> 1). */
export function columnLettersToIndex(letters: string): number {
  let index = 0;
  const upper = letters.toUpperCase();
  for (let i = 0; i < upper.length; i += 1) {
    const code = upper.charCodeAt(i);
    if (
      code < XlsxParserLimits.ASCII_A ||
      code > XlsxParserLimits.ASCII_Z
    ) {
      throw new InternalXlsxParseError(
        XlsxParserErrorCode.XLSX_CORRUPT,
        XlsxParserMessageBuilder.invalidColumnRef(letters),
      );
    }
    index =
      index * XlsxParserLimits.ALPHABET_SIZE +
      (code - XlsxParserLimits.ASCII_BEFORE_A);
  }
  return index;
}

/** Formats a sheet name and cell/range into canonical Excel A1 notation. */
export function formatSheetRange(sheetName: string, range: string): string {
  if (/^[A-Za-z0-9_]+$/.test(sheetName)) {
    return `${sheetName}!${range}`;
  }
  return `'${sheetName.replace(/'/g, "''")}'!${range}`;
}

function parsePositiveIntEnv(name: string, fallback: number): number {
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
