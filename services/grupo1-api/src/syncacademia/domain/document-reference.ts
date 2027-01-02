import {
  SAFE_DOCUMENT_ID_PATTERN,
  UNSAFE_DOCUMENT_SCHEME_PATTERN,
  UNSAFE_DOCUMENT_TOKENS,
} from '../syncacademia.constants.js';

const WHITESPACE_PATTERN = /\s/;

/**
 * Determines whether a document reference is empty, contains whitespace,
 * attempts path traversal, or embeds an arbitrary URL or scheme.
 */
export function isArbitraryUrlOrUnsafeReference(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed) {
    return true;
  }

  const hasUnsafeScheme = UNSAFE_DOCUMENT_SCHEME_PATTERN.test(trimmed);
  const hasUnsafeToken = UNSAFE_DOCUMENT_TOKENS.some((token) =>
    trimmed.includes(token),
  );
  const hasWhitespace = WHITESPACE_PATTERN.test(trimmed);

  if (hasUnsafeScheme || hasUnsafeToken || hasWhitespace) {
    return true;
  }

  return !SAFE_DOCUMENT_ID_PATTERN.test(trimmed);
}
