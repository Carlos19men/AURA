import type { ContentBlockType } from '@prisma/client';
import type {
  ExtractionBlockLike,
  NormalizedBlockKind,
  NormalizedSourceFormat,
} from '../content-normalization.types.js';
import {
  looksLikeCodeBlock,
  looksLikeMathOrFormulaBlock,
  parseHeadingLevel,
  parseMarkdownHeading,
  unwrapDisplayMath,
  unwrapOptionalFence,
} from './content-classification.js';
import { LATEX_COMMAND_PATTERN } from './normalizer.constants.js';
import {
  countMeaningfulChars,
  normalizeCodeLanguageTag,
  normalizeCodeText,
  normalizeFormulaText,
  normalizeHeadingText,
  normalizeLanguageTag,
  normalizeLineEndingsAndControlChars,
  normalizeParagraphText,
  normalizeTableText,
} from './text-cleaning.js';

/** Classified segment extracted from a raw PDF or XLSX block. */
export interface TypedSegment {
  blockType: ContentBlockType;
  kind: NormalizedBlockKind;
  text: string;
  explicitLanguage: string | null;
  explicitLevel: number | null;
}

/** Extract typed segments from a single extracted block. */
export function extractTypedSegments(
  block: ExtractionBlockLike,
  rawLocator: Record<string, unknown>,
  format: NormalizedSourceFormat,
): TypedSegment[] {
  const sanitizedRaw = normalizeLineEndingsAndControlChars(block.text ?? '');
  if (countMeaningfulChars(sanitizedRaw) === 0) {
    return [];
  }

  const locatorKind =
    typeof rawLocator.kind === 'string'
      ? rawLocator.kind.trim().toLowerCase()
      : undefined;
  const locatorLanguage = normalizeLanguageTag(
    typeof rawLocator.language === 'string' ? rawLocator.language : null,
  );
  const locatorLevel = parseHeadingLevel(rawLocator.level);

  const explicitResult = extractExplicitTypedSegment(
    block.blockType,
    locatorKind,
    sanitizedRaw,
    locatorLanguage,
    locatorLevel,
  );
  if (explicitResult !== null) {
    return explicitResult;
  }

  // For PDF/general TEXT paragraphs, split out embedded fenced code blocks or
  // display math blocks ($$...$$ or \[...\]) before running single-block
  // classification.
  if (hasStructuredEmbeds(sanitizedRaw)) {
    const embeddedSegments = splitStructuredEmbeds(
      sanitizedRaw,
      locatorLanguage,
    );
    if (embeddedSegments.length > 0) {
      return embeddedSegments;
    }
  }

  // Check if entire text block is an unfenced code snippet.
  if (format === 'pdf' && looksLikeCodeBlock(sanitizedRaw)) {
    const cleanedCode = normalizeCodeText(sanitizedRaw);
    if (countMeaningfulChars(cleanedCode) > 0) {
      return [
        {
          blockType: 'CODE',
          kind: 'code',
          text: cleanedCode,
          explicitLanguage: locatorLanguage,
          explicitLevel: null,
        },
      ];
    }
  }

  // Check if entire text block is a formula / math expression.
  if (looksLikeMathOrFormulaBlock(sanitizedRaw)) {
    const unwrapped = unwrapDisplayMath(sanitizedRaw);
    const cleanedFormula = normalizeFormulaText(unwrapped.body);
    if (countMeaningfulChars(cleanedFormula) > 0) {
      return [
        {
          blockType: 'FORMULA',
          kind: 'math',
          text: cleanedFormula,
          explicitLanguage: unwrapped.isLatex ? 'latex' : locatorLanguage,
          explicitLevel: null,
        },
      ];
    }
  }

  const cleanedParagraph = normalizeParagraphText(sanitizedRaw);
  if (countMeaningfulChars(cleanedParagraph) === 0) {
    return [];
  }

  return [
    {
      blockType: 'TEXT',
      kind: 'paragraph',
      text: cleanedParagraph,
      explicitLanguage: locatorLanguage,
      explicitLevel: null,
    },
  ];
}

function extractExplicitTypedSegment(
  blockType: ContentBlockType,
  locatorKind: string | undefined,
  sanitizedRaw: string,
  locatorLanguage: string | null,
  locatorLevel: number | null,
): TypedSegment[] | null {
  // Preserve explicit CODE blocks verbatim with indentation intact.
  if (blockType === 'CODE' || locatorKind === 'code') {
    const cleanedCode = normalizeCodeText(unwrapOptionalFence(sanitizedRaw).body);
    if (countMeaningfulChars(cleanedCode) === 0) {
      return [];
    }
    const fenceLang = unwrapOptionalFence(sanitizedRaw).language;
    return [
      {
        blockType: 'CODE',
        kind: 'code',
        text: cleanedCode,
        explicitLanguage: fenceLang ?? locatorLanguage,
        explicitLevel: null,
      },
    ];
  }

  // Preserve explicit FORMULA blocks (including XLSX formula_cell) verbatim.
  if (
    blockType === 'FORMULA' ||
    locatorKind === 'formula_cell' ||
    locatorKind === 'math'
  ) {
    const cleanedFormula = normalizeFormulaText(
      unwrapDisplayMath(sanitizedRaw).body,
    );
    if (countMeaningfulChars(cleanedFormula) === 0) {
      return [];
    }
    const mathLang = unwrapDisplayMath(sanitizedRaw).isLatex
      ? 'latex'
      : locatorLanguage;
    return [
      {
        blockType: 'FORMULA',
        kind: 'math',
        text: cleanedFormula,
        explicitLanguage: mathLang,
        explicitLevel: null,
      },
    ];
  }

  // Preserve explicit TABLE blocks (including XLSX table_row) verbatim.
  if (
    blockType === 'TABLE' ||
    locatorKind === 'table_row' ||
    locatorKind === 'table'
  ) {
    const cleanedTable = normalizeTableText(sanitizedRaw);
    if (countMeaningfulChars(cleanedTable) === 0) {
      return [];
    }
    return [
      {
        blockType: 'TABLE',
        kind: 'table',
        text: cleanedTable,
        explicitLanguage: locatorLanguage,
        explicitLevel: null,
      },
    ];
  }

  // Preserve headings and infer heading level (1..6).
  const markdownHeading = parseMarkdownHeading(sanitizedRaw);
  if (locatorKind === 'heading' || markdownHeading !== null) {
    const headingText = normalizeHeadingText(
      markdownHeading ? markdownHeading.text : sanitizedRaw,
    );
    if (countMeaningfulChars(headingText) === 0) {
      return [];
    }
    return [
      {
        blockType: 'TEXT',
        kind: 'heading',
        text: headingText,
        explicitLanguage: locatorLanguage,
        explicitLevel: locatorLevel ?? markdownHeading?.level ?? null,
      },
    ];
  }

  return null;
}

function hasStructuredEmbeds(text: string): boolean {
  return (
    text.includes('```') ||
    text.includes('$$') ||
    (text.includes('\\[') && text.includes('\\]'))
  );
}

function splitStructuredEmbeds(
  text: string,
  fallbackLanguage: string | null,
): TypedSegment[] {
  const tokenPattern =
    /```([a-zA-Z0-9_+#.-]*)[ \t]*\n([\s\S]*?)```|\$\$([\s\S]+?)\$\$|\\\[([\s\S]+?)\\\]/g;
  const segments: TypedSegment[] = [];
  let cursor: number = 0;
  let match: RegExpExecArray | null = tokenPattern.exec(text);

  while (match !== null) {
    const before = text.slice(cursor, match.index);
    if (countMeaningfulChars(before) > 0) {
      segments.push(...classifyPlainSegment(before, fallbackLanguage));
    }

    if (match[2] !== undefined) {
      const codeBody = normalizeCodeText(match[2]);
      if (countMeaningfulChars(codeBody) > 0) {
        segments.push({
          blockType: 'CODE',
          kind: 'code',
          text: codeBody,
          explicitLanguage: normalizeCodeLanguageTag(match[1]) ?? null,
          explicitLevel: null,
        });
      }
    } else {
      const mathRaw = match[3] ?? match[4] ?? '';
      const mathBody = normalizeFormulaText(mathRaw);
      if (countMeaningfulChars(mathBody) > 0) {
        segments.push({
          blockType: 'FORMULA',
          kind: 'math',
          text: mathBody,
          explicitLanguage: 'latex',
          explicitLevel: null,
        });
      }
    }

    cursor = match.index + match[0].length;
    match = tokenPattern.exec(text);
  }

  const tail = text.slice(cursor);
  if (countMeaningfulChars(tail) > 0) {
    segments.push(...classifyPlainSegment(tail, fallbackLanguage));
  }

  return segments;
}

function classifyPlainSegment(
  text: string,
  fallbackLanguage: string | null,
): TypedSegment[] {
  const markdownHeading = parseMarkdownHeading(text);
  if (markdownHeading) {
    const headingText = normalizeHeadingText(markdownHeading.text);
    if (countMeaningfulChars(headingText) > 0) {
      return [
        {
          blockType: 'TEXT',
          kind: 'heading',
          text: headingText,
          explicitLanguage: fallbackLanguage,
          explicitLevel: markdownHeading.level,
        },
      ];
    }
    return [];
  }

  if (looksLikeCodeBlock(text)) {
    const codeText = normalizeCodeText(text);
    if (countMeaningfulChars(codeText) > 0) {
      return [
        {
          blockType: 'CODE',
          kind: 'code',
          text: codeText,
          explicitLanguage: null,
          explicitLevel: null,
        },
      ];
    }
  }

  if (looksLikeMathOrFormulaBlock(text)) {
    const formulaText = normalizeFormulaText(text);
    if (countMeaningfulChars(formulaText) > 0) {
      return [
        {
          blockType: 'FORMULA',
          kind: 'math',
          text: formulaText,
          explicitLanguage: LATEX_COMMAND_PATTERN.test(formulaText)
            ? 'latex'
            : null,
          explicitLevel: null,
        },
      ];
    }
  }

  const paragraph = normalizeParagraphText(text);
  if (countMeaningfulChars(paragraph) === 0) {
    return [];
  }
  return [
    {
      blockType: 'TEXT',
      kind: 'paragraph',
      text: paragraph,
      explicitLanguage: fallbackLanguage,
      explicitLevel: null,
    },
  ];
}
