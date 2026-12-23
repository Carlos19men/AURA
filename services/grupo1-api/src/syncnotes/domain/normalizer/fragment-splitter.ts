import type { ContentBlockType } from '@prisma/client';
import { NORMALIZER_DEFAULTS } from './normalizer.constants.js';
import { countMeaningfulChars } from './text-cleaning.js';

/** Split text into fragments no longer than maxChars based on block type. */
export function splitFragmentText(
  text: string,
  blockType: ContentBlockType,
  maxChars: number,
): string[] {
  if (text.length <= maxChars) {
    return [text];
  }

  if (blockType === 'CODE') {
    return splitPreservingLines(text, maxChars, true);
  }

  if (blockType === 'TABLE') {
    return splitTableText(text, maxChars);
  }

  if (blockType === 'FORMULA') {
    if (text.includes('\n')) {
      return splitPreservingLines(text, maxChars, true);
    }
    return splitByDelimiterOrHard(text, maxChars);
  }

  return splitProseText(text, maxChars);
}

function splitPreservingLines(
  text: string,
  maxChars: number,
  preserveIndent: boolean,
): string[] {
  const lines = text.split('\n');
  const chunks: string[] = [];
  let current: string[] = [];
  let currentLength: number = 0;

  const flush = (): void => {
    if (current.length > 0) {
      chunks.push(current.join('\n'));
      current = [];
      currentLength = 0;
    }
  };

  for (const line of lines) {
    if (line.length > maxChars) {
      flush();
      const hardPieces = splitLongLine(line, maxChars, preserveIndent);
      chunks.push(...hardPieces);
      continue;
    }

    const addedLength = current.length === 0 ? line.length : line.length + 1;
    if (currentLength + addedLength > maxChars && current.length > 0) {
      flush();
    }
    current.push(line);
    currentLength += current.length === 1 ? line.length : line.length + 1;
  }

  flush();
  return chunks;
}

function splitTableText(text: string, maxChars: number): string[] {
  if (text.includes('\n')) {
    return splitPreservingLines(text, maxChars, true);
  }

  const sep = NORMALIZER_DEFAULTS.TABLE_CELL_SEPARATOR;
  const cells = text.split(sep);
  if (cells.length <= 1) {
    return splitByDelimiterOrHard(text, maxChars);
  }

  const chunks: string[] = [];
  let current: string[] = [];
  let currentLength: number = 0;

  const flush = (): void => {
    if (current.length > 0) {
      chunks.push(current.join(sep));
      current = [];
      currentLength = 0;
    }
  };

  for (const cell of cells) {
    if (cell.length > maxChars) {
      flush();
      chunks.push(...splitByDelimiterOrHard(cell, maxChars));
      continue;
    }

    const separatorLen = current.length === 0 ? 0 : sep.length;
    if (
      currentLength + separatorLen + cell.length > maxChars &&
      current.length > 0
    ) {
      flush();
    }
    current.push(cell);
    currentLength += (current.length === 1 ? 0 : sep.length) + cell.length;
  }

  flush();
  return chunks;
}

function splitProseText(text: string, maxChars: number): string[] {
  // If prose has explicit indented lines, prefer line-preserving splits so
  // nested list indentation is never flattened.
  if (text.includes('\n') && /^[ \t]+\S/m.test(text)) {
    return splitPreservingLines(text, maxChars, true);
  }

  const paragraphs = text.split(/\n{2,}/);
  const chunks: string[] = [];
  let current: string = '';

  const flush = (): void => {
    const trimmed = current.trim();
    if (trimmed.length > 0) {
      chunks.push(trimmed);
    }
    current = '';
  };

  for (const para of paragraphs) {
    const piece = para.trim();
    if (piece.length === 0) {
      continue;
    }

    if (piece.length > maxChars) {
      flush();
      chunks.push(...splitBySentencesOrWords(piece, maxChars));
      continue;
    }

    const candidate = current.length === 0 ? piece : `${current}\n\n${piece}`;
    if (candidate.length > maxChars && current.length > 0) {
      flush();
      current = piece;
    } else {
      current = candidate;
    }
  }

  flush();
  return chunks;
}

function splitBySentencesOrWords(text: string, maxChars: number): string[] {
  const sentences = text.split(/(?<=[.!?])\s+/);
  if (sentences.length <= 1) {
    return splitByDelimiterOrHard(text, maxChars);
  }

  const chunks: string[] = [];
  let current: string = '';

  const flush = (): void => {
    const trimmed = current.trim();
    if (trimmed.length > 0) {
      chunks.push(trimmed);
    }
    current = '';
  };

  for (const sentence of sentences) {
    if (sentence.length > maxChars) {
      flush();
      chunks.push(...splitByDelimiterOrHard(sentence, maxChars));
      continue;
    }
    const candidate = current.length === 0 ? sentence : `${current} ${sentence}`;
    if (candidate.length > maxChars && current.length > 0) {
      flush();
      current = sentence;
    } else {
      current = candidate;
    }
  }

  flush();
  return chunks;
}

function splitByDelimiterOrHard(text: string, maxChars: number): string[] {
  const chunks: string[] = [];
  let remaining: string = text.trim();

  while (remaining.length > maxChars) {
    let splitAt: number = remaining.lastIndexOf(' ', maxChars);
    if (splitAt <= 0) {
      splitAt = maxChars;
    }
    const head = remaining.slice(0, splitAt).trim();
    if (head.length > 0) {
      chunks.push(head);
    }
    remaining = remaining.slice(splitAt).trim();
  }

  if (remaining.length > 0) {
    chunks.push(remaining);
  }
  return chunks;
}

function splitLongLine(
  line: string,
  maxChars: number,
  preserveIndent: boolean,
): string[] {
  const pieces: string[] = [];
  let cursor: number = 0;
  while (cursor < line.length) {
    const slice = line.slice(cursor, cursor + maxChars);
    pieces.push(preserveIndent ? slice.replace(/[ \t]+$/g, '') : slice.trim());
    cursor += maxChars;
  }
  return pieces.filter((piece) => countMeaningfulChars(piece) > 0);
}
