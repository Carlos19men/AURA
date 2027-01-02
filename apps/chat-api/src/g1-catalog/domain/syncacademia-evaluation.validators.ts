import { FORBIDDEN_INPUT_KEYS } from '../g1-catalog.constants.js';
import type {
  G1OperationInput,
  G1ValidationResult,
  ValidatedG1HttpInput,
} from './g1-operation.types.js';
import { isSafeOpaqueIdentifier } from './g1-validators.js';
import {
  validateEvaluationAtPath,
  validateSyncacademiaMeta,
} from './syncacademia-agenda.validators.js';

const ALLOWED_PATH_KEYS = ['evaluationId'] as const;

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

/**
 * Validates input for `syncacademia_consultar_evaluacion`
 * (`GET /api/v1/syncacademia/evaluaciones/{evaluationId}`).
 */
export function validateSyncacademiaGetEvaluationInput(
  input: G1OperationInput,
): G1ValidationResult<ValidatedG1HttpInput> {
  const errors: string[] = [];
  errors.push(...collectDisallowedKeys(input.pathParams, ALLOWED_PATH_KEYS, 'pathParams'));
  errors.push(...collectDisallowedKeys(input.query, [], 'query'));

  if (input.body !== undefined) {
    errors.push('body is not allowed for syncacademia_consultar_evaluacion.');
  }

  const evaluationId = input.pathParams?.evaluationId;
  if (!isSafeOpaqueIdentifier(evaluationId)) {
    errors.push(
      'pathParams.evaluationId must be a safe non-empty identifier up to 128 characters.',
    );
  }

  if (errors.length > 0) {
    return { ok: false, errors };
  }

  return {
    ok: true,
    value: {
      pathParams: { evaluationId: (evaluationId as string).trim() },
      query: {},
    },
  };
}

/**
 * Validates output for `syncacademia_consultar_evaluacion`
 * (200 `{ data: Evaluation, meta: Meta }` envelope).
 */
export function validateSyncacademiaGetEvaluationOutput(
  payload: unknown,
): G1ValidationResult<Record<string, unknown>> {
  if (!isPlainRecord(payload)) {
    return { ok: false, errors: ['output must be a JSON object envelope.'] };
  }

  const errors: string[] = [];
  validateEvaluationAtPath(payload.data, 'output.data', errors);
  validateSyncacademiaMeta(payload.meta, errors);

  return errors.length > 0 ? { ok: false, errors } : { ok: true, value: payload };
}
