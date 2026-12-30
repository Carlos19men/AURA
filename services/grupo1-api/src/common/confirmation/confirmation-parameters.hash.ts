import { createHash } from 'node:crypto';
import { CONFIRMATION_PARAMETERS_VERSION_V1 } from './confirmation.constants.js';

function canonicalizeValue(value: unknown): unknown {
  if (
    value === null ||
    typeof value === 'string' ||
    typeof value === 'boolean'
  ) {
    return value;
  }

  if (typeof value === 'number') {
    if (!Number.isFinite(value)) {
      throw new Error('Non-finite numbers cannot be canonicalized.');
    }
    return value;
  }

  if (Array.isArray(value)) {
    return value.map((item) => canonicalizeValue(item));
  }

  if (typeof value === 'object') {
    const record = value as Record<string, unknown>;
    const sorted: Record<string, unknown> = {};
    const keys = Object.keys(record).sort((a, b) => a.localeCompare(b));
    for (const key of keys) {
      const entry = record[key];
      if (entry !== undefined) {
        sorted[key] = canonicalizeValue(entry);
      }
    }
    return sorted;
  }

  throw new Error('Unsupported value type in confirmation parameters.');
}

/**
 * Serializes action parameters identically to `chat-api` with sorted keys and
 * omitted `undefined` properties.
 */
export function canonicalizeConfirmationParameters(
  parameters: Record<string, unknown>,
): string {
  return JSON.stringify(canonicalizeValue(parameters));
}

/**
 * Computes the SHA-256 hex digest binding a confirmation code to exact action
 * parameters and schema version (matching `chat-api`).
 */
export function computeConfirmationParametersHash(
  parameters: Record<string, unknown>,
  version: string = CONFIRMATION_PARAMETERS_VERSION_V1,
): string {
  const canonicalJson = canonicalizeConfirmationParameters(parameters);
  return createHash('sha256')
    .update(`${version}\n${canonicalJson}`, 'utf8')
    .digest('hex');
}
