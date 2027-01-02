import {
  EXCEL_FORMULA_FUNCTION_PATTERN,
  LATEX_COMMAND_PATTERN,
  MATH_FUNCTION_WORDS,
  MATH_UNICODE_SYMBOL_PATTERN,
  NORMALIZER_LIMITS,
} from './normalizer.constants.js';
import {
  isStructuredJson,
  normalizeCodeLanguageTag,
} from './text-cleaning.js';

/** Unwrap an optional Markdown fenced code block and return body + language tag. */
export function unwrapOptionalFence(text: string): {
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

/** Unwrap display math delimiters ($$, \[...\], or LaTeX environments). */
export function unwrapDisplayMath(text: string): {
  body: string;
  isLatex: boolean;
} {
  const trimmed = text.trim();
  const minLen = NORMALIZER_LIMITS.MIN_DISPLAY_MATH_DELIMITED_LENGTH;
  if (trimmed.startsWith('$$') && trimmed.endsWith('$$') && trimmed.length > minLen) {
    return { body: trimmed.slice(2, -2), isLatex: true };
  }
  if (
    trimmed.startsWith('\\[') &&
    trimmed.endsWith('\\]') &&
    trimmed.length > minLen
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

/** Return true when raw text appears to be an unfenced code block. */
export function looksLikeCodeBlock(raw: string): boolean {
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    return false;
  }

  if (isStructuredJson(trimmed) || isSqlStatement(trimmed)) {
    return true;
  }

  const lines = raw
    .split('\n')
    .map((line) => line.replace(/[ \t]+$/g, ''))
    .filter((line) => line.trim().length > 0);

  if (lines.length === 0) {
    return false;
  }

  if (lines.length === 1) {
    return isSingleLineCodeStatement(lines[0]!.trim());
  }

  return hasMultiLineCodeSignals(lines);
}

/** Return true when raw text appears to be a formula or math expression. */
export function looksLikeMathOrFormulaBlock(raw: string): boolean {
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
  const nonMathWords = proseWords.filter(
    (word) => !MATH_FUNCTION_WORDS.has(word.toLowerCase()),
  );

  if (nonMathWords.length > NORMALIZER_LIMITS.MAX_NON_MATH_WORDS) {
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
  if (
    hasEquationShape &&
    hasMathOperator &&
    trimmed.length <= NORMALIZER_LIMITS.MAX_EQUATION_LENGTH
  ) {
    return true;
  }
  return false;
}

/** Parse a single-line Markdown heading (# .. ######). */
export function parseMarkdownHeading(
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

/** Infer heading level (1..6) from explicit metadata or numbering patterns. */
export function inferHeadingLevel(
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

/** Validate and return an integer heading level in [1, 6]. */
export function parseHeadingLevel(value: unknown): number | null {
  if (
    typeof value === 'number' &&
    Number.isInteger(value) &&
    value >= NORMALIZER_LIMITS.MIN_HEADING_LEVEL &&
    value <= NORMALIZER_LIMITS.MAX_HEADING_LEVEL
  ) {
    return value;
  }
  return null;
}

function clampHeadingLevel(level: number): number {
  if (level < NORMALIZER_LIMITS.MIN_HEADING_LEVEL) {
    return NORMALIZER_LIMITS.MIN_HEADING_LEVEL;
  }
  if (level > NORMALIZER_LIMITS.MAX_HEADING_LEVEL) {
    return NORMALIZER_LIMITS.MAX_HEADING_LEVEL;
  }
  return level;
}

function isSqlStatement(trimmed: string): boolean {
  return (
    /^\s*(?:SELECT|INSERT\s+INTO|UPDATE|DELETE\s+FROM|CREATE\s+TABLE|ALTER\s+TABLE|WITH)\b/i.test(
      trimmed,
    ) && /\b(?:FROM|VALUES|SET|TABLE|WHERE|JOIN)\b/i.test(trimmed)
  );
}

function isSingleLineCodeStatement(line: string): boolean {
  return /^(?:export\s+)?(?:async\s+)?(?:function\s+\w+\s*\(|class\s+\w+\s*(?:extends|implements|\{)|interface\s+\w+\s*\{|const\s+\w+\s*(?::[^=]+)?=\s*|let\s+\w+\s*(?::[^=]+)?=\s*|def\s+\w+\s*\([^)]*\)\s*:|import\s+\{?[\w*,\s]+\}?\s+from\s+['"]|from\s+[\w.]+\s+import\s+|#include\s*<[\w./]+>|public\s+static\s+void\s+main\s*\()/i.test(
    line,
  );
}

function hasMultiLineCodeSignals(lines: string[]): boolean {
  let codeLineHits: number = 0;
  let indentedLines: number = 0;
  let strongSyntaxHits: number = 0;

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

  const requiredLineHits = Math.ceil(
    lines.length * NORMALIZER_LIMITS.CODE_LINE_HIT_RATIO,
  );
  if (
    strongSyntaxHits >= NORMALIZER_LIMITS.MIN_STRONG_SYNTAX_HITS &&
    codeLineHits >= requiredLineHits
  ) {
    return true;
  }
  if (
    strongSyntaxHits >= 1 &&
    indentedLines >= 1 &&
    codeLineHits >= NORMALIZER_LIMITS.MIN_CODE_LINE_HITS_WITH_INDENT
  ) {
    return true;
  }
  return false;
}
