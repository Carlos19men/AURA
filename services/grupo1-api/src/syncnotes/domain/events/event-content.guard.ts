import { SyncnotesDomainEventValidationError } from '../domain-events.types.js';
import {
  ASCII_CONTROL_CHAR_LIMIT,
  ASCII_DEL_CHAR_CODE,
  DOMAIN_EVENT_ERROR_MESSAGES,
  DomainEventErrorCode,
  MAX_EVENT_IDENTIFIER_LENGTH,
  PROHIBITED_CONTENT_PATTERNS,
  WHITESPACE_REGEX,
} from './events.constants.js';

/**
 * Checks whether an arbitrary value contains binary bytes, sensitive tokens,
 * credentials, or unsafe multiline/control content prohibited in domain events.
 */
export function containsProhibitedEventContent(value: unknown): boolean {
  if (value === null || value === undefined) {
    return false;
  }

  if (Buffer.isBuffer(value) || value instanceof Uint8Array) {
    return true;
  }

  if (typeof value === 'string') {
    return (
      hasControlCharacters(value) || containsProhibitedStringContent(value)
    );
  }

  if (Array.isArray(value)) {
    return value.some((item) => containsProhibitedEventContent(item));
  }

  if (typeof value === 'object') {
    for (const [key, entry] of Object.entries(
      value as Record<string, unknown>,
    )) {
      if (containsProhibitedStringContent(key)) {
        return true;
      }
      if (containsProhibitedEventContent(entry)) {
        return true;
      }
    }
  }

  return false;
}

/**
 * Validates that a required event field is a safe, non-empty identifier string.
 */
export function validateRequiredIdentifierField(
  raw: unknown,
  fieldName: string,
): string {
  if (Buffer.isBuffer(raw) || raw instanceof Uint8Array) {
    throw new SyncnotesDomainEventValidationError(
      DomainEventErrorCode.PROHIBITED_EVENT_CONTENT,
      DOMAIN_EVENT_ERROR_MESSAGES.binaryContentInField(fieldName),
    );
  }

  if (typeof raw !== 'string') {
    throw new SyncnotesDomainEventValidationError(
      DomainEventErrorCode.INVALID_EVENT_ENVELOPE,
      DOMAIN_EVENT_ERROR_MESSAGES.nonEmptyStringField(fieldName),
    );
  }

  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    throw new SyncnotesDomainEventValidationError(
      DomainEventErrorCode.INVALID_EVENT_ENVELOPE,
      DOMAIN_EVENT_ERROR_MESSAGES.nonEmptyStringField(fieldName),
    );
  }

  assertSafeIdentifierValue(trimmed, fieldName);

  return trimmed;
}

/**
 * Validates an event identifier field that may explicitly be `null`.
 */
export function validateNullableIdentifierField(
  raw: unknown,
  fieldName: string,
): string | null {
  if (raw === null) {
    return null;
  }
  return validateRequiredIdentifierField(raw, fieldName);
}

/**
 * Returns `true` when the string is a bounded, whitespace- and control-free identifier.
 */
export function isSafeIdentifierString(value: string): boolean {
  return (
    value.length > 0 &&
    value.length <= MAX_EVENT_IDENTIFIER_LENGTH &&
    !hasControlCharacters(value) &&
    !WHITESPACE_REGEX.test(value)
  );
}

/**
 * Returns `true` when the string matches any prohibited sensitive or binary pattern.
 */
export function containsProhibitedStringContent(value: string): boolean {
  return findProhibitedPattern(value) !== null;
}

/**
 * Returns the reason for the first matching prohibited content rule, or `null`.
 */
export function findProhibitedPattern(value: string): string | null {
  for (const rule of PROHIBITED_CONTENT_PATTERNS) {
    if (rule.pattern.test(value)) {
      return rule.reason;
    }
  }
  return null;
}

/**
 * Returns `true` when the string contains ASCII control characters or DEL.
 */
export function hasControlCharacters(value: string): boolean {
  for (let i: number = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code < ASCII_CONTROL_CHAR_LIMIT || code === ASCII_DEL_CHAR_CODE) {
      return true;
    }
  }
  return false;
}

/**
 * Type guard verifying that a value is a non-null, non-array, non-binary object.
 */
export function isPlainObject(
  value: unknown,
): value is Record<string, unknown> {
  return (
    typeof value === 'object' &&
    value !== null &&
    !Array.isArray(value) &&
    !Buffer.isBuffer(value) &&
    !(value instanceof Uint8Array)
  );
}

function assertSafeIdentifierValue(trimmed: string, fieldName: string): void {
  if (hasControlCharacters(trimmed)) {
    throw new SyncnotesDomainEventValidationError(
      DomainEventErrorCode.PROHIBITED_EVENT_CONTENT,
      DOMAIN_EVENT_ERROR_MESSAGES.controlCharsInField(fieldName),
    );
  }

  if (trimmed.length > MAX_EVENT_IDENTIFIER_LENGTH) {
    throw new SyncnotesDomainEventValidationError(
      DomainEventErrorCode.PROHIBITED_EVENT_CONTENT,
      DOMAIN_EVENT_ERROR_MESSAGES.maxLengthExceededInField(fieldName),
    );
  }

  const matchedRule = findProhibitedPattern(trimmed);
  if (matchedRule) {
    throw new SyncnotesDomainEventValidationError(
      DomainEventErrorCode.PROHIBITED_EVENT_CONTENT,
      DOMAIN_EVENT_ERROR_MESSAGES.prohibitedContentInField(
        fieldName,
        matchedRule,
      ),
    );
  }

  if (WHITESPACE_REGEX.test(trimmed)) {
    throw new SyncnotesDomainEventValidationError(
      DomainEventErrorCode.PROHIBITED_EVENT_CONTENT,
      DOMAIN_EVENT_ERROR_MESSAGES.whitespaceInField(fieldName),
    );
  }
}
