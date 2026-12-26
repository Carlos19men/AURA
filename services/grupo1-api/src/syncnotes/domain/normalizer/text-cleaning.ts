import {
  CODE_LANGUAGE_ALIASES,
  NORMALIZER_LIMITS,
} from './normalizer.constants.js';

/** Normalize line endings to LF and strip ASCII control characters except tab/LF. */
export function normalizeLineEndingsAndControlChars(text: string): string {
  const normalizedNewlines = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  let output: string = '';
  for (let i: number = 0; i < normalizedNewlines.length; i += 1) {
    const code = normalizedNewlines.charCodeAt(i);
    if (code === 0x09 || code === 0x0a || (code >= 0x20 && code !== 0x7f)) {
      output += normalizedNewlines[i]!;
    }
  }
  return output;
}

/** Trim leading/trailing blank lines and collapse consecutive blank lines in code. */
export function normalizeCodeText(text: string): string {
  const lines = normalizeLineEndingsAndControlChars(text)
    .split('\n')
    .map((line) => line.replace(/[ \t]+$/g, ''));

  const trimmedLines = trimBlankLines(lines);
  return collapseBlankLines(trimmedLines).join('\n');
}

/** Normalize formula text while preserving multi-line alignment. */
export function normalizeFormulaText(text: string): string {
  const cleaned = normalizeCodeText(text);
  if (!cleaned.includes('\n')) {
    return cleaned.trim();
  }
  return cleaned;
}

/** Normalize table text while preserving multi-line rows. */
export function normalizeTableText(text: string): string {
  const cleaned = normalizeCodeText(text);
  if (!cleaned.includes('\n')) {
    return cleaned.trim();
  }
  return cleaned;
}

/** Normalize heading text by stripping leading Markdown hashes and collapsing spaces. */
export function normalizeHeadingText(text: string): string {
  return normalizeLineEndingsAndControlChars(text)
    .replace(/^#{1,6}\s+/, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Normalize paragraph text while preserving leading indentation on multi-line blocks. */
export function normalizeParagraphText(text: string): string {
  const rawLines = normalizeLineEndingsAndControlChars(text)
    .split('\n')
    .map((line) => line.replace(/[ \t]+$/g, ''));

  const slice = trimBlankLines(rawLines);
  if (slice.length === 0) {
    return '';
  }

  if (slice.length === 1) {
    return slice[0]!.replace(/[ \t]+/g, ' ').trim();
  }

  return normalizeIndentedLines(slice).join('\n');
}

/** Normalize a code language tag using known aliases. */
export function normalizeCodeLanguageTag(raw?: string | null): string | null {
  if (!raw) {
    return null;
  }
  const lowered = raw.trim().toLowerCase();
  if (lowered.length === 0) {
    return null;
  }
  return CODE_LANGUAGE_ALIASES[lowered] ?? lowered;
}

/** Normalize a language tag using known aliases. */
export function normalizeLanguageTag(raw?: string | null): string | null {
  if (!raw) {
    return null;
  }
  const lowered = raw.trim().toLowerCase();
  if (lowered.length === 0) {
    return null;
  }
  return CODE_LANGUAGE_ALIASES[lowered] ?? lowered;
}

/** Return true when the text parses as a non-null JSON object or array. */
export function isStructuredJson(text: string): boolean {
  const isBracedObject = text.startsWith('{') && text.endsWith('}');
  const isBracketedArray = text.startsWith('[') && text.endsWith(']');
  if (!(isBracedObject || isBracketedArray)) {
    return false;
  }
  try {
    const parsed: unknown = JSON.parse(text);
    return typeof parsed === 'object' && parsed !== null;
  } catch {
    return false;
  }
}

/** Count non-whitespace characters in a string. */
export function countMeaningfulChars(text: string): number {
  return text.replace(/\s+/g, '').length;
}

/** Return the value as a plain record, or an empty object otherwise. */
export function asRecord(value: unknown): Record<string, unknown> {
  if (typeof value === 'object' && value !== null && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }
  return {};
}

/** Parse a positive safe integer from process.env or return the fallback. */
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

function trimBlankLines(lines: string[]): string[] {
  let start: number = 0;
  while (start < lines.length && lines[start]!.trim().length === 0) {
    start += 1;
  }
  let end: number = lines.length - 1;
  while (end >= start && lines[end]!.trim().length === 0) {
    end -= 1;
  }
  return lines.slice(start, end + 1);
}

function collapseBlankLines(lines: string[]): string[] {
  const collapsed: string[] = [];
  let consecutiveBlanks: number = 0;
  for (const line of lines) {
    if (line.trim().length === 0) {
      consecutiveBlanks += 1;
      if (consecutiveBlanks <= NORMALIZER_LIMITS.MAX_CONSECUTIVE_BLANK_LINES) {
        collapsed.push('');
      }
    } else {
      consecutiveBlanks = 0;
      collapsed.push(line);
    }
  }
  return collapsed;
}

function normalizeIndentedLines(lines: string[]): string[] {
  const normalizedLines: string[] = [];
  let consecutiveBlanks: number = 0;

  for (const line of lines) {
    if (line.trim().length === 0) {
      consecutiveBlanks += 1;
      if (consecutiveBlanks <= NORMALIZER_LIMITS.MAX_CONSECUTIVE_BLANK_LINES) {
        normalizedLines.push('');
      }
      continue;
    }

    consecutiveBlanks = 0;
    const indentMatch = /^([ \t]*)(.*)$/.exec(line);
    const leadingIndent = indentMatch?.[1] ?? '';
    const body = (indentMatch?.[2] ?? '').replace(/[ \t]+/g, ' ').trim();
    normalizedLines.push(`${leadingIndent}${body}`);
  }

  return normalizedLines;
}
