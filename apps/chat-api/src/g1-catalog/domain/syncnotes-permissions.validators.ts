import {
  FORBIDDEN_INPUT_KEYS,
  G1ValidationBounds,
} from '../g1-catalog.constants.js';
import type {
  G1OperationInput,
  G1ValidationResult,
  ValidatedG1HttpInput,
} from './g1-operation.types.js';
import { isSafeOpaqueIdentifier } from './g1-validators.js';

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
    if (forbidden.has(key)) {
      errors.push(`${section}.${key} is strictly forbidden.`);
    } else if (!allowed.has(key)) {
      errors.push(`${section}.${key} is not an allowed argument.`);
    }
  }
  return errors;
}

function validateOptionalDisplayName(
  raw: unknown,
  label: string,
  errors: string[],
): string | null | undefined {
  if (raw === undefined) {
    return undefined;
  }
  if (raw === null) {
    return null;
  }
  if (typeof raw !== 'string') {
    errors.push(`${label} must be a string or null.`);
    return undefined;
  }
  const trimmed = raw.trim();
  if (trimmed.length > G1ValidationBounds.MAX_SEARCH_LENGTH) {
    errors.push(`${label} must not exceed ${G1ValidationBounds.MAX_SEARCH_LENGTH} characters.`);
    return undefined;
  }
  return trimmed.length > 0 ? trimmed : null;
}

function requireEnvelopeData(
  payload: unknown,
): G1ValidationResult<{ data: Record<string, unknown>; envelope: Record<string, unknown> }> {
  if (!isPlainRecord(payload)) {
    return { ok: false, errors: ['Response payload must be a JSON object.'] };
  }
  if (!isPlainRecord(payload.data)) {
    return { ok: false, errors: ['output.data must be an object.'] };
  }
  return { ok: true, value: { data: payload.data, envelope: payload } };
}

/** Validates input for syncnotes_listar_permisos_material. */
export function validateSyncnotesListPermissionsInput(
  input: G1OperationInput,
): G1ValidationResult<ValidatedG1HttpInput> {
  const errors: string[] = [
    ...collectDisallowedKeys(input.pathParams, ['materialId'], 'pathParams'),
    ...collectDisallowedKeys(input.query, [], 'query'),
    ...collectDisallowedKeys(input.body, [], 'body'),
  ];
  const materialId = input.pathParams?.materialId;
  if (!isSafeOpaqueIdentifier(materialId)) {
    errors.push('pathParams.materialId must be a safe opaque identifier.');
  }
  if (errors.length > 0) {
    return { ok: false, errors };
  }
  return {
    ok: true,
    value: {
      pathParams: { materialId: (materialId as string).trim() },
      query: {},
    },
  };
}

/** Validates output for syncnotes_listar_permisos_material. */
export function validateSyncnotesListPermissionsOutput(
  payload: unknown,
): G1ValidationResult<Record<string, unknown>> {
  const parsed = requireEnvelopeData(payload);
  if (!parsed.ok) {
    return parsed;
  }
  if (!Array.isArray(parsed.value.data.items)) {
    return { ok: false, errors: ['output.data.items must be an array.'] };
  }
  return { ok: true, value: parsed.value.envelope };
}

/** Validates input for syncnotes_otorgar_permiso_material. */
export function validateSyncnotesGrantPermissionInput(
  input: G1OperationInput,
): G1ValidationResult<ValidatedG1HttpInput> {
  const errors: string[] = [
    ...collectDisallowedKeys(input.pathParams, ['materialId', 'granteeId'], 'pathParams'),
    ...collectDisallowedKeys(input.query, [], 'query'),
    ...collectDisallowedKeys(input.body, ['ownerName', 'granteeName'], 'body'),
  ];
  const materialId = input.pathParams?.materialId;
  const granteeId = input.pathParams?.granteeId;
  if (!isSafeOpaqueIdentifier(materialId)) {
    errors.push('pathParams.materialId must be a safe opaque identifier.');
  }
  if (!isSafeOpaqueIdentifier(granteeId)) {
    errors.push('pathParams.granteeId must be a safe opaque identifier.');
  }
  const ownerName = validateOptionalDisplayName(input.body?.ownerName, 'body.ownerName', errors);
  const granteeName = validateOptionalDisplayName(
    input.body?.granteeName,
    'body.granteeName',
    errors,
  );
  if (errors.length > 0) {
    return { ok: false, errors };
  }
  const body: Record<string, unknown> = {};
  if (ownerName !== undefined) {
    body.ownerName = ownerName;
  }
  if (granteeName !== undefined) {
    body.granteeName = granteeName;
  }
  return {
    ok: true,
    value: {
      pathParams: {
        materialId: (materialId as string).trim(),
        granteeId: (granteeId as string).trim(),
      },
      query: {},
      body,
    },
  };
}

/** Validates output for syncnotes_otorgar_permiso_material. */
export function validateSyncnotesGrantPermissionOutput(
  payload: unknown,
): G1ValidationResult<Record<string, unknown>> {
  const parsed = requireEnvelopeData(payload);
  if (!parsed.ok) {
    return parsed;
  }
  const errors: string[] = [];
  if (
    typeof parsed.value.data.granteeId !== 'string' ||
    parsed.value.data.granteeId.trim().length === 0
  ) {
    errors.push('output.data.granteeId must be a non-empty string.');
  }
  if (
    parsed.value.data.granteeName !== null &&
    typeof parsed.value.data.granteeName !== 'string'
  ) {
    errors.push('output.data.granteeName must be a string or null.');
  }
  if (
    typeof parsed.value.data.grantedAt !== 'string' ||
    parsed.value.data.grantedAt.trim().length === 0
  ) {
    errors.push('output.data.grantedAt must be a non-empty string.');
  }
  return errors.length > 0 ? { ok: false, errors } : { ok: true, value: parsed.value.envelope };
}

/** Validates input for syncnotes_revocar_permiso_material. */
export function validateSyncnotesRevokePermissionInput(
  input: G1OperationInput,
): G1ValidationResult<ValidatedG1HttpInput> {
  const errors: string[] = [
    ...collectDisallowedKeys(input.pathParams, ['materialId', 'granteeId'], 'pathParams'),
    ...collectDisallowedKeys(input.query, [], 'query'),
    ...collectDisallowedKeys(input.body, [], 'body'),
  ];
  const materialId = input.pathParams?.materialId;
  const granteeId = input.pathParams?.granteeId;
  if (!isSafeOpaqueIdentifier(materialId)) {
    errors.push('pathParams.materialId must be a safe opaque identifier.');
  }
  if (!isSafeOpaqueIdentifier(granteeId)) {
    errors.push('pathParams.granteeId must be a safe opaque identifier.');
  }
  if (errors.length > 0) {
    return { ok: false, errors };
  }
  return {
    ok: true,
    value: {
      pathParams: {
        materialId: (materialId as string).trim(),
        granteeId: (granteeId as string).trim(),
      },
      query: {},
    },
  };
}

/** Validates output for syncnotes_revocar_permiso_material. */
export function validateSyncnotesRevokePermissionOutput(
  payload: unknown,
): G1ValidationResult<Record<string, unknown>> {
  const parsed = requireEnvelopeData(payload);
  if (!parsed.ok) {
    return parsed;
  }
  if (typeof parsed.value.data.revoked !== 'boolean') {
    return { ok: false, errors: ['output.data.revoked must be a boolean.'] };
  }
  return { ok: true, value: parsed.value.envelope };
}
