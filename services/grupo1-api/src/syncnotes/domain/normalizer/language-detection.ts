import type {
  NormalizedBlockKind,
  NormalizedSourceFormat,
} from '../content-normalization.types.js';
import {
  ENGLISH_STOPWORDS,
  EXCEL_FORMULA_FUNCTION_PATTERN,
  LATEX_COMMAND_PATTERN,
  NORMALIZER_LIMITS,
  SPANISH_STOPWORDS,
} from './normalizer.constants.js';
import { isStructuredJson } from './text-cleaning.js';

interface SegmentLanguageInput {
  kind: NormalizedBlockKind;
  text: string;
  explicitLanguage: string | null;
}

/** Resolve the effective language tag for a normalized segment. */
export function resolveSegmentLanguage(
  segment: SegmentLanguageInput,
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

/** Detect the programming language of a code snippet using heuristics. */
export function detectCodeLanguage(code: string): string | null {
  const trimmed = code.trim();
  if (trimmed.length === 0) {
    return null;
  }

  if (isStructuredJson(trimmed)) {
    return 'json';
  }

  const sqlStart =
    /^\s*(?:SELECT|INSERT\s+INTO|UPDATE|DELETE\s+FROM|CREATE\s+TABLE|ALTER\s+TABLE|WITH)\b/i;
  const sqlClause = /\b(?:FROM|VALUES|SET|TABLE|WHERE|JOIN)\b/i;
  if (sqlStart.test(trimmed) && sqlClause.test(trimmed)) {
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

/** Detect the formula language ('excel' or 'latex') for a math segment. */
export function detectFormulaLanguage(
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

/** Detect whether natural-language text is Spanish ('es') or English ('en'). */
export function detectNaturalLanguage(text: string): string | null {
  const cleaned = text.trim();
  if (cleaned.length < NORMALIZER_LIMITS.MIN_LANGUAGE_DETECTION_CHARS) {
    return null;
  }

  let esScore: number = 0;
  let enScore: number = 0;

  if (/[áéíóúüñ¿¡ÁÉÍÓÚÜÑ]/.test(cleaned)) {
    esScore += NORMALIZER_LIMITS.SPANISH_ACCENT_BONUS;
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

  if (esScore >= NORMALIZER_LIMITS.MIN_LANGUAGE_SCORE && esScore > enScore) {
    return 'es';
  }
  if (enScore >= NORMALIZER_LIMITS.MIN_LANGUAGE_SCORE && enScore > esScore) {
    return 'en';
  }
  return null;
}
