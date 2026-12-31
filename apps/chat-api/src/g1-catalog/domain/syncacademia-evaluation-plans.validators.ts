import {
  EVALUATION_PLAN_MAX_ITEMS,
  EVALUATION_PLAN_MAX_TEXT_LENGTH,
  EVALUATION_PLAN_MAX_WEIGHT,
  EVALUATION_PLAN_MIN_ITEMS,
  EVALUATION_PLAN_MIN_TEXT_LENGTH,
  EVALUATION_PLAN_MIN_WEIGHT,
  FORBIDDEN_INPUT_KEYS,
  SAFE_OPAQUE_ID_PATTERN,
} from '../g1-catalog.constants.js';
import type {
  G1OperationInput,
  G1ValidationResult,
  ValidatedG1HttpInput,
} from './g1-operation.types.js';

const ISO_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const TIME_HM_PATTERN = /^([01]\d|2[0-3]):[0-5]\d$/;
const ISO_DATE_TIME_PATTERN =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,9})?)?(?:Z|[+-]\d{2}:\d{2})$/;
const ALLOWED_CONFIRM_BODY_KEYS = ['documentId', 'courseName', 'evaluations'] as const;
const ALLOWED_DELETE_PATH_KEYS = ['planId'] as const;

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isValidIsoDate(value: unknown): value is string {
  if (typeof value !== 'string' || !ISO_DATE_PATTERN.test(value)) {
    return false;
  }
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

function isValidTimeOrNull(value: unknown): value is string | null {
  return value === null || (typeof value === 'string' && TIME_HM_PATTERN.test(value));
}

function isValidWeightOrNull(value: unknown): value is number | null {
  if (value === null) {
    return true;
  }
  return (
    typeof value === 'number' &&
    Number.isFinite(value) &&
    value >= EVALUATION_PLAN_MIN_WEIGHT &&
    value <= EVALUATION_PLAN_MAX_WEIGHT
  );
}

function isValidText(value: unknown): value is string {
  if (typeof value !== 'string') {
    return false;
  }
  const len = value.trim().length;
  return len >= EVALUATION_PLAN_MIN_TEXT_LENGTH && len <= EVALUATION_PLAN_MAX_TEXT_LENGTH;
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

function validatePlanEvaluationInputItem(
  item: unknown,
  index: number,
  errors: string[],
): Record<string, unknown> | null {
  if (!isPlainRecord(item)) {
    errors.push(`body.evaluations[${index}] must be an object.`);
    return null;
  }
  const prefix = `body.evaluations[${index}]`;
  if (!isValidText(item.title)) {
    errors.push(
      `${prefix}.title must be ${EVALUATION_PLAN_MIN_TEXT_LENGTH}..${EVALUATION_PLAN_MAX_TEXT_LENGTH} chars.`,
    );
  }
  if (!isValidIsoDate(item.date)) {
    errors.push(`${prefix}.date must be a valid YYYY-MM-DD date.`);
  }
  if (!isValidTimeOrNull(item.time)) {
    errors.push(`${prefix}.time must be HH:mm or null.`);
  }
  if (!isValidWeightOrNull(item.weight)) {
    errors.push(
      `${prefix}.weight must be ${EVALUATION_PLAN_MIN_WEIGHT}..${EVALUATION_PLAN_MAX_WEIGHT} or null.`,
    );
  }
  if (errors.length > 0) {
    return null;
  }
  return {
    title: (item.title as string).trim(),
    date: item.date as string,
    time: item.time as string | null,
    weight: item.weight as number | null,
  };
}

function validatePlanOutputItem(item: unknown, path: string, errors: string[]): void {
  if (!isPlainRecord(item)) {
    errors.push(`${path} must be an object.`);
    return;
  }
  if (typeof item.evaluationId !== 'string' || item.evaluationId.trim().length === 0) {
    errors.push(`${path}.evaluationId must be a non-empty string.`);
  }
  if (!isValidText(item.title)) {
    errors.push(`${path}.title must be a valid string.`);
  }
  if (!isValidIsoDate(item.date)) {
    errors.push(`${path}.date must be YYYY-MM-DD.`);
  }
  if (!isValidTimeOrNull(item.time)) {
    errors.push(`${path}.time must be HH:mm or null.`);
  }
  if (!isValidWeightOrNull(item.weight)) {
    errors.push(`${path}.weight must be a number in 0..100 or null.`);
  }
}

function validatePlanShape(plan: unknown, path: string, errors: string[]): void {
  if (!isPlainRecord(plan)) {
    errors.push(`${path} must be an object.`);
    return;
  }
  if (typeof plan.planId !== 'string' || plan.planId.trim().length === 0) {
    errors.push(`${path}.planId must be a non-empty string.`);
  }
  if (typeof plan.documentId !== 'string' || plan.documentId.trim().length === 0) {
    errors.push(`${path}.documentId must be a non-empty string.`);
  }
  if (!isValidText(plan.courseName)) {
    errors.push(`${path}.courseName must be a valid string.`);
  }
  if (
    typeof plan.confirmedAt !== 'string' ||
    !ISO_DATE_TIME_PATTERN.test(plan.confirmedAt)
  ) {
    errors.push(`${path}.confirmedAt must be an ISO-8601 date-time string.`);
  }
  if (!Array.isArray(plan.evaluations)) {
    errors.push(`${path}.evaluations must be an array.`);
    return;
  }
  plan.evaluations.forEach((item, index) => {
    validatePlanOutputItem(item, `${path}.evaluations[${index}]`, errors);
  });
}

/** Validates input for POST /api/v1/syncacademia/evaluation-plans. */
export function validateConfirmEvaluationPlanInput(
  input: G1OperationInput,
): G1ValidationResult<ValidatedG1HttpInput> {
  const errors: string[] = [
    ...collectDisallowedKeys(input.pathParams, [], 'pathParams'),
    ...collectDisallowedKeys(input.query, [], 'query'),
    ...collectDisallowedKeys(input.body, ALLOWED_CONFIRM_BODY_KEYS, 'body'),
  ];
  const body = input.body ?? {};
  const documentId = body.documentId;
  if (typeof documentId !== 'string' || !SAFE_OPAQUE_ID_PATTERN.test(documentId.trim())) {
    errors.push('body.documentId must be a valid opaque identifier.');
  }
  if (!isValidText(body.courseName)) {
    errors.push(
      `body.courseName must be ${EVALUATION_PLAN_MIN_TEXT_LENGTH}..${EVALUATION_PLAN_MAX_TEXT_LENGTH} chars.`,
    );
  }
  const normalizedItems: Record<string, unknown>[] = [];
  if (
    !Array.isArray(body.evaluations) ||
    body.evaluations.length < EVALUATION_PLAN_MIN_ITEMS ||
    body.evaluations.length > EVALUATION_PLAN_MAX_ITEMS
  ) {
    errors.push(
      `body.evaluations must contain ${EVALUATION_PLAN_MIN_ITEMS}..${EVALUATION_PLAN_MAX_ITEMS} items.`,
    );
  } else {
    body.evaluations.forEach((item, index) => {
      const normalized = validatePlanEvaluationInputItem(item, index, errors);
      if (normalized) {
        normalizedItems.push(normalized);
      }
    });
  }
  if (errors.length > 0) {
    return { ok: false, errors };
  }
  return {
    ok: true,
    value: {
      pathParams: {},
      query: {},
      body: {
        documentId: (documentId as string).trim(),
        courseName: (body.courseName as string).trim(),
        evaluations: normalizedItems,
      },
    },
  };
}

/** Validates empty input for GET /api/v1/syncacademia/evaluation-plans. */
export function validateListEvaluationPlansInput(
  input: G1OperationInput,
): G1ValidationResult<ValidatedG1HttpInput> {
  const errors: string[] = [
    ...collectDisallowedKeys(input.pathParams, [], 'pathParams'),
    ...collectDisallowedKeys(input.query, [], 'query'),
    ...collectDisallowedKeys(input.body, [], 'body'),
  ];
  return errors.length > 0 ? { ok: false, errors } : { ok: true, value: { pathParams: {}, query: {} } };
}

/** Validates input for DELETE /api/v1/syncacademia/evaluation-plans/:planId. */
export function validateDeleteEvaluationPlanInput(
  input: G1OperationInput,
): G1ValidationResult<ValidatedG1HttpInput> {
  const errors: string[] = [
    ...collectDisallowedKeys(input.pathParams, ALLOWED_DELETE_PATH_KEYS, 'pathParams'),
    ...collectDisallowedKeys(input.query, [], 'query'),
    ...collectDisallowedKeys(input.body, [], 'body'),
  ];
  const planId = input.pathParams?.planId;
  if (typeof planId !== 'string' || !SAFE_OPAQUE_ID_PATTERN.test(planId.trim())) {
    errors.push('pathParams.planId must be a valid opaque identifier.');
  }
  if (errors.length > 0) {
    return { ok: false, errors };
  }
  return { ok: true, value: { pathParams: { planId: (planId as string).trim() }, query: {} } };
}

/** Validates output envelope containing a single Plan object. */
export function validateEvaluationPlanOutput(
  payload: unknown,
): G1ValidationResult<Record<string, unknown>> {
  if (!isPlainRecord(payload)) {
    return { ok: false, errors: ['Response payload must be a JSON object.'] };
  }
  const errors: string[] = [];
  validatePlanShape(payload.data, 'output.data', errors);
  if (!isPlainRecord(payload.meta)) {
    errors.push('output.meta must be an object.');
  }
  return errors.length > 0 ? { ok: false, errors } : { ok: true, value: payload };
}

/** Validates output envelope containing { items: Plan[] }. */
export function validateListEvaluationPlansOutput(
  payload: unknown,
): G1ValidationResult<Record<string, unknown>> {
  if (!isPlainRecord(payload)) {
    return { ok: false, errors: ['Response payload must be a JSON object.'] };
  }
  const errors: string[] = [];
  if (!isPlainRecord(payload.data) || !Array.isArray(payload.data.items)) {
    errors.push('output.data.items must be an array.');
  } else {
    payload.data.items.forEach((item, index) => {
      validatePlanShape(item, `output.data.items[${index}]`, errors);
    });
  }
  if (!isPlainRecord(payload.meta)) {
    errors.push('output.meta must be an object.');
  }
  return errors.length > 0 ? { ok: false, errors } : { ok: true, value: payload };
}

/** Validates output envelope containing { planId, deleted: true }. */
export function validateDeleteEvaluationPlanOutput(
  payload: unknown,
): G1ValidationResult<Record<string, unknown>> {
  if (!isPlainRecord(payload)) {
    return { ok: false, errors: ['Response payload must be a JSON object.'] };
  }
  const errors: string[] = [];
  if (!isPlainRecord(payload.data)) {
    errors.push('output.data must be an object.');
  } else {
    if (typeof payload.data.planId !== 'string' || payload.data.planId.trim().length === 0) {
      errors.push('output.data.planId must be a non-empty string.');
    }
    if (payload.data.deleted !== true) {
      errors.push('output.data.deleted must be true.');
    }
  }
  if (!isPlainRecord(payload.meta)) {
    errors.push('output.meta must be an object.');
  }
  return errors.length > 0 ? { ok: false, errors } : { ok: true, value: payload };
}
