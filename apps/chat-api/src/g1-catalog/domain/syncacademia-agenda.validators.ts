import {
  FORBIDDEN_INPUT_KEYS,
  SYNCACADEMIA_AGENDA_MAX_DAYS,
  SYNCACADEMIA_ALLOWED_COMPLETENESS,
  SYNCACADEMIA_ALLOWED_EVALUATION_STATES,
  SYNCACADEMIA_ALLOWED_MODALITIES,
  SYNCACADEMIA_ALLOWED_VALIDATION_SCOPES,
} from '../g1-catalog.constants.js';
import type {
  G1OperationInput,
  G1ValidationResult,
  ValidatedG1HttpInput,
} from './g1-operation.types.js';
import { isSafeOpaqueIdentifier } from './g1-validators.js';

const MS_PER_DAY = 24 * 60 * 60 * 1_000;
const ISO_DATE_TIME_PATTERN =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,9})?)?(?:Z|[+-]\d{2}:\d{2})$/;
const ALLOWED_AGENDA_QUERY_KEYS = ['periodId', 'from', 'to'] as const;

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

function requireIsoDateTimeField(
  obj: Record<string, unknown>,
  field: string,
  prefix: string,
  errors: string[],
): void {
  if (!isValidIsoDateTime(obj[field])) {
    errors.push(`${prefix}.${field} must be a valid ISO-8601 date-time string.`);
  }
}

function validateStringArray(value: unknown, label: string, errors: string[]): void {
  if (!Array.isArray(value) || !value.every((entry) => typeof entry === 'string')) {
    errors.push(`${label} must be an array of strings.`);
  }
}

function validateSource(source: unknown, label: string, errors: string[]): void {
  if (!isPlainRecord(source)) {
    errors.push(`${label} must be an object.`);
    return;
  }
  requireNonEmptyString(source, 'sourceId', label, errors);
  requireNonEmptyString(source, 'title', label, errors);
  requireNullableString(source, 'documentId', label, errors);
  if (
    typeof source.version !== 'number' ||
    !Number.isInteger(source.version) ||
    source.version < 1
  ) {
    errors.push(`${label}.version must be an integer >= 1.`);
  }
  requireIsoDateTimeField(source, 'reviewedAt', label, errors);
  requireNonEmptyString(source, 'validFrom', label, errors);
  requireNullableString(source, 'validUntil', label, errors);
  if (
    typeof source.validationScope !== 'string' ||
    !(SYNCACADEMIA_ALLOWED_VALIDATION_SCOPES as readonly string[]).includes(
      source.validationScope,
    )
  ) {
    errors.push(
      `${label}.validationScope must be one of: ${SYNCACADEMIA_ALLOWED_VALIDATION_SCOPES.join(', ')}.`,
    );
  }
}

function validateClassOccurrence(item: unknown, index: number, errors: string[]): void {
  const prefix = `output.data.classes[${index}]`;
  if (!isPlainRecord(item)) {
    errors.push(`${prefix} must be an object.`);
    return;
  }
  requireNonEmptyString(item, 'classId', prefix, errors);
  requireNonEmptyString(item, 'subjectId', prefix, errors);
  requireNullableString(item, 'courseOfferingId', prefix, errors);
  if (typeof item.title !== 'string') {
    errors.push(`${prefix}.title must be a string.`);
  }
  requireIsoDateTimeField(item, 'startAt', prefix, errors);
  requireIsoDateTimeField(item, 'endAt', prefix, errors);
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
  validateSource(item.source, `${prefix}.source`, errors);
}

/** Validates a single OpenAPI `Evaluation` object at the provided error prefix. */
export function validateEvaluationAtPath(
  item: unknown,
  prefix: string,
  errors: string[],
): void {
  if (!isPlainRecord(item)) {
    errors.push(`${prefix} must be an object.`);
    return;
  }
  requireNonEmptyString(item, 'evaluationId', prefix, errors);
  requireNonEmptyString(item, 'subjectId', prefix, errors);
  requireNonEmptyString(item, 'courseOfferingId', prefix, errors);
  requireNonEmptyString(item, 'periodId', prefix, errors);
  if (typeof item.title !== 'string') {
    errors.push(`${prefix}.title must be a string.`);
  }
  if (item.dueAt !== null) {
    requireIsoDateTimeField(item, 'dueAt', prefix, errors);
  }
  if (typeof item.kind !== 'string') {
    errors.push(`${prefix}.kind must be a string.`);
  }
  if (
    item.weightPercent !== null &&
    (typeof item.weightPercent !== 'number' || item.weightPercent < 0 || item.weightPercent > 100)
  ) {
    errors.push(`${prefix}.weightPercent must be a number between 0 and 100 or null.`);
  }
  if (
    typeof item.state !== 'string' ||
    !(SYNCACADEMIA_ALLOWED_EVALUATION_STATES as readonly string[]).includes(item.state)
  ) {
    errors.push(
      `${prefix}.state must be one of: ${SYNCACADEMIA_ALLOWED_EVALUATION_STATES.join(', ')}.`,
    );
  }
  if (typeof item.version !== 'number' || !Number.isInteger(item.version) || item.version < 1) {
    errors.push(`${prefix}.version must be an integer >= 1.`);
  }
  validateSource(item.source, `${prefix}.source`, errors);
}

function validateEvaluation(item: unknown, index: number, errors: string[]): void {
  validateEvaluationAtPath(item, `output.data.evaluations[${index}]`, errors);
}

function validateAcademicDate(item: unknown, index: number, errors: string[]): void {
  const prefix = `output.data.academicDates[${index}]`;
  if (!isPlainRecord(item)) {
    errors.push(`${prefix} must be an object.`);
    return;
  }
  requireNonEmptyString(item, 'academicDateId', prefix, errors);
  if (typeof item.title !== 'string') {
    errors.push(`${prefix}.title must be a string.`);
  }
  requireIsoDateTimeField(item, 'startAt', prefix, errors);
  requireIsoDateTimeField(item, 'endAt', prefix, errors);
  if (typeof item.campus !== 'string') {
    errors.push(`${prefix}.campus must be a string.`);
  }
  if (typeof item.nonTeaching !== 'boolean') {
    errors.push(`${prefix}.nonTeaching must be a boolean.`);
  }
  validateSource(item.source, `${prefix}.source`, errors);
}

const ISO_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const LOCAL_TIME_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;

function validateFreeWindow(item: unknown, index: number, errors: string[]): void {
  const prefix = `output.data.freeWindows[${index}]`;
  if (!isPlainRecord(item)) {
    errors.push(`${prefix} must be an object.`);
    return;
  }
  if (typeof item.date !== 'string' || !ISO_DATE_PATTERN.test(item.date)) {
    errors.push(`${prefix}.date must be a YYYY-MM-DD string.`);
  }
  if (typeof item.start !== 'string' || !LOCAL_TIME_PATTERN.test(item.start)) {
    errors.push(`${prefix}.start must be an HH:mm string.`);
  }
  if (typeof item.end !== 'string' || !LOCAL_TIME_PATTERN.test(item.end)) {
    errors.push(`${prefix}.end must be an HH:mm string.`);
  }
}

/** Validates input for syncacademia_consultar_agenda (GET /api/v1/syncacademia/agenda). */
export function validateSyncacademiaAgendaInput(
  input: G1OperationInput,
): G1ValidationResult<ValidatedG1HttpInput> {
  const errors: string[] = [
    ...collectDisallowedKeys(input.pathParams, [], 'pathParams'),
    ...collectDisallowedKeys(input.query, ALLOWED_AGENDA_QUERY_KEYS, 'query'),
    ...collectDisallowedKeys(input.body, [], 'body'),
  ];

  const periodId = input.query?.periodId;
  if (!isSafeOpaqueIdentifier(periodId)) {
    errors.push('query.periodId must be a safe opaque identifier (not a URL or path).');
  }

  const from = input.query?.from;
  const to = input.query?.to;
  const isFromValid = isValidIsoDateTime(from);
  const isToValid = isValidIsoDateTime(to);

  if (!isFromValid) {
    errors.push('query.from must be a valid ISO-8601 date-time string.');
  }
  if (!isToValid) {
    errors.push('query.to must be a valid ISO-8601 date-time string.');
  }

  if (isFromValid && isToValid) {
    const fromMs = Date.parse(from.trim());
    const toMs = Date.parse(to.trim());
    if (fromMs > toMs) {
      errors.push('query.from must be less than or equal to query.to.');
    } else if (toMs - fromMs > SYNCACADEMIA_AGENDA_MAX_DAYS * MS_PER_DAY) {
      errors.push(`Agenda range must not exceed ${SYNCACADEMIA_AGENDA_MAX_DAYS} days.`);
    }
  }

  if (errors.length > 0) {
    return { ok: false, errors };
  }

  return {
    ok: true,
    value: {
      pathParams: {},
      query: {
        periodId: (periodId as string).trim(),
        from: (from as string).trim(),
        to: (to as string).trim(),
      },
    },
  };
}

/** Validates output for syncacademia_consultar_agenda (200 Agenda + Meta envelope). */
export function validateSyncacademiaAgendaOutput(
  payload: unknown,
): G1ValidationResult<Record<string, unknown>> {
  if (!isPlainRecord(payload)) {
    return { ok: false, errors: ['Response payload must be a JSON object.'] };
  }

  const errors: string[] = [];
  const data = payload.data;
  const meta = payload.meta;

  if (!isPlainRecord(data)) {
    errors.push('output.data must be an object.');
  } else {
    requireNonEmptyString(data, 'periodId', 'output.data', errors);
    if (!Array.isArray(data.classes)) {
      errors.push('output.data.classes must be an array.');
    } else {
      data.classes.forEach((item, index) => validateClassOccurrence(item, index, errors));
    }
    if (!Array.isArray(data.evaluations)) {
      errors.push('output.data.evaluations must be an array.');
    } else {
      data.evaluations.forEach((item, index) => validateEvaluation(item, index, errors));
    }
    if (!Array.isArray(data.academicDates)) {
      errors.push('output.data.academicDates must be an array.');
    } else {
      data.academicDates.forEach((item, index) => validateAcademicDate(item, index, errors));
    }
    if (data.freeWindows !== undefined) {
      if (!Array.isArray(data.freeWindows)) {
        errors.push('output.data.freeWindows must be an array.');
      } else {
        data.freeWindows.forEach((item, index) => validateFreeWindow(item, index, errors));
      }
    }
  }

  validateSyncacademiaMeta(meta, errors);
  return errors.length > 0 ? { ok: false, errors } : { ok: true, value: payload };
}

/** Validates a SyncAcademia `Meta` block at `output.meta`. */
export function validateSyncacademiaMeta(meta: unknown, errors: string[]): void {
  if (!isPlainRecord(meta)) {
    errors.push('output.meta must be an object.');
    return;
  }
  requireNonEmptyString(meta, 'requestId', 'output.meta', errors);
  requireIsoDateTimeField(meta, 'generatedAt', 'output.meta', errors);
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
