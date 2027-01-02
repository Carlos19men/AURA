import {
  CANVAS_CONNECTION_STATUSES,
  CANVAS_TOKEN_MAX_LENGTH,
  FORBIDDEN_INPUT_KEYS,
} from '../g1-catalog.constants.js';
import type {
  G1OperationInput,
  G1ValidationResult,
  ValidatedG1HttpInput,
} from './g1-operation.types.js';

const ALLOWED_CONNECT_BODY_KEYS = ['token'] as const;
const ISO_DATE_TIME_PATTERN =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,9})?)?(?:Z|[+-]\d{2}:\d{2})$/;

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isValidIsoDateTime(value: unknown): value is string {
  if (typeof value !== 'string') {
    return false;
  }
  const trimmed = value.trim();
  return ISO_DATE_TIME_PATTERN.test(trimmed) && !Number.isNaN(Date.parse(trimmed));
}

function collectDisallowedKeys(
  record: Record<string, unknown> | undefined,
  allowedKeys: readonly string[],
  section: string,
): string[] {
  if (!record) {
    return [];
  }
  const errors: string[] = [];
  const allowed = new Set(allowedKeys);
  const forbidden = new Set<string>(FORBIDDEN_INPUT_KEYS);

  for (const key of Object.keys(record)) {
    if (forbidden.has(key) || key === 'userId') {
      errors.push(`${section}.${key} is strictly forbidden.`);
    } else if (!allowed.has(key)) {
      errors.push(`${section}.${key} is not an allowed argument.`);
    }
  }
  return errors;
}

function isNullableString(value: unknown): value is string | null {
  return value === null || typeof value === 'string';
}

function isNonNegativeInteger(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0;
}

function validateCanvasStatusData(
  data: Record<string, unknown>,
  errors: string[],
): void {
  if (
    typeof data.status !== 'string' ||
    !(CANVAS_CONNECTION_STATUSES as readonly string[]).includes(data.status)
  ) {
    errors.push(
      `output.data.status must be one of: ${CANVAS_CONNECTION_STATUSES.join(', ')}.`,
    );
  }
  if (!isNullableString(data.canvasUserId)) {
    errors.push('output.data.canvasUserId must be a string or null.');
  }
  if (!isNullableString(data.canvasUserName)) {
    errors.push('output.data.canvasUserName must be a string or null.');
  }
  if (data.lastSyncedAt !== null && !isValidIsoDateTime(data.lastSyncedAt)) {
    errors.push('output.data.lastSyncedAt must be an ISO-8601 date-time string or null.');
  }
  if (!isNullableString(data.lastSyncError)) {
    errors.push('output.data.lastSyncError must be a string or null.');
  }
  if ('token' in data) {
    errors.push('output.data.token must never be returned.');
  }
}

/** Validates empty input for Canvas status, disconnect, and sync operations. */
export function validateCanvasEmptyInput(
  input: G1OperationInput,
): G1ValidationResult<ValidatedG1HttpInput> {
  const errors: string[] = [
    ...collectDisallowedKeys(input.pathParams, [], 'pathParams'),
    ...collectDisallowedKeys(input.query, [], 'query'),
    ...collectDisallowedKeys(input.body, [], 'body'),
  ];

  if (errors.length > 0) {
    return { ok: false, errors };
  }

  return { ok: true, value: { pathParams: {}, query: {} } };
}

/** Validates input for connecting a student Canvas personal access token. */
export function validateCanvasConnectInput(
  input: G1OperationInput,
): G1ValidationResult<ValidatedG1HttpInput> {
  const errors: string[] = [
    ...collectDisallowedKeys(input.pathParams, [], 'pathParams'),
    ...collectDisallowedKeys(input.query, [], 'query'),
    ...collectDisallowedKeys(input.body, ALLOWED_CONNECT_BODY_KEYS, 'body'),
  ];

  const rawToken = input.body?.token;
  if (typeof rawToken !== 'string') {
    errors.push('body.token must be a string.');
  } else {
    const trimmed = rawToken.trim();
    if (trimmed.length === 0) {
      errors.push('body.token must not be empty.');
    } else if (trimmed.length > CANVAS_TOKEN_MAX_LENGTH) {
      errors.push(`body.token must not exceed ${CANVAS_TOKEN_MAX_LENGTH} characters.`);
    }
  }

  if (errors.length > 0) {
    return { ok: false, errors };
  }

  return {
    ok: true,
    value: {
      pathParams: {},
      query: {},
      body: { token: (rawToken as string).trim() },
    },
  };
}

/** Validates Canvas status response envelope and ensures no token leaks. */
export function validateCanvasStatusOutput(
  payload: unknown,
): G1ValidationResult<Record<string, unknown>> {
  if (!isPlainRecord(payload)) {
    return { ok: false, errors: ['Response payload must be a JSON object.'] };
  }

  const errors: string[] = [];
  if (!isPlainRecord(payload.data)) {
    errors.push('output.data must be an object.');
  } else {
    validateCanvasStatusData(payload.data, errors);
  }
  if (!isPlainRecord(payload.meta)) {
    errors.push('output.meta must be an object.');
  }

  return errors.length > 0 ? { ok: false, errors } : { ok: true, value: payload };
}

/** Validates Canvas sync result response envelope. */
export function validateCanvasSyncOutput(
  payload: unknown,
): G1ValidationResult<Record<string, unknown>> {
  if (!isPlainRecord(payload)) {
    return { ok: false, errors: ['Response payload must be a JSON object.'] };
  }

  const errors: string[] = [];
  if (!isPlainRecord(payload.data)) {
    errors.push('output.data must be an object.');
  } else {
    const data = payload.data;
    if (
      typeof data.status !== 'string' ||
      !(CANVAS_CONNECTION_STATUSES as readonly string[]).includes(data.status)
    ) {
      errors.push(
        `output.data.status must be one of: ${CANVAS_CONNECTION_STATUSES.join(', ')}.`,
      );
    }
    if (!isNonNegativeInteger(data.syncedCourses)) {
      errors.push('output.data.syncedCourses must be a non-negative integer.');
    }
    if (!isNonNegativeInteger(data.upsertedAssignments)) {
      errors.push('output.data.upsertedAssignments must be a non-negative integer.');
    }
    if (!isNonNegativeInteger(data.removedAssignments)) {
      errors.push('output.data.removedAssignments must be a non-negative integer.');
    }
    if (!isValidIsoDateTime(data.syncedAt)) {
      errors.push('output.data.syncedAt must be a valid ISO-8601 date-time string.');
    }
    if ('token' in data) {
      errors.push('output.data.token must never be returned.');
    }
  }
  if (!isPlainRecord(payload.meta)) {
    errors.push('output.meta must be an object.');
  }

  return errors.length > 0 ? { ok: false, errors } : { ok: true, value: payload };
}
