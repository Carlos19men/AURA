import {
  FORBIDDEN_INPUT_KEYS,
  SYNCACADEMIA_ACADEMIC_TIMEZONE,
  SYNCACADEMIA_ALLOWED_COMPLETENESS,
  SYNCACADEMIA_ALLOWED_MODALITIES,
} from '../g1-catalog.constants.js';
import type {
  G1OperationInput,
  G1ValidationResult,
  ValidatedG1HttpInput,
} from './g1-operation.types.js';
import { isSafeOpaqueIdentifier } from './g1-validators.js';

const LOCAL_TIME_PATTERN = /^([01][0-9]|2[0-3]):[0-5][0-9]$/;
const ISO_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const ALLOWED_OPERATION_STATUSES = [
  'queued',
  'processing',
  'needs_input',
  'succeeded',
  'failed',
] as const;

const ALLOWED_CONFIRM_BODY_KEYS = ['expectedVersion', 'classes'] as const;
const ALLOWED_CONFIRMED_CLASS_KEYS = [
  'subjectId',
  'courseOfferingId',
  'title',
  'dayOfWeek',
  'startLocalTime',
  'endLocalTime',
  'timeZone',
  'startsOn',
  'endsOn',
  'room',
  'teacher',
  'modality',
] as const;

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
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

function requireNonEmptyString(
  obj: Record<string, unknown>,
  field: string,
  prefix: string,
  errors: string[],
): void {
  if (typeof obj[field] !== 'string' || obj[field].trim().length === 0) {
    errors.push(`${prefix}.${field} must be a non-empty string.`);
  }
}

function requireNullableString(
  obj: Record<string, unknown>,
  field: string,
  prefix: string,
  errors: string[],
): void {
  const value = obj[field];
  if (value !== null && typeof value !== 'string') {
    errors.push(`${prefix}.${field} must be a string or null.`);
  }
}

function validateStringArray(value: unknown, label: string, errors: string[]): void {
  if (!Array.isArray(value) || !value.every((entry) => typeof entry === 'string')) {
    errors.push(`${label} must be an array of strings.`);
  }
}

function validateMeta(meta: unknown, errors: string[]): void {
  if (!isPlainRecord(meta)) {
    errors.push('output.meta must be an object.');
    return;
  }
  requireNonEmptyString(meta, 'requestId', 'output.meta', errors);
  requireNonEmptyString(meta, 'generatedAt', 'output.meta', errors);
  if (
    typeof meta.completeness !== 'string' ||
    !(SYNCACADEMIA_ALLOWED_COMPLETENESS as readonly string[]).includes(meta.completeness)
  ) {
    errors.push(
      `output.meta.completeness must be one of: ${SYNCACADEMIA_ALLOWED_COMPLETENESS.join(', ')}.`,
    );
  }
  validateStringArray(meta.warnings, 'output.meta.warnings', errors);
  validateStringArray(meta.missingFields, 'output.meta.missingFields', errors);
}

/** Validates input for `syncacademia_consultar_operacion` (`GET /operaciones/:operationId`). */
export function validateSyncacademiaGetOperationInput(
  input: G1OperationInput,
): G1ValidationResult<ValidatedG1HttpInput> {
  const errors: string[] = [
    ...collectDisallowedKeys(input.pathParams, ['operationId'], 'pathParams'),
    ...collectDisallowedKeys(input.query, [], 'query'),
  ];
  if (input.body !== undefined) {
    errors.push('body is not allowed for syncacademia_consultar_operacion.');
  }
  const operationId = input.pathParams?.operationId;
  if (!isSafeOpaqueIdentifier(operationId)) {
    errors.push('pathParams.operationId must be a safe non-empty identifier.');
  }
  return errors.length > 0
    ? { ok: false, errors }
    : { ok: true, value: { pathParams: { operationId: (operationId as string).trim() }, query: {} } };
}

/** Validates output for `syncacademia_consultar_operacion` (`OperationStatusEnvelopeDto`). */
export function validateSyncacademiaGetOperationOutput(
  payload: unknown,
): G1ValidationResult<Record<string, unknown>> {
  if (!isPlainRecord(payload)) {
    return { ok: false, errors: ['output must be a JSON object envelope.'] };
  }
  const errors: string[] = [];
  const data = payload.data;
  if (!isPlainRecord(data)) {
    errors.push('output.data must be an object.');
  } else {
    requireNonEmptyString(data, 'operationId', 'output.data', errors);
    if (
      typeof data.status !== 'string' ||
      !(ALLOWED_OPERATION_STATUSES as readonly string[]).includes(data.status)
    ) {
      errors.push(
        `output.data.status must be one of: ${ALLOWED_OPERATION_STATUSES.join(', ')}.`,
      );
    }
    requireNonEmptyString(data, 'channel', 'output.data', errors);
    if (typeof data.progress !== 'number' || !Number.isFinite(data.progress)) {
      errors.push('output.data.progress must be a finite number.');
    }
    if (typeof data.confirmed !== 'boolean') {
      errors.push('output.data.confirmed must be a boolean.');
    }
    if (!Array.isArray(data.resultRefs)) {
      errors.push('output.data.resultRefs must be an array.');
    }
    if (!isPlainRecord(data.source)) {
      errors.push('output.data.source must be an object.');
    }
    requireNullableString(data, 'errorCode', 'output.data', errors);
    requireNullableString(data, 'errorMessage', 'output.data', errors);
  }
  validateMeta(payload.meta, errors);
  return errors.length > 0 ? { ok: false, errors } : { ok: true, value: payload };
}

/** Validates input for `syncacademia_consultar_extraccion` (`GET /importaciones/:importId`). */
export function validateSyncacademiaGetDraftInput(
  input: G1OperationInput,
): G1ValidationResult<ValidatedG1HttpInput> {
  const errors: string[] = [
    ...collectDisallowedKeys(input.pathParams, ['importId'], 'pathParams'),
    ...collectDisallowedKeys(input.query, [], 'query'),
  ];
  if (input.body !== undefined) {
    errors.push('body is not allowed for syncacademia_consultar_extraccion.');
  }
  const importId = input.pathParams?.importId;
  if (!isSafeOpaqueIdentifier(importId)) {
    errors.push('pathParams.importId must be a safe non-empty identifier.');
  }
  return errors.length > 0
    ? { ok: false, errors }
    : { ok: true, value: { pathParams: { importId: (importId as string).trim() }, query: {} } };
}

function validateDraftClass(item: unknown, index: number, errors: string[]): void {
  const prefix = `output.data.classes[${index}]`;
  if (!isPlainRecord(item)) {
    errors.push(`${prefix} must be an object.`);
    return;
  }
  requireNullableString(item, 'subjectId', prefix, errors);
  requireNullableString(item, 'courseOfferingId', prefix, errors);
  if (typeof item.title !== 'string') {
    errors.push(`${prefix}.title must be a string.`);
  }
  if (
    item.dayOfWeek !== null &&
    (typeof item.dayOfWeek !== 'number' ||
      !Number.isInteger(item.dayOfWeek) ||
      item.dayOfWeek < 1 ||
      item.dayOfWeek > 7)
  ) {
    errors.push(`${prefix}.dayOfWeek must be null or integer 1..7.`);
  }
  requireNullableString(item, 'startLocalTime', prefix, errors);
  requireNullableString(item, 'endLocalTime', prefix, errors);
  requireNonEmptyString(item, 'timeZone', prefix, errors);
  requireNullableString(item, 'startsOn', prefix, errors);
  requireNullableString(item, 'endsOn', prefix, errors);
  requireNullableString(item, 'room', prefix, errors);
  requireNullableString(item, 'teacher', prefix, errors);
  if (
    typeof item.modality !== 'string' ||
    !(SYNCACADEMIA_ALLOWED_MODALITIES as readonly string[]).includes(item.modality)
  ) {
    errors.push(
      `${prefix}.modality must be one of: ${SYNCACADEMIA_ALLOWED_MODALITIES.join(', ')}.`,
    );
  }
}

/** Validates output for `syncacademia_consultar_extraccion` (`ImportDraftEnvelopeDto`). */
export function validateSyncacademiaGetDraftOutput(
  payload: unknown,
): G1ValidationResult<Record<string, unknown>> {
  if (!isPlainRecord(payload)) {
    return { ok: false, errors: ['output must be a JSON object envelope.'] };
  }
  const errors: string[] = [];
  const data = payload.data;
  if (!isPlainRecord(data)) {
    errors.push('output.data must be an object.');
  } else {
    requireNonEmptyString(data, 'importId', 'output.data', errors);
    if (typeof data.version !== 'number' || !Number.isInteger(data.version) || data.version < 1) {
      errors.push('output.data.version must be an integer >= 1.');
    }
    requireNonEmptyString(data, 'periodId', 'output.data', errors);
    requireNonEmptyString(data, 'documentId', 'output.data', errors);
    if (!Array.isArray(data.classes)) {
      errors.push('output.data.classes must be an array.');
    } else {
      data.classes.forEach((item, index) => validateDraftClass(item, index, errors));
    }
    if (!Array.isArray(data.issues)) {
      errors.push('output.data.issues must be an array.');
    } else {
      data.issues.forEach((issue, index) => {
        if (!isPlainRecord(issue)) {
          errors.push(`output.data.issues[${index}] must be an object.`);
          return;
        }
        requireNonEmptyString(issue, 'path', `output.data.issues[${index}]`, errors);
        requireNonEmptyString(issue, 'message', `output.data.issues[${index}]`, errors);
      });
    }
  }
  validateMeta(payload.meta, errors);
  return errors.length > 0 ? { ok: false, errors } : { ok: true, value: payload };
}

function validateConfirmedClassInput(item: unknown, index: number, errors: string[]): void {
  const prefix = `body.classes[${index}]`;
  if (!isPlainRecord(item)) {
    errors.push(`${prefix} must be an object.`);
    return;
  }
  errors.push(...collectDisallowedKeys(item, ALLOWED_CONFIRMED_CLASS_KEYS, prefix));
  requireNonEmptyString(item, 'subjectId', prefix, errors);
  requireNullableString(item, 'courseOfferingId', prefix, errors);
  requireNonEmptyString(item, 'title', prefix, errors);
  if (
    typeof item.dayOfWeek !== 'number' ||
    !Number.isInteger(item.dayOfWeek) ||
    item.dayOfWeek < 1 ||
    item.dayOfWeek > 7
  ) {
    errors.push(`${prefix}.dayOfWeek must be an integer between 1 and 7.`);
  }
  if (typeof item.startLocalTime !== 'string' || !LOCAL_TIME_PATTERN.test(item.startLocalTime)) {
    errors.push(`${prefix}.startLocalTime must match HH:mm.`);
  }
  if (typeof item.endLocalTime !== 'string' || !LOCAL_TIME_PATTERN.test(item.endLocalTime)) {
    errors.push(`${prefix}.endLocalTime must match HH:mm.`);
  }
  if (item.timeZone !== SYNCACADEMIA_ACADEMIC_TIMEZONE) {
    errors.push(`${prefix}.timeZone must be ${SYNCACADEMIA_ACADEMIC_TIMEZONE}.`);
  }
  if (typeof item.startsOn !== 'string' || !ISO_DATE_PATTERN.test(item.startsOn)) {
    errors.push(`${prefix}.startsOn must match YYYY-MM-DD.`);
  }
  if (typeof item.endsOn !== 'string' || !ISO_DATE_PATTERN.test(item.endsOn)) {
    errors.push(`${prefix}.endsOn must match YYYY-MM-DD.`);
  }
  requireNullableString(item, 'room', prefix, errors);
  requireNullableString(item, 'teacher', prefix, errors);
  if (
    typeof item.modality !== 'string' ||
    !(SYNCACADEMIA_ALLOWED_MODALITIES as readonly string[]).includes(item.modality)
  ) {
    errors.push(
      `${prefix}.modality must be one of: ${SYNCACADEMIA_ALLOWED_MODALITIES.join(', ')}.`,
    );
  }
}

/** Validates input for `syncacademia_confirmar_horario` (`POST /importaciones/:importId/confirmacion`). */
export function validateSyncacademiaConfirmScheduleInput(
  input: G1OperationInput,
): G1ValidationResult<ValidatedG1HttpInput> {
  const errors: string[] = [
    ...collectDisallowedKeys(input.pathParams, ['importId'], 'pathParams'),
    ...collectDisallowedKeys(input.query, [], 'query'),
    ...collectDisallowedKeys(input.body, ALLOWED_CONFIRM_BODY_KEYS, 'body'),
  ];
  const importId = input.pathParams?.importId;
  if (!isSafeOpaqueIdentifier(importId)) {
    errors.push('pathParams.importId must be a safe non-empty identifier.');
  }
  const expectedVersion = input.body?.expectedVersion;
  if (
    typeof expectedVersion !== 'number' ||
    !Number.isInteger(expectedVersion) ||
    expectedVersion < 1
  ) {
    errors.push('body.expectedVersion must be an integer >= 1.');
  }
  const classes = input.body?.classes;
  if (!Array.isArray(classes) || classes.length === 0) {
    errors.push('body.classes must be a non-empty array.');
  } else {
    classes.forEach((item, index) => validateConfirmedClassInput(item, index, errors));
  }
  if (errors.length > 0) {
    return { ok: false, errors };
  }
  return {
    ok: true,
    value: {
      pathParams: { importId: (importId as string).trim() },
      query: {},
      body: { expectedVersion, classes },
    },
  };
}

/** Validates output for `syncacademia_confirmar_horario` (`AcademicLoadEnvelopeDto`). */
export function validateSyncacademiaConfirmScheduleOutput(
  payload: unknown,
): G1ValidationResult<Record<string, unknown>> {
  if (!isPlainRecord(payload)) {
    return { ok: false, errors: ['output must be a JSON object envelope.'] };
  }
  const errors: string[] = [];
  const data = payload.data;
  if (!isPlainRecord(data)) {
    errors.push('output.data must be an object.');
  } else {
    requireNonEmptyString(data, 'loadId', 'output.data', errors);
    requireNonEmptyString(data, 'periodId', 'output.data', errors);
    if (typeof data.version !== 'number' || !Number.isInteger(data.version) || data.version < 1) {
      errors.push('output.data.version must be an integer >= 1.');
    }
    requireNonEmptyString(data, 'confirmedAt', 'output.data', errors);
  }
  validateMeta(payload.meta, errors);
  return errors.length > 0 ? { ok: false, errors } : { ok: true, value: payload };
}
