import {
  FORBIDDEN_INPUT_KEYS,
  GOOGLE_CALENDAR_CODE_MAX_LENGTH,
  GOOGLE_CALENDAR_CONNECTION_STATUSES,
  GOOGLE_CALENDAR_OAUTH_AUTHORIZATION_URL,
} from '../g1-catalog.constants.js';
import type {
  G1OperationInput,
  G1ValidationResult,
  ValidatedG1HttpInput,
} from './g1-operation.types.js';

const ALLOWED_CONNECT_BODY_KEYS = ['code', 'redirectUri', 'state'] as const;
const FORBIDDEN_OUTPUT_SECRET_KEYS = ['token', 'accessToken', 'refreshToken', 'code'] as const;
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

function rejectSecretKeys(data: Record<string, unknown>, errors: string[]): void {
  for (const key of FORBIDDEN_OUTPUT_SECRET_KEYS) {
    if (key in data) {
      errors.push(`output.data.${key} must never be returned.`);
    }
  }
}

function validateGoogleCalendarStatusData(
  data: Record<string, unknown>,
  errors: string[],
): void {
  if (
    typeof data.status !== 'string' ||
    !(GOOGLE_CALENDAR_CONNECTION_STATUSES as readonly string[]).includes(data.status)
  ) {
    errors.push(
      `output.data.status must be one of: ${GOOGLE_CALENDAR_CONNECTION_STATUSES.join(', ')}.`,
    );
  }
  if ('calendarId' in data && !isNullableString(data.calendarId)) {
    errors.push('output.data.calendarId must be a string or null.');
  }
  if ('needsReconnection' in data && typeof data.needsReconnection !== 'boolean') {
    errors.push('output.data.needsReconnection must be a boolean.');
  }
  if ('lastSyncedAt' in data && data.lastSyncedAt !== null && !isValidIsoDateTime(data.lastSyncedAt)) {
    errors.push('output.data.lastSyncedAt must be an ISO-8601 date-time string or null.');
  }
  if ('lastSyncError' in data && !isNullableString(data.lastSyncError)) {
    errors.push('output.data.lastSyncError must be a string or null.');
  }
  rejectSecretKeys(data, errors);
}

/** Validates empty input for Google Calendar status, disconnect, and sync operations. */
export function validateGoogleCalendarEmptyInput(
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

/** Validates input for forwarding a Google Calendar OAuth authorization code to Grupo 1. */
export function validateGoogleCalendarConnectInput(
  input: G1OperationInput,
): G1ValidationResult<ValidatedG1HttpInput> {
  const errors: string[] = [
    ...collectDisallowedKeys(input.pathParams, [], 'pathParams'),
    ...collectDisallowedKeys(input.query, [], 'query'),
    ...collectDisallowedKeys(input.body, ALLOWED_CONNECT_BODY_KEYS, 'body'),
  ];

  const rawCode = input.body?.code;
  if (typeof rawCode !== 'string' || rawCode.trim().length === 0) {
    errors.push('body.code must be a non-empty string.');
  } else if (rawCode.trim().length > GOOGLE_CALENDAR_CODE_MAX_LENGTH) {
    errors.push(`body.code must not exceed ${GOOGLE_CALENDAR_CODE_MAX_LENGTH} characters.`);
  }

  const rawRedirectUri = input.body?.redirectUri;
  if (
    rawRedirectUri !== undefined &&
    (typeof rawRedirectUri !== 'string' || rawRedirectUri.trim().length === 0)
  ) {
    errors.push('body.redirectUri must be a non-empty string when provided.');
  }

  const rawState = input.body?.state;
  if (typeof rawState !== 'string' || rawState.trim().length === 0) {
    errors.push('body.state must be a non-empty string.');
  }

  if (errors.length > 0) {
    return { ok: false, errors };
  }

  const body: Record<string, unknown> = {
    code: (rawCode as string).trim(),
    state: (rawState as string).trim(),
  };
  if (typeof rawRedirectUri === 'string') {
    body.redirectUri = rawRedirectUri.trim();
  }

  return { ok: true, value: { pathParams: {}, query: {}, body } };
}

/** Validates Google Calendar status response envelope and ensures no secrets leak. */
export function validateGoogleCalendarStatusOutput(
  payload: unknown,
): G1ValidationResult<Record<string, unknown>> {
  if (!isPlainRecord(payload)) {
    return { ok: false, errors: ['Response payload must be a JSON object.'] };
  }

  const errors: string[] = [];
  if (!isPlainRecord(payload.data)) {
    errors.push('output.data must be an object.');
  } else {
    validateGoogleCalendarStatusData(payload.data, errors);
  }
  if (!isPlainRecord(payload.meta)) {
    errors.push('output.meta must be an object.');
  }

  return errors.length > 0 ? { ok: false, errors } : { ok: true, value: payload };
}

/** Validates Google Calendar sync result response envelope. */
export function validateGoogleCalendarSyncOutput(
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
      !(GOOGLE_CALENDAR_CONNECTION_STATUSES as readonly string[]).includes(data.status)
    ) {
      errors.push(
        `output.data.status must be one of: ${GOOGLE_CALENDAR_CONNECTION_STATUSES.join(', ')}.`,
      );
    }
    if (typeof data.calendarId !== 'string' || data.calendarId.trim().length === 0) {
      errors.push('output.data.calendarId must be a non-empty string.');
    }
    if (!isNonNegativeInteger(data.upsertedEvents)) {
      errors.push('output.data.upsertedEvents must be a non-negative integer.');
    }
    if (!isNonNegativeInteger(data.deletedEvents)) {
      errors.push('output.data.deletedEvents must be a non-negative integer.');
    }
    if (typeof data.recreatedCalendar !== 'boolean') {
      errors.push('output.data.recreatedCalendar must be a boolean.');
    }
    if (!isValidIsoDateTime(data.syncedAt)) {
      errors.push('output.data.syncedAt must be a valid ISO-8601 date-time string.');
    }
    rejectSecretKeys(data, errors);
  }
  if (!isPlainRecord(payload.meta)) {
    errors.push('output.meta must be an object.');
  }

  return errors.length > 0 ? { ok: false, errors } : { ok: true, value: payload };
}

/** Validates the consent URL envelope issued by Grupo 1. */
export function validateGoogleCalendarAuthUrlOutput(
  payload: unknown,
): G1ValidationResult<Record<string, unknown>> {
  if (!isPlainRecord(payload) || !isPlainRecord(payload.data) || !isPlainRecord(payload.meta)) {
    return { ok: false, errors: ['output must contain data and meta objects.'] };
  }
  const { authorizationUrl, state, expiresAt } = payload.data;
  const isValid =
    typeof authorizationUrl === 'string' &&
    authorizationUrl.startsWith(GOOGLE_CALENDAR_OAUTH_AUTHORIZATION_URL) &&
    typeof state === 'string' &&
    state.length > 0 &&
    typeof expiresAt === 'string' &&
    !Number.isNaN(Date.parse(expiresAt));
  return isValid
    ? { ok: true, value: payload }
    : { ok: false, errors: ['output.data is not a valid Google consent request.'] };
}
