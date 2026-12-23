import { STOPWORDS } from './consultation.constants.js';

/** Normalizes text by stripping diacritics and converting to lowercase. */
export function normalizeConsultationText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

/** Tokenizes already-normalized text into alphanumeric/underscore tokens. */
export function tokenizeNormalizedText(normalized: string): string[] {
  const matches = normalized.match(/[a-z0-9_]+/g);
  return matches ? matches : [];
}

/** Extracts deduplicated meaningful query terms, excluding stopwords. */
export function extractMeaningfulTerms(question: string): string[] {
  const normalized = normalizeConsultationText(question);
  const allTokens = tokenizeNormalizedText(normalized);
  if (allTokens.length === 0) {
    return [];
  }

  const filtered: string[] = [];
  const seen = new Set<string>();
  for (const token of allTokens) {
    if (token.length < 2) {
      continue;
    }
    if (STOPWORDS.has(token)) {
      continue;
    }
    if (!seen.has(token)) {
      seen.add(token);
      filtered.push(token);
    }
  }

  if (filtered.length > 0) {
    return filtered;
  }

  // Fallback for 1-character explicit symbol/variable queries (e.g. "x" or "2")
  // when there are no longer non-stopword tokens and no multi-char stopwords.
  const hasMultiCharStopword = allTokens.some(
    (token) => token.length >= 2 && STOPWORDS.has(token),
  );
  if (hasMultiCharStopword) {
    return [];
  }

  const singleCharTerms: string[] = [];
  for (const token of allTokens) {
    if (token.length === 1 && !STOPWORDS.has(token) && !seen.has(token)) {
      seen.add(token);
      singleCharTerms.push(token);
    }
  }
  return singleCharTerms;
}

/** Builds contiguous two-term phrases from ordered query terms. */
export function buildContiguousPhrases(queryTerms: readonly string[]): string[] {
  const phrases: string[] = [];
  for (let i = 0; i < queryTerms.length - 1; i += 1) {
    phrases.push(`${queryTerms[i]} ${queryTerms[i + 1]}`);
  }
  return phrases;
}

/** Extracts literal spreadsheet formulas and cell ranges from a question. */
export function extractLiteralExpressions(question: string): string[] {
  const normalized = normalizeConsultationText(question);
  const results = new Set<string>();

  // Excel formulas like =sum(b3:c3) or cell ranges like a3:d3
  const formulaMatches = normalized.match(/=[a-z0-9_]+\([^)]*\)/g);
  if (formulaMatches) {
    for (const match of formulaMatches) {
      results.add(match);
    }
  }

  const rangeMatches = normalized.match(/\b[a-z]{1,3}\d+:[a-z]{1,3}\d+\b/g);
  if (rangeMatches) {
    for (const match of rangeMatches) {
      results.add(match);
    }
  }

  return [...results];
}

/** Returns value as a plain object record when it is not null or an array. */
export function asPlainRecord(
  value: unknown,
): Record<string, unknown> | null {
  if (typeof value === 'object' && value !== null && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }
  return null;
}
