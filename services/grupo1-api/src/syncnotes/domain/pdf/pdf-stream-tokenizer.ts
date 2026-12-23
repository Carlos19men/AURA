import { PdfKeyword } from './pdf-parser.constants.js';
import type { StreamArrayItem, StreamToken } from './pdf-parser.types.js';
import {
  findInlineImageEnd,
  findMatchingDictEnd,
  isDelimiterOrWhitespace,
  isWhitespace,
  readHexString,
  readLiteralString,
  skipComment,
} from './pdf-syntax.js';

/** Tokenizes a decoded PDF content stream into operand and operator tokens. */
export function tokenizeContentStream(stream: string): StreamToken[] {
  const tokens: StreamToken[] = [];
  let i = 0;

  while (i < stream.length) {
    const ch = stream[i]!;

    if (isWhitespace(ch)) {
      i += 1;
      continue;
    }

    if (ch === '%') {
      i = skipComment(stream, i);
      continue;
    }

    if (ch === '(') {
      const parsed = readLiteralString(stream, i);
      tokens.push({ type: 'string', value: parsed.value });
      i = parsed.nextIndex;
      continue;
    }

    if (ch === '<') {
      if (stream[i + 1] === '<') {
        const end = findMatchingDictEnd(stream, i);
        i = end === -1 ? stream.length : end;
        continue;
      }
      const parsed = readHexString(stream, i);
      tokens.push({ type: 'string', value: parsed.value });
      i = parsed.nextIndex;
      continue;
    }

    if (ch === '[') {
      const parsed = readArrayToken(stream, i);
      tokens.push({ type: 'array', items: parsed.items });
      i = parsed.nextIndex;
      continue;
    }

    if (ch === '/') {
      const start = i + 1;
      let end = start;
      while (end < stream.length && !isDelimiterOrWhitespace(stream[end]!)) {
        end += 1;
      }
      tokens.push({ type: 'name', value: stream.slice(start, end) });
      i = end;
      continue;
    }

    if (ch === "'" || ch === '"') {
      tokens.push({ type: 'operator', value: ch });
      i += 1;
      continue;
    }

    const start = i;
    while (i < stream.length && !isDelimiterOrWhitespace(stream[i]!)) {
      i += 1;
    }
    // A stray delimiter matches no branch above; consume it or the loop never ends.
    if (i === start) {
      i += 1;
      continue;
    }
    const word = stream.slice(start, i);
    if (word === PdfKeyword.BI) {
      tokens.push({ type: 'operator', value: PdfKeyword.BI });
      const eiIdx = findInlineImageEnd(stream, i);
      i = eiIdx === -1 ? stream.length : eiIdx;
      continue;
    }

    if (/^[+-]?(?:\d+\.?\d*|\.\d+)$/.test(word)) {
      tokens.push({ type: 'number', value: Number(word) });
    } else if (word.length > 0) {
      tokens.push({ type: 'operator', value: word });
    }
  }

  return tokens;
}

function readArrayToken(
  stream: string,
  startIndex: number,
): {
  items: StreamArrayItem[];
  nextIndex: number;
} {
  const items: StreamArrayItem[] = [];
  let i = startIndex + 1;

  while (i < stream.length) {
    const ch = stream[i]!;
    if (isWhitespace(ch)) {
      i += 1;
      continue;
    }
    if (ch === ']') {
      return { items, nextIndex: i + 1 };
    }
    if (ch === '(') {
      const parsed = readLiteralString(stream, i);
      items.push({ type: 'string', value: parsed.value });
      i = parsed.nextIndex;
      continue;
    }
    if (ch === '<' && stream[i + 1] !== '<') {
      const parsed = readHexString(stream, i);
      items.push({ type: 'string', value: parsed.value });
      i = parsed.nextIndex;
      continue;
    }

    const start = i;
    while (i < stream.length && !isDelimiterOrWhitespace(stream[i]!)) {
      i += 1;
    }
    const word = stream.slice(start, i);
    if (/^[+-]?(?:\d+\.?\d*|\.\d+)$/.test(word)) {
      items.push({ type: 'number', value: Number(word) });
    } else if (i === start) {
      i += 1;
    }
  }

  return { items, nextIndex: stream.length };
}
