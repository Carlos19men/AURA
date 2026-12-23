import { PdfDictKey } from './pdf-parser.constants.js';
import type { ParsedPdfObject, PdfObjectRef } from './pdf-parser.types.js';
import {
  findMatchingDictEnd,
  isDelimiterOrWhitespace,
  isWhitespace,
  normalizeInlineWhitespace,
  readHexString,
  readLiteralString,
  skipComment,
  skipLiteralString,
} from './pdf-syntax.js';

/** Resolves a dictionary entry to an inline or referenced PDF dictionary string. */
export function resolveDictionaryEntry(
  dict: string,
  key: string,
  objects: Map<string, ParsedPdfObject>,
): string | null {
  const rawValue = extractDictValueRaw(dict, key);
  if (!rawValue) {
    return null;
  }
  const trimmed = rawValue.trim();
  if (trimmed.startsWith('<<')) {
    return trimmed;
  }
  const refMatch = /^(\d+)\s+(\d+)\s+R\b/.exec(trimmed);
  if (!refMatch) {
    return null;
  }
  const target = objects.get(`${refMatch[1]} ${refMatch[2]}`);
  return target?.dict ?? null;
}

/** Extracts the raw PDF value expression for `key` from `dict`. */
export function extractDictValueRaw(dict: string, key: string): string | null {
  const innerStart = dict.startsWith('<<') ? 2 : 0;
  const innerEnd = dict.endsWith('>>') ? dict.length - 2 : dict.length;
  let i = innerStart;

  while (i < innerEnd) {
    while (i < innerEnd && isWhitespace(dict[i]!)) {
      i += 1;
    }
    if (i >= innerEnd) {
      break;
    }
    if (dict[i] === '%') {
      i = skipComment(dict, i);
      continue;
    }
    if (dict[i] !== '/') {
      i += 1;
      continue;
    }

    const nameStart = i + 1;
    let nameEnd = nameStart;
    while (nameEnd < innerEnd && !isDelimiterOrWhitespace(dict[nameEnd]!)) {
      nameEnd += 1;
    }
    const foundKey = dict.slice(nameStart, nameEnd);
    i = nameEnd;

    while (i < innerEnd && isWhitespace(dict[i]!)) {
      i += 1;
    }
    const parsedVal = readPdfValueExpression(dict, i, innerEnd);
    if (!parsedVal) {
      break;
    }
    if (foundKey === key) {
      return parsedVal.value;
    }
    i = parsedVal.nextIndex;
  }

  return null;
}

/** Reads a single PDF value expression starting at `startIndex` up to `limit`. */
export function readPdfValueExpression(
  source: string,
  startIndex: number,
  limit: number,
): { value: string; nextIndex: number } | null {
  if (startIndex >= limit) {
    return null;
  }
  const ch = source[startIndex]!;

  if (ch === '<' && source[startIndex + 1] === '<') {
    const end = findMatchingDictEnd(source, startIndex);
    return end === -1
      ? null
      : { value: source.slice(startIndex, end), nextIndex: end };
  }
  if (ch === '<') {
    const end = source.indexOf('>', startIndex + 1);
    return end === -1
      ? null
      : { value: source.slice(startIndex, end + 1), nextIndex: end + 1 };
  }
  if (ch === '(') {
    const end = skipLiteralString(source, startIndex);
    return { value: source.slice(startIndex, end), nextIndex: end };
  }
  if (ch === '[') {
    let i = startIndex + 1;
    let depth = 1;
    while (i < limit && depth > 0) {
      if (source[i] === '(') {
        i = skipLiteralString(source, i);
        continue;
      }
      if (source[i] === '[') {
        depth += 1;
      } else if (source[i] === ']') {
        depth -= 1;
      }
      i += 1;
    }
    return { value: source.slice(startIndex, i), nextIndex: i };
  }

  const slice = source.slice(startIndex, limit);
  const refMatch = /^(\d+\s+\d+\s+R)\b/.exec(slice);
  if (refMatch) {
    const value = refMatch[1]!;
    return { value, nextIndex: startIndex + value.length };
  }

  let end = startIndex;
  if (ch === '/') {
    end += 1;
  }
  while (end < limit && !isDelimiterOrWhitespace(source[end]!)) {
    end += 1;
  }
  return { value: source.slice(startIndex, end), nextIndex: end };
}

/** Extracts a single indirect object reference from `dict[key]`. */
export function extractRefFromDict(
  dict: string,
  key: string,
): PdfObjectRef | null {
  const val = extractDictValueRaw(dict, key);
  if (!val) {
    return null;
  }
  const match = /^(\d+)\s+(\d+)\s+R\b/.exec(val.trim());
  if (!match) {
    return null;
  }
  return { objNum: Number(match[1]), genNum: Number(match[2]) };
}

/** Extracts an array of indirect object references from `dict[key]`. */
export function extractRefArrayFromDict(
  dict: string,
  key: string,
): PdfObjectRef[] | null {
  const val = extractDictValueRaw(dict, key);
  if (!val || !val.trim().startsWith('[')) {
    return null;
  }
  const refs: PdfObjectRef[] = [];
  const regex = /(\d+)\s+(\d+)\s+R\b/g;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(val)) !== null) {
    refs.push({ objNum: Number(match[1]), genNum: Number(match[2]) });
  }
  return refs;
}

/** Extracts all filter names declared in a stream dictionary's `/Filter`. */
export function extractFilterNames(dict: string): string[] {
  const val = extractDictValueRaw(dict, PdfDictKey.FILTER);
  if (!val) {
    return [];
  }
  const names: string[] = [];
  const regex = /\/([A-Za-z0-9_.-]+)/g;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(val)) !== null) {
    names.push(match[1]!);
  }
  return names;
}

/** Extracts a direct integer `/Length` value from a stream dictionary. */
export function extractDirectLength(dict: string): number | null {
  const val = extractDictValueRaw(dict, PdfDictKey.LENGTH);
  if (!val) {
    return null;
  }
  const trimmed = val.trim();
  if (!/^\d+$/.test(trimmed)) {
    return null;
  }
  const parsed = Number(trimmed);
  return Number.isSafeInteger(parsed) && parsed >= 0 ? parsed : null;
}

/** Extracts and decodes a literal or hex string field from a PDF dictionary. */
export function extractStringFieldFromDict(
  dict: string,
  key: string,
): string | null {
  const rawVal = extractDictValueRaw(dict, key);
  if (!rawVal) {
    return null;
  }
  const trimmed = rawVal.trim();
  if (trimmed.startsWith('(')) {
    const decoded = normalizeInlineWhitespace(
      readLiteralString(trimmed, 0).value,
    );
    return decoded.length > 0 ? decoded : null;
  }
  if (trimmed.startsWith('<') && !trimmed.startsWith('<<')) {
    const decoded = normalizeInlineWhitespace(readHexString(trimmed, 0).value);
    return decoded.length > 0 ? decoded : null;
  }
  return null;
}

/** Returns true when `dict` declares `/Type /<expectedType>`. */
export function hasType(dict: string, expectedType: string): boolean {
  const val = extractDictValueRaw(dict, PdfDictKey.TYPE);
  return val?.trim() === `/${expectedType}`;
}

/** Returns true when `dict` contains an `/Encrypt` entry. */
export function hasEncryptEntry(dict: string): boolean {
  return extractDictValueRaw(dict, PdfDictKey.ENCRYPT) !== null;
}

/** Returns the first indirect object matching `/Type /<expectedType>`. */
export function findFirstObjectByType(
  objects: Map<string, ParsedPdfObject>,
  expectedType: string,
): ParsedPdfObject | undefined {
  for (const obj of objects.values()) {
    if (obj.dict && hasType(obj.dict, expectedType)) {
      return obj;
    }
  }
  return undefined;
}
