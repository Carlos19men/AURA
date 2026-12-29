import { createHash } from 'node:crypto';
import { ContentBlockType } from '@prisma/client';
import {
  ContentNormalizationErrorCode,
  ContentNormalizationWarning,
  DEFAULT_MAX_FRAGMENT_CHARS,
  DEFAULT_MIN_NORMALIZED_CHARS,
  ExtractionBlockLike,
  MIN_CONFIGURABLE_FRAGMENT_CHARS,
  NORMALIZATION_SCHEMA_VERSION,
  NormalizationOptions,
  NormalizeBlocksInput,
  NormalizedBlockKind,
  NormalizedFragment,
  NormalizedPdfSourceLocator,
  NormalizedSourceFormat,
  NormalizedSourceLocator,
  NormalizedXlsxSourceLocator,
  RawContentNormalizationResult,
  SupportedExtractionResult,
} from './content-normalization.types.js';
import type { XlsxFormulaPolicy } from './xlsx-extraction.types.js';

const SPANISH_STOPWORDS = new Set([
  'el',
  'la',
  'los',
  'las',
  'de',
  'del',
  'que',
  'en',
  'por',
  'para',
  'con',
  'una',
  'uno',
  'unos',
  'unas',
  'como',
  'son',
  'es',
  'esta',
  'este',
  'estos',
  'estas',
  'pero',
  'sin',
  'sobre',
  'entre',
  'cuando',
  'donde',
  'segun',
  'tambien',
  'mas',
  'puede',
  'pueden',
  'cada',
  'desde',
  'hasta',
  'funcion',
  'limite',
  'calculo',
  'apuntes',
  'materia',
  'datos',
  'tabla',
  'archivo',
  'contenido',
  'ejemplo',
  'ejercicio',
  'unidad',
  'capitulo',
  'tema',
]);

const ENGLISH_STOPWORDS = new Set([
  'the',
  'and',
  'of',
  'to',
  'in',
  'is',
  'are',
  'for',
  'with',
  'that',
  'this',
  'these',
  'those',
  'from',
  'which',
  'have',
  'has',
  'had',
  'were',
  'been',
  'will',
  'would',
  'should',
  'could',
  'not',
  'into',
  'about',
  'between',
  'when',
  'where',
  'also',
  'more',
  'each',
  'function',
  'limit',
  'notes',
  'course',
  'data',
  'table',
  'file',
  'content',
  'example',
  'exercise',
  'chapter',
  'section',
]);

const CODE_LANGUAGE_ALIASES: Record<string, string> = {
  py: 'python',
  python3: 'python',
  ts: 'typescript',
  tsx: 'typescript',
  js: 'javascript',
  jsx: 'javascript',
  mjs: 'javascript',
  cjs: 'javascript',
  sh: 'bash',
  shell: 'bash',
  zsh: 'bash',
  yml: 'yaml',
  'c++': 'cpp',
  cxx: 'cpp',
  cc: 'cpp',
  cs: 'csharp',
  'c#': 'csharp',
  rb: 'ruby',
  rs: 'rust',
  kt: 'kotlin',
  md: 'markdown',
  tex: 'latex',
  psql: 'sql',
  postgres: 'sql',
  postgresql: 'sql',
  mysql: 'sql',
};

const LATEX_COMMAND_PATTERN =
  /\\(?:frac|dfrac|tfrac|sum|int|iint|oint|sqrt|lim|prod|partial|infty|alpha|beta|gamma|delta|epsilon|theta|lambda|mu|pi|sigma|omega|cdot|times|div|pm|mp|leq|geq|neq|approx|equiv|forall|exists|in|notin|subset|subseteq|cup|cap|rightarrow|leftarrow|Rightarrow|Leftarrow|vec|hat|bar|mathrm|mathbf|text|begin|end)\b/;

const EXCEL_FORMULA_FUNCTION_PATTERN =
  /^=\s*[A-Z_][A-Z0-9_.]*\s*\(|^=\s*(?:'[^']+'!|[A-Za-z0-9_]+!)?\$?[A-Z]{1,3}\$?\d+/i;

const MATH_UNICODE_SYMBOL_PATTERN = /[∑∫√≤≥≠≈±∞∂∇→⇒∈∉∀∃×÷·πθαβγλμσω]/;

interface TypedSegment {
  blockType: ContentBlockType;
  kind: NormalizedBlockKind;
  text: string;
  explicitLanguage: string | null;
  explicitLevel: number | null;
}

export function getMaxFragmentChars(override?: number): number {
  if (
    typeof override === 'number' &&
    Number.isInteger(override) &&
    override >= MIN_CONFIGURABLE_FRAGMENT_CHARS
  ) {
    return override;
  }
  const envVal = parsePositiveIntEnv(
    'SYNCNOTES_MAX_FRAGMENT_CHARS',
    DEFAULT_MAX_FRAGMENT_CHARS,
  );
  return Math.max(envVal, MIN_CONFIGURABLE_FRAGMENT_CHARS);
}

export function getMinNormalizedChars(override?: number): number {
  if (
    typeof override === 'number' &&
    Number.isInteger(override) &&
    override >= 1
  ) {
    return override;
  }
  return parsePositiveIntEnv(
    'SYNCNOTES_MIN_NORMALIZED_CHARS',
    DEFAULT_MIN_NORMALIZED_CHARS,
  );
}

export function isXlsxExtractionResult(
  result: SupportedExtractionResult,
): boolean {
  return 'formulaPolicy' in result || 'sheets' in result;
}

/**
 * Pure, decoupled normalization entrypoint for SN-07 (PDF) and SN-08 (XLSX)
 * extraction results. Never executes formulas/macros and never invents text
 * for insufficient or failed extraction inputs.
 */
export function normalizeExtractionOutput(
  result: SupportedExtractionResult,
  options: NormalizationOptions = {},
): RawContentNormalizationResult {
  const format: NormalizedSourceFormat = isXlsxExtractionResult(result)
    ? 'xlsx'
    : 'pdf';

  const mergedOptions: NormalizationOptions = {
    ...options,
    documentId:
      options.documentId ??
      ('documentId' in result ? result.documentId : undefined),
    subjectId:
      options.subjectId ?? ('subjectId' in result ? result.subjectId : undefined),
    periodId:
      options.periodId ?? ('periodId' in result ? result.periodId : undefined),
  };

  return normalizeExtractedBlocks({
    format,
    blocks: result.blocks,
    options: mergedOptions,
    upstreamStatus: result.status,
    upstreamError: result.error
      ? {
          code: result.error.code,
          message: result.error.message,
        }
      : null,
    upstreamWarnings: result.warnings.map((warning) => ({
      code: warning.code,
      message: warning.message,
    })),
    upstreamRequiresReview: result.requiresReview,
  });
}

/**
 * Pure normalization and fragmentation engine over extracted PDF or XLSX blocks.
 */
export function normalizeExtractedBlocks(
  input: NormalizeBlocksInput,
): RawContentNormalizationResult {
  const maxFragmentChars = getMaxFragmentChars(input.options?.maxFragmentChars);
  const minNormalizedChars = getMinNormalizedChars(
    input.options?.minNormalizedChars,
  );
  const declaredDefaultLanguage = normalizeLanguageTag(
    input.options?.defaultLanguage,
  );

  const warnings: ContentNormalizationWarning[] = (
    input.upstreamWarnings ?? []
  ).map((warning) => ({
    code: 'UPSTREAM_EXTRACTION_WARNING',
    message: warning.message,
    upstreamCode: warning.code,
  }));

  if (input.upstreamStatus === 'failed') {
    const error = input.upstreamError ?? {
      code: 'NORMALIZATION_SOURCE_FAILED' as const,
      message: 'Source extraction failed and cannot be normalized',
    };
    const checksum = computeNormalizationChecksum({
      format: input.format,
      status: 'failed',
      maxFragmentChars,
      minNormalizedChars,
      defaultLanguage: declaredDefaultLanguage,
      errorCode: error.code,
      sourceBlockCount: input.blocks.length,
      fragments: [],
    });

    return {
      status: 'failed',
      format: input.format,
      documentLanguage: declaredDefaultLanguage,
      normalizationChecksum: checksum,
      fragments: [],
      normalizedCharCount: 0,
      sourceBlockCount: input.blocks.length,
      fragmentCount: 0,
      requiresReview: false,
      warnings,
      error,
    };
  }

  if (input.upstreamStatus === 'insufficient_content') {
    const error = input.upstreamError ?? {
      code: 'NORMALIZATION_INSUFFICIENT_CONTENT' as const,
      message:
        'Source extraction reported insufficient content; no placeholder fragments were invented',
    };
    const checksum = computeNormalizationChecksum({
      format: input.format,
      status: 'insufficient_content',
      maxFragmentChars,
      minNormalizedChars,
      defaultLanguage: declaredDefaultLanguage,
      errorCode: error.code,
      sourceBlockCount: input.blocks.length,
      fragments: [],
    });

    return {
      status: 'insufficient_content',
      format: input.format,
      documentLanguage: declaredDefaultLanguage,
      normalizationChecksum: checksum,
      fragments: [],
      normalizedCharCount: 0,
      sourceBlockCount: input.blocks.length,
      fragmentCount: 0,
      requiresReview: true,
      warnings,
      error,
    };
  }

  const orderedBlocks = [...input.blocks].sort((a, b) => a.ordinal - b.ordinal);

  if (orderedBlocks.length === 0) {
    const error = {
      code: 'NORMALIZATION_NO_BLOCKS' as const,
      message:
        'No extracted blocks are available for normalization; requires review',
    };
    const checksum = computeNormalizationChecksum({
      format: input.format,
      status: 'insufficient_content',
      maxFragmentChars,
      minNormalizedChars,
      defaultLanguage: declaredDefaultLanguage,
      errorCode: error.code,
      sourceBlockCount: 0,
      fragments: [],
    });

    return {
      status: 'insufficient_content',
      format: input.format,
      documentLanguage: declaredDefaultLanguage,
      normalizationChecksum: checksum,
      fragments: [],
      normalizedCharCount: 0,
      sourceBlockCount: 0,
      fragmentCount: 0,
      requiresReview: true,
      warnings,
      error,
    };
  }

  const preparedBlocks = orderedBlocks.map((block) => {
    const rawLocator = asRecord(block.sourceLocator);
    const segments = extractTypedSegments(block, rawLocator, input.format);
    return {
      block,
      rawLocator,
      segments,
    };
  });

  const naturalLanguageCorpus = preparedBlocks
    .flatMap((entry) => entry.segments)
    .filter(
      (seg) =>
        seg.kind === 'paragraph' ||
        seg.kind === 'heading' ||
        seg.kind === 'table',
    )
    .map((seg) => seg.text)
    .join('\n');

  const documentLanguage =
    declaredDefaultLanguage ??
    detectNaturalLanguage(naturalLanguageCorpus) ??
    null;

  const fragments: NormalizedFragment[] = [];
  let nextOrdinal = 0;
  let seenFirstHeading = false;

  for (const entry of preparedBlocks) {
    const { block, rawLocator, segments } = entry;
    if (segments.length === 0) {
      continue;
    }

    const blockPieces: Array<{
      blockType: ContentBlockType;
      kind: NormalizedBlockKind;
      text: string;
      language: string | null;
      level: number | null;
    }> = [];

    for (const seg of segments) {
      let level: number | null = null;
      if (seg.kind === 'heading') {
        level = inferHeadingLevel(
          seg.text,
          seg.explicitLevel,
          !seenFirstHeading,
        );
        seenFirstHeading = true;
      }

      const language = resolveSegmentLanguage(
        seg,
        input.format,
        documentLanguage,
        declaredDefaultLanguage,
      );

      const splitParts = splitFragmentText(
        seg.text,
        seg.blockType,
        maxFragmentChars,
      );
      for (const part of splitParts) {
        if (countMeaningfulChars(part) === 0) {
          continue;
        }
        blockPieces.push({
          blockType: seg.blockType,
          kind: seg.kind,
          text: part,
          language,
          level,
        });
      }
    }

    if (blockPieces.length === 0) {
      continue;
    }

    if (blockPieces.length > 1) {
      warnings.push({
        code: 'FRAGMENT_SPLIT',
        message: `Source block ${block.ordinal} was split into ${blockPieces.length} traceable fragments`,
        sourceBlockOrdinal: block.ordinal,
      });
    }

    const totalForSourceBlock = blockPieces.length;
    for (let idx = 0; idx < totalForSourceBlock; idx += 1) {
      const piece = blockPieces[idx]!;
      const fragmentIndex = idx + 1;

      const sourceLocator = buildNormalizedSourceLocator({
        format: input.format,
        rawLocator,
        sourceBlockOrdinal: block.ordinal,
        sourceBlockId: block.id ?? null,
        kind: piece.kind,
        language: piece.language,
        level: piece.level,
        fragmentIndex,
        fragmentCount: totalForSourceBlock,
        options: input.options,
      });

      fragments.push({
        ordinal: nextOrdinal,
        blockType: piece.blockType,
        kind: piece.kind,
        text: piece.text,
        language: piece.language,
        level: piece.level,
        locator: sourceLocator.localizer,
        sourceLocator,
      });
      nextOrdinal += 1;
    }
  }

  const normalizedCharCount = countMeaningfulChars(
    fragments.map((fragment) => fragment.text).join(' '),
  );

  const effectiveMinChars =
    input.format === 'xlsx' ? Math.min(minNormalizedChars, 1) : minNormalizedChars;

  if (fragments.length === 0 || normalizedCharCount < effectiveMinChars) {
    const error = {
      code: 'NORMALIZATION_INSUFFICIENT_CONTENT' as const,
      message:
        fragments.length === 0
          ? 'Extracted blocks contained no normalizable content; no placeholder fragments were invented'
          : `Normalized content (${normalizedCharCount} characters) is below the minimum threshold of ${effectiveMinChars} characters and requires review`,
    };
    const checksum = computeNormalizationChecksum({
      format: input.format,
      status: 'insufficient_content',
      maxFragmentChars,
      minNormalizedChars,
      defaultLanguage: declaredDefaultLanguage,
      errorCode: error.code,
      sourceBlockCount: orderedBlocks.length,
      fragments: [],
    });

    return {
      status: 'insufficient_content',
      format: input.format,
      documentLanguage,
      normalizationChecksum: checksum,
      fragments: [],
      normalizedCharCount,
      sourceBlockCount: orderedBlocks.length,
      fragmentCount: 0,
      requiresReview: true,
      warnings,
      error,
    };
  }

  const normalizationChecksum = computeNormalizationChecksum({
    format: input.format,
    status: 'normalized',
    maxFragmentChars,
    minNormalizedChars,
    defaultLanguage: declaredDefaultLanguage,
    errorCode: null,
    sourceBlockCount: orderedBlocks.length,
    fragments,
  });

  return {
    status: 'normalized',
    format: input.format,
    documentLanguage,
    normalizationChecksum,
    fragments,
    normalizedCharCount,
    sourceBlockCount: orderedBlocks.length,
    fragmentCount: fragments.length,
    requiresReview: Boolean(input.upstreamRequiresReview),
    warnings,
    error: null,
  };
}

function extractTypedSegments(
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

  // Preserve explicit CODE blocks verbatim with indentation intact.
  if (block.blockType === 'CODE' || locatorKind === 'code') {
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
    block.blockType === 'FORMULA' ||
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
    block.blockType === 'TABLE' ||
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
  let cursor = 0;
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

function unwrapOptionalFence(text: string): {
  body: string;
  language: string | null;
} {
  const trimmed = text.trim();
  const match = /^```([a-zA-Z0-9_+#.-]*)[ \t]*\n([\s\S]*?)\n?```$/.exec(trimmed);
  if (match) {
    return {
      body: match[2] ?? '',
      language: normalizeCodeLanguageTag(match[1]) ?? null,
    };
  }
  return { body: text, language: null };
}

function unwrapDisplayMath(text: string): { body: string; isLatex: boolean } {
  const trimmed = text.trim();
  if (trimmed.startsWith('$$') && trimmed.endsWith('$$') && trimmed.length > 4) {
    return { body: trimmed.slice(2, -2), isLatex: true };
  }
  if (
    trimmed.startsWith('\\[') &&
    trimmed.endsWith('\\]') &&
    trimmed.length > 4
  ) {
    return { body: trimmed.slice(2, -2), isLatex: true };
  }
  const envMatch =
    /^\\begin\{(?:equation|align|gather)\*?\}([\s\S]+?)\\end\{(?:equation|align|gather)\*?\}$/.exec(
      trimmed,
    );
  if (envMatch) {
    return { body: envMatch[1] ?? '', isLatex: true };
  }
  return {
    body: text,
    isLatex: LATEX_COMMAND_PATTERN.test(trimmed),
  };
}

function looksLikeCodeBlock(raw: string): boolean {
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    return false;
  }

  if (isStructuredJson(trimmed)) {
    return true;
  }

  // Clear SQL statement
  if (
    /^\s*(?:SELECT|INSERT\s+INTO|UPDATE|DELETE\s+FROM|CREATE\s+TABLE|ALTER\s+TABLE|WITH)\b/i.test(
      trimmed,
    ) &&
    /\b(?:FROM|VALUES|SET|TABLE|WHERE|JOIN)\b/i.test(trimmed)
  ) {
    return true;
  }

  const lines = raw
    .split('\n')
    .map((line) => line.replace(/[ \t]+$/g, ''))
    .filter((line) => line.trim().length > 0);

  if (lines.length === 0) {
    return false;
  }

  // Strong single-line code statements
  if (lines.length === 1) {
    const line = lines[0]!.trim();
    if (
      /^(?:export\s+)?(?:async\s+)?(?:function\s+\w+\s*\(|class\s+\w+\s*(?:extends|implements|\{)|interface\s+\w+\s*\{|const\s+\w+\s*(?::[^=]+)?=\s*|let\s+\w+\s*(?::[^=]+)?=\s*|def\s+\w+\s*\([^)]*\)\s*:|import\s+\{?[\w*,\s]+\}?\s+from\s+['"]|from\s+[\w.]+\s+import\s+|#include\s*<[\w./]+>|public\s+static\s+void\s+main\s*\()/i.test(
        line,
      )
    ) {
      return true;
    }
    return false;
  }

  let codeLineHits = 0;
  let indentedLines = 0;
  let strongSyntaxHits = 0;

  for (const line of lines) {
    const trimmedLine = line.trim();
    if (/^(?: {2,}|\t+)/.test(line)) {
      indentedLines += 1;
    }

    const isStrongLine =
      /^(?:export\s+)?(?:async\s+)?(?:function|class|interface|type|const|let|var|def|elif|import|from|return|package|public|private|protected|struct|enum|fn|#include|SELECT|CREATE|INSERT|UPDATE|DELETE)\b/.test(
        trimmedLine,
      ) ||
      /(?:=>\s*\{|;\s*$|\{\s*$|^\}\s*(?:else|catch|finally)?|\w+\.\w+\([^)]*\)|console\.\w+\(|print\([^)]*\)|System\.out\.println\()/.test(
        trimmedLine,
      ) ||
      /^(?:if|for|while|switch|try|catch|except)\b.*(?::|\{)$/.test(
        trimmedLine,
      );

    if (isStrongLine) {
      codeLineHits += 1;
      if (
        /^(?:def\s+\w+\s*\(|function\s+\w+\s*\(|class\s+\w+|interface\s+\w+|const\s+\w+|let\s+\w+|import\s+|from\s+\w+\s+import|#include\s*<|return\b)/.test(
          trimmedLine,
        ) ||
        /[;{}]/.test(trimmedLine) ||
        /=>/.test(trimmedLine)
      ) {
        strongSyntaxHits += 1;
      }
    }
  }

  if (strongSyntaxHits >= 2 && codeLineHits >= Math.ceil(lines.length * 0.5)) {
    return true;
  }
  if (strongSyntaxHits >= 1 && indentedLines >= 1 && codeLineHits >= 2) {
    return true;
  }
  return false;
}

function looksLikeMathOrFormulaBlock(raw: string): boolean {
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    return false;
  }

  if (EXCEL_FORMULA_FUNCTION_PATTERN.test(trimmed)) {
    return true;
  }

  if (LATEX_COMMAND_PATTERN.test(trimmed)) {
    return true;
  }

  if (
    (trimmed.startsWith('$$') && trimmed.endsWith('$$')) ||
    (trimmed.startsWith('\\[') && trimmed.endsWith('\\]'))
  ) {
    return true;
  }

  // Compact mathematical equation without prose sentences
  const proseWords = trimmed.match(/[A-Za-zÁÉÍÓÚÜÑáéíóúüñ]{4,}/g) ?? [];
  const mathFunctions = new Set([
    'sin',
    'cos',
    'tan',
    'log',
    'sqrt',
    'lim',
    'sum',
    'max',
    'min',
    'exp',
    'mod',
    'det',
    'arcsin',
    'arccos',
    'arctan',
  ]);
  const nonMathWords = proseWords.filter(
    (word) => !mathFunctions.has(word.toLowerCase()),
  );

  if (nonMathWords.length > 3) {
    return false;
  }

  const hasMathSymbol = MATH_UNICODE_SYMBOL_PATTERN.test(trimmed);
  const hasEquationShape =
    /^(?:[a-zA-Z]\s*\([^)]+\)|[a-zA-Z0-9_^{}()[\]]+)\s*=\s*[-+a-zA-Z0-9_^{}()[\]*/.,\s∑∫√≤≥≠≈±∞∂∇πθαβγλμσω]+$/.test(
      trimmed,
    );
  const hasMathOperator = /[+\-*/^]|∑|∫|√|∂|lim|sin|cos|log/.test(trimmed);

  if (hasMathSymbol && (trimmed.includes('=') || hasMathOperator)) {
    return true;
  }
  if (hasEquationShape && hasMathOperator && trimmed.length <= 160) {
    return true;
  }
  return false;
}

function resolveSegmentLanguage(
  segment: TypedSegment,
  format: NormalizedSourceFormat,
  documentLanguage: string | null,
  declaredDefaultLanguage: string | null,
): string | null {
  if (segment.kind === 'code') {
    return segment.explicitLanguage ?? detectCodeLanguage(segment.text);
  }

  if (segment.kind === 'math') {
    return detectFormulaLanguage(segment.text, format, segment.explicitLanguage);
  }

  return (
    segment.explicitLanguage ??
    declaredDefaultLanguage ??
    detectNaturalLanguage(segment.text) ??
    documentLanguage ??
    null
  );
}

function detectCodeLanguage(code: string): string | null {
  const trimmed = code.trim();
  if (trimmed.length === 0) {
    return null;
  }

  if (isStructuredJson(trimmed)) {
    return 'json';
  }

  if (
    /^\s*(?:SELECT|INSERT\s+INTO|UPDATE|DELETE\s+FROM|CREATE\s+TABLE|ALTER\s+TABLE|WITH)\b/i.test(
      trimmed,
    ) &&
    /\b(?:FROM|VALUES|SET|TABLE|WHERE|JOIN)\b/i.test(trimmed)
  ) {
    return 'sql';
  }

  if (/^#!\/(?:usr\/bin\/env\s+)?(?:bash|sh|zsh)\b/.test(trimmed)) {
    return 'bash';
  }

  if (/<(?:!DOCTYPE\s+html|html|head|body|div|section|table)\b/i.test(trimmed)) {
    return 'html';
  }

  if (/#include\s*<iostream>|\bstd::/.test(trimmed)) {
    return 'cpp';
  }

  if (/#include\s*<[\w.]+\.h>|\bprintf\s*\(/.test(trimmed)) {
    return 'c';
  }

  if (
    /\bpublic\s+(?:class|interface|static\s+void\s+main)\b|\bSystem\.out\.println\b/.test(
      trimmed,
    )
  ) {
    return 'java';
  }

  if (
    /^\s*(?:def\s+\w+\s*\([^)]*\)\s*:|from\s+[\w.]+\s+import\s+|elif\s+.+:)/m.test(
      trimmed,
    ) ||
    (/\bdef\s+\w+\s*\(/.test(trimmed) && /:\s*$/m.test(trimmed))
  ) {
    return 'python';
  }

  if (
    /\b(?:interface|type)\s+[A-Z]\w*\s*(?:=|\{)|\b(?:readonly|implements|private|protected)\s+\w+|:\s*(?:string|number|boolean|unknown|void|Promise<)/.test(
      trimmed,
    )
  ) {
    return 'typescript';
  }

  if (
    /\b(?:const|let|var|function)\s+\w+|=>\s*\{|\bconsole\.\w+\(|\bexport\s+(?:default|const|function|class)\b|\bimport\s+\{[^}]+\}\s+from\b/.test(
      trimmed,
    )
  ) {
    return 'javascript';
  }

  return null;
}

function detectFormulaLanguage(
  text: string,
  format: NormalizedSourceFormat,
  explicitHint: string | null,
): string | null {
  if (explicitHint) {
    return explicitHint;
  }
  if (format === 'xlsx') {
    return 'excel';
  }
  if (LATEX_COMMAND_PATTERN.test(text)) {
    return 'latex';
  }
  if (EXCEL_FORMULA_FUNCTION_PATTERN.test(text.trim())) {
    return 'excel';
  }
  return null;
}

export function detectNaturalLanguage(text: string): string | null {
  const cleaned = text.trim();
  if (cleaned.length < 4) {
    return null;
  }

  let esScore = 0;
  let enScore = 0;

  if (/[áéíóúüñ¿¡ÁÉÍÓÚÜÑ]/.test(cleaned)) {
    esScore += 2;
  }

  const normalizedWords = cleaned
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .match(/[a-z]+/g);

  if (!normalizedWords || normalizedWords.length === 0) {
    return null;
  }

  for (const word of normalizedWords) {
    if (SPANISH_STOPWORDS.has(word)) {
      esScore += 1;
    }
    if (ENGLISH_STOPWORDS.has(word)) {
      enScore += 1;
    }
  }

  if (esScore >= 2 && esScore > enScore) {
    return 'es';
  }
  if (enScore >= 2 && enScore > esScore) {
    return 'en';
  }
  return null;
}

function parseMarkdownHeading(
  raw: string,
): { level: number; text: string } | null {
  const trimmed = raw.trim();
  if (trimmed.includes('\n')) {
    return null;
  }
  const match = /^(#{1,6})\s+(.+)$/.exec(trimmed);
  if (!match) {
    return null;
  }
  return {
    level: match[1]!.length,
    text: match[2]!,
  };
}

function inferHeadingLevel(
  text: string,
  explicitLevel: number | null,
  isFirstHeading: boolean,
): number {
  if (explicitLevel !== null) {
    return explicitLevel;
  }

  const trimmed = text.trim();

  // Hierarchical decimal numbering: "1.2.3 Tema" -> level 3
  const decimalMatch = /^(\d+(?:\.\d+){1,5})\.?\s+\S/.exec(trimmed);
  if (decimalMatch) {
    const depth = decimalMatch[1]!.split('.').length;
    return clampHeadingLevel(depth);
  }

  if (
    /^(?:cap[ií]tulo|chapter|unidad|unit|m[oó]dulo|module|parte|part)\s+[0-9IVX]+/i.test(
      trimmed,
    )
  ) {
    return 1;
  }

  if (
    /^(?:secci[oó]n|section|tema|subtema|anexo|ap[eé]ndice|appendix)\b/i.test(
      trimmed,
    )
  ) {
    return 2;
  }

  if (/^\d+\.\s+\S/.test(trimmed)) {
    return isFirstHeading ? 1 : 2;
  }

  if (isFirstHeading) {
    return 1;
  }

  return 2;
}

function parseHeadingLevel(value: unknown): number | null {
  if (
    typeof value === 'number' &&
    Number.isInteger(value) &&
    value >= 1 &&
    value <= 6
  ) {
    return value;
  }
  return null;
}

function clampHeadingLevel(level: number): number {
  if (level < 1) {
    return 1;
  }
  if (level > 6) {
    return 6;
  }
  return level;
}

function splitFragmentText(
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
  let currentLength = 0;

  const flush = () => {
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

  const cells = text.split(' | ');
  if (cells.length <= 1) {
    return splitByDelimiterOrHard(text, maxChars);
  }

  const chunks: string[] = [];
  let current: string[] = [];
  let currentLength = 0;

  const flush = () => {
    if (current.length > 0) {
      chunks.push(current.join(' | '));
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

    const separatorLen = current.length === 0 ? 0 : 3;
    if (currentLength + separatorLen + cell.length > maxChars && current.length > 0) {
      flush();
    }
    current.push(cell);
    currentLength += (current.length === 1 ? 0 : 3) + cell.length;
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
  let current = '';

  const flush = () => {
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
  let current = '';

  const flush = () => {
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
  let remaining = text.trim();

  while (remaining.length > maxChars) {
    let splitAt = remaining.lastIndexOf(' ', maxChars);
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
  let cursor = 0;
  while (cursor < line.length) {
    const slice = line.slice(cursor, cursor + maxChars);
    pieces.push(preserveIndent ? slice.replace(/[ \t]+$/g, '') : slice.trim());
    cursor += maxChars;
  }
  return pieces.filter((piece) => countMeaningfulChars(piece) > 0);
}

interface BuildLocatorParams {
  format: NormalizedSourceFormat;
  rawLocator: Record<string, unknown>;
  sourceBlockOrdinal: number;
  sourceBlockId: string | null;
  kind: NormalizedBlockKind;
  language: string | null;
  level: number | null;
  fragmentIndex: number;
  fragmentCount: number;
  options?: NormalizationOptions;
}

function buildNormalizedSourceLocator(
  params: BuildLocatorParams,
): NormalizedSourceLocator {
  const {
    format,
    rawLocator,
    sourceBlockOrdinal,
    sourceBlockId,
    kind,
    language,
    level,
    fragmentIndex,
    fragmentCount,
    options,
  } = params;

  const documentId =
    options?.documentId ??
    (typeof rawLocator.documentId === 'string' ? rawLocator.documentId : null);
  const subjectId =
    options?.subjectId ??
    (typeof rawLocator.subjectId === 'string'
      ? rawLocator.subjectId
      : undefined);
  const periodId =
    options?.periodId ??
    (typeof rawLocator.periodId === 'string' ? rawLocator.periodId : undefined);

  if (format === 'pdf') {
    const page =
      typeof rawLocator.page === 'number' &&
      Number.isInteger(rawLocator.page) &&
      rawLocator.page > 0
        ? rawLocator.page
        : 1;
    const pageCount =
      typeof rawLocator.pageCount === 'number' &&
      Number.isInteger(rawLocator.pageCount) &&
      rawLocator.pageCount > 0
        ? rawLocator.pageCount
        : null;
    const blockIndexOnPage =
      typeof rawLocator.blockIndexOnPage === 'number' &&
      Number.isInteger(rawLocator.blockIndexOnPage) &&
      rawLocator.blockIndexOnPage > 0
        ? rawLocator.blockIndexOnPage
        : sourceBlockOrdinal + 1;
    const heading =
      typeof rawLocator.heading === 'string' &&
      rawLocator.heading.trim().length > 0
        ? rawLocator.heading.trim()
        : null;

    const baseLocalizer =
      typeof rawLocator.localizer === 'string' &&
      rawLocator.localizer.trim().length > 0
        ? stripFragmentSuffix(rawLocator.localizer.trim())
        : `page:${page}#block:${blockIndexOnPage}`;
    const localizer =
      fragmentCount > 1
        ? `${baseLocalizer}#fragment:${fragmentIndex}`
        : baseLocalizer;

    const baseLocator =
      typeof rawLocator.locator === 'string' &&
      rawLocator.locator.trim().length > 0
        ? stripHumanFragmentSuffix(rawLocator.locator.trim())
        : `page ${page}, block ${blockIndexOnPage}`;
    const locator =
      fragmentCount > 1
        ? `${baseLocator}, fragment ${fragmentIndex}/${fragmentCount}`
        : baseLocator;

    const pdfLocator: NormalizedPdfSourceLocator = {
      normalized: true,
      schemaVersion: NORMALIZATION_SCHEMA_VERSION,
      format: 'pdf',
      page,
      pageCount,
      blockIndexOnPage,
      heading,
      kind,
      language,
      level,
      localizer,
      locator,
      sourceBlockOrdinal,
      ...(sourceBlockId ? { sourceBlockId } : {}),
      fragmentIndex,
      fragmentCount,
      documentId,
      ...(subjectId ? { subjectId } : {}),
      ...(periodId ? { periodId } : {}),
    };
    return pdfLocator;
  }

  const sheetName =
    typeof rawLocator.sheetName === 'string' &&
    rawLocator.sheetName.trim().length > 0
      ? rawLocator.sheetName.trim()
      : 'Sheet1';
  const sheetIndex =
    typeof rawLocator.sheetIndex === 'number' &&
    Number.isInteger(rawLocator.sheetIndex)
      ? rawLocator.sheetIndex
      : null;
  const sheetCount =
    typeof rawLocator.sheetCount === 'number' &&
    Number.isInteger(rawLocator.sheetCount)
      ? rawLocator.sheetCount
      : null;
  const row =
    typeof rawLocator.row === 'number' && Number.isInteger(rawLocator.row)
      ? rawLocator.row
      : null;
  const rowStart =
    typeof rawLocator.rowStart === 'number' &&
    Number.isInteger(rawLocator.rowStart)
      ? rawLocator.rowStart
      : row;
  const rowEnd =
    typeof rawLocator.rowEnd === 'number' && Number.isInteger(rawLocator.rowEnd)
      ? rawLocator.rowEnd
      : row;
  const columnStart =
    typeof rawLocator.columnStart === 'string' ? rawLocator.columnStart : null;
  const columnEnd =
    typeof rawLocator.columnEnd === 'string' ? rawLocator.columnEnd : null;
  const cell = typeof rawLocator.cell === 'string' ? rawLocator.cell : null;
  const cells = Array.isArray(rawLocator.cells)
    ? rawLocator.cells.filter((entry): entry is string => typeof entry === 'string')
    : cell
      ? [cell]
      : [];
  const range =
    typeof rawLocator.range === 'string' && rawLocator.range.trim().length > 0
      ? rawLocator.range.trim()
      : cell;
  const sheetRange =
    typeof rawLocator.sheetRange === 'string' &&
    rawLocator.sheetRange.trim().length > 0
      ? rawLocator.sheetRange.trim()
      : range
        ? formatSheetRangeRef(sheetName, range)
        : null;

  const baseLocalizer =
    typeof rawLocator.localizer === 'string' &&
    rawLocator.localizer.trim().length > 0
      ? stripFragmentSuffix(rawLocator.localizer.trim())
      : sheetRange
        ? `sheet:${sheetRange}`
        : `sheet:${sheetName}#block:${sourceBlockOrdinal + 1}`;
  const localizer =
    fragmentCount > 1
      ? `${baseLocalizer}#fragment:${fragmentIndex}`
      : baseLocalizer;

  const baseLocator =
    typeof rawLocator.locator === 'string' &&
    rawLocator.locator.trim().length > 0
      ? stripHumanFragmentSuffix(rawLocator.locator.trim())
      : cell
        ? `sheet "${sheetName}", cell ${cell}`
        : range
          ? `sheet "${sheetName}", range ${range}`
          : `sheet "${sheetName}"`;
  const locator =
    fragmentCount > 1
      ? `${baseLocator}, fragment ${fragmentIndex}/${fragmentCount}`
      : baseLocator;

  const formulaPolicy =
    rawLocator.formulaPolicy === 'stored_value_no_recalculation'
      ? ('stored_value_no_recalculation' as XlsxFormulaPolicy)
      : undefined;
  const hasCachedValue =
    typeof rawLocator.hasCachedValue === 'boolean'
      ? rawLocator.hasCachedValue
      : undefined;
  const recalculated =
    rawLocator.recalculated === false ? (false as const) : undefined;
  const flaggedFormula =
    typeof rawLocator.flaggedFormula === 'boolean'
      ? rawLocator.flaggedFormula
      : undefined;

  const xlsxLocator: NormalizedXlsxSourceLocator = {
    normalized: true,
    schemaVersion: NORMALIZATION_SCHEMA_VERSION,
    format: 'xlsx',
    sheetName,
    sheetIndex,
    sheetCount,
    row,
    rowStart,
    rowEnd,
    columnStart,
    columnEnd,
    cell,
    cells,
    range,
    sheetRange,
    kind,
    language,
    level,
    localizer,
    locator,
    sourceBlockOrdinal,
    ...(sourceBlockId ? { sourceBlockId } : {}),
    fragmentIndex,
    fragmentCount,
    ...(formulaPolicy !== undefined ? { formulaPolicy } : {}),
    ...(hasCachedValue !== undefined ? { hasCachedValue } : {}),
    ...(recalculated !== undefined ? { recalculated } : {}),
    ...(flaggedFormula !== undefined ? { flaggedFormula } : {}),
    documentId,
    ...(subjectId ? { subjectId } : {}),
    ...(periodId ? { periodId } : {}),
  };

  return xlsxLocator;
}

function formatSheetRangeRef(sheetName: string, range: string): string {
  if (/^[A-Za-z0-9_]+$/.test(sheetName)) {
    return `${sheetName}!${range}`;
  }
  return `'${sheetName.replace(/'/g, "''")}'!${range}`;
}

function stripFragmentSuffix(localizer: string): string {
  return localizer.replace(/#fragment:\d+$/i, '');
}

function stripHumanFragmentSuffix(locator: string): string {
  return locator.replace(/,\s*fragment\s+\d+\/\d+$/i, '');
}

function normalizeLineEndingsAndControlChars(text: string): string {
  const normalizedNewlines = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  let output = '';
  for (let i = 0; i < normalizedNewlines.length; i += 1) {
    const code = normalizedNewlines.charCodeAt(i);
    if (
      code === 0x09 ||
      code === 0x0a ||
      (code >= 0x20 && code !== 0x7f)
    ) {
      output += normalizedNewlines[i]!;
    }
  }
  return output;
}

function normalizeCodeText(text: string): string {
  const lines = normalizeLineEndingsAndControlChars(text)
    .split('\n')
    .map((line) => line.replace(/[ \t]+$/g, ''));

  let start = 0;
  while (start < lines.length && lines[start]!.trim().length === 0) {
    start += 1;
  }
  let end = lines.length - 1;
  while (end >= start && lines[end]!.trim().length === 0) {
    end -= 1;
  }

  const trimmedLines = lines.slice(start, end + 1);
  const collapsed: string[] = [];
  let consecutiveBlanks = 0;
  for (const line of trimmedLines) {
    if (line.trim().length === 0) {
      consecutiveBlanks += 1;
      if (consecutiveBlanks <= 1) {
        collapsed.push('');
      }
    } else {
      consecutiveBlanks = 0;
      collapsed.push(line);
    }
  }

  return collapsed.join('\n');
}

function normalizeFormulaText(text: string): string {
  const cleaned = normalizeCodeText(text);
  if (!cleaned.includes('\n')) {
    return cleaned.trim();
  }
  return cleaned;
}

function normalizeTableText(text: string): string {
  const cleaned = normalizeCodeText(text);
  if (!cleaned.includes('\n')) {
    return cleaned.trim();
  }
  return cleaned;
}

function normalizeHeadingText(text: string): string {
  return normalizeLineEndingsAndControlChars(text)
    .replace(/^#{1,6}\s+/, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizeParagraphText(text: string): string {
  const rawLines = normalizeLineEndingsAndControlChars(text)
    .split('\n')
    .map((line) => line.replace(/[ \t]+$/g, ''));

  let start = 0;
  while (start < rawLines.length && rawLines[start]!.trim().length === 0) {
    start += 1;
  }
  let end = rawLines.length - 1;
  while (end >= start && rawLines[end]!.trim().length === 0) {
    end -= 1;
  }

  const slice = rawLines.slice(start, end + 1);
  if (slice.length === 0) {
    return '';
  }

  if (slice.length === 1) {
    return slice[0]!.replace(/[ \t]+/g, ' ').trim();
  }

  const normalizedLines: string[] = [];
  let consecutiveBlanks = 0;

  for (const line of slice) {
    if (line.trim().length === 0) {
      consecutiveBlanks += 1;
      if (consecutiveBlanks <= 1) {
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

  return normalizedLines.join('\n');
}

function normalizeCodeLanguageTag(raw?: string | null): string | null {
  if (!raw) {
    return null;
  }
  const lowered = raw.trim().toLowerCase();
  if (lowered.length === 0) {
    return null;
  }
  return CODE_LANGUAGE_ALIASES[lowered] ?? lowered;
}

function normalizeLanguageTag(raw?: string | null): string | null {
  if (!raw) {
    return null;
  }
  const lowered = raw.trim().toLowerCase();
  if (lowered.length === 0) {
    return null;
  }
  return CODE_LANGUAGE_ALIASES[lowered] ?? lowered;
}

function isStructuredJson(text: string): boolean {
  if (
    !(
      (text.startsWith('{') && text.endsWith('}')) ||
      (text.startsWith('[') && text.endsWith(']'))
    )
  ) {
    return false;
  }
  try {
    const parsed: unknown = JSON.parse(text);
    return typeof parsed === 'object' && parsed !== null;
  } catch {
    return false;
  }
}

export function countMeaningfulChars(text: string): number {
  return text.replace(/\s+/g, '').length;
}

function computeNormalizationChecksum(payload: {
  format: NormalizedSourceFormat;
  status: 'normalized' | 'insufficient_content' | 'failed';
  maxFragmentChars: number;
  minNormalizedChars: number;
  defaultLanguage: string | null;
  errorCode: ContentNormalizationErrorCode | null;
  sourceBlockCount: number;
  fragments: NormalizedFragment[];
}): string {
  const canonical = {
    schemaVersion: NORMALIZATION_SCHEMA_VERSION,
    format: payload.format,
    status: payload.status,
    options: {
      maxFragmentChars: payload.maxFragmentChars,
      minNormalizedChars: payload.minNormalizedChars,
      defaultLanguage: payload.defaultLanguage,
    },
    errorCode: payload.errorCode,
    sourceBlockCount: payload.sourceBlockCount,
    fragments: payload.fragments.map((fragment) => ({
      ordinal: fragment.ordinal,
      blockType: fragment.blockType,
      kind: fragment.kind,
      text: fragment.text,
      language: fragment.language,
      level: fragment.level,
      localizer: fragment.locator,
    })),
  };

  return createHash('sha256')
    .update(JSON.stringify(canonical))
    .digest('hex');
}

function asRecord(value: unknown): Record<string, unknown> {
  if (typeof value === 'object' && value !== null && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }
  return {};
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
