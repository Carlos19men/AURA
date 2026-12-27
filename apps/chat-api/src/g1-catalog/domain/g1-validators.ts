import type { AuthenticatedUser } from '../../auth/domain/session.types.js';
import {
  FORBIDDEN_INPUT_KEYS,
  G1ValidationBounds,
  SAFE_OPAQUE_ID_PATTERN,
  SYNCACADEMIA_ALLOWED_FORMATS,
  SYNCACADEMIA_ALLOWED_PURPOSES,
  SYNCNOTES_ALLOWED_ACCESS_ROLES,
  SYNCNOTES_ALLOWED_EXTENSIONS,
  SYNCNOTES_ALLOWED_FORMATS,
  SYNCNOTES_ALLOWED_MEDIA_TYPES,
  SYNCNOTES_ALLOWED_PURPOSES,
  SYNCNOTES_ALLOWED_SORT_FIELDS,
  SYNCNOTES_ALLOWED_SORT_ORDERS,
  SYNCNOTES_ALLOWED_SOURCE_TYPES,
  SYNCNOTES_ALLOWED_VERSION_STATUSES,
  UNSAFE_PATH_TOKENS,
  UNSAFE_URL_SCHEME_PATTERN,
} from '../g1-catalog.constants.js';
import type {
  G1OperationInput,
  G1ValidationResult,
  ValidatedG1HttpInput,
} from './g1-operation.types.js';

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Checks that a string is a safe opaque identifier and not a URL or traversal path. */
export function isSafeOpaqueIdentifier(value: unknown): value is string {
  if (typeof value !== 'string') {
    return false;
  }
  const trimmed = value.trim();
  if (
    trimmed.length < G1ValidationBounds.MIN_ID_LENGTH ||
    trimmed.length > G1ValidationBounds.MAX_ID_LENGTH
  ) {
    return false;
  }
  if (UNSAFE_URL_SCHEME_PATTERN.test(trimmed)) {
    return false;
  }
  for (const token of UNSAFE_PATH_TOKENS) {
    if (trimmed.includes(token)) {
      return false;
    }
  }
  return SAFE_OPAQUE_ID_PATTERN.test(trimmed);
}

/** Validates a server-configured base URL ensuring http(s) scheme with no credentials/query/hash. */
export function validateConfiguredBaseUrl(rawUrl: string | undefined): G1ValidationResult<URL> {
  if (!rawUrl || !rawUrl.trim()) {
    return { ok: false, errors: ['Base URL is not configured.'] };
  }
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    return { ok: false, errors: ['Base URL is not a valid URL.'] };
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { ok: false, errors: ['Base URL protocol must be http: or https:.'] };
  }
  if (parsed.username || parsed.password) {
    return { ok: false, errors: ['Base URL must not embed credentials.'] };
  }
  if (parsed.search || parsed.hash) {
    return { ok: false, errors: ['Base URL must not include query parameters or hash fragments.'] };
  }
  return { ok: true, value: parsed };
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

function validateRequiredOpaqueId(
  record: Record<string, unknown> | undefined,
  field: string,
  section: string,
  errors: string[],
): string {
  const raw = record?.[field];
  if (!isSafeOpaqueIdentifier(raw)) {
    errors.push(`${section}.${field} must be a safe opaque identifier (not a URL or path).`);
    return '';
  }
  return raw.trim();
}

function validateOptionalOpaqueId(
  record: Record<string, unknown> | undefined,
  field: string,
  section: string,
  errors: string[],
): string | undefined {
  if (record?.[field] === undefined) {
    return undefined;
  }
  const raw = record[field];
  if (!isSafeOpaqueIdentifier(raw)) {
    errors.push(`${section}.${field} must be a safe opaque identifier (not a URL or path).`);
    return undefined;
  }
  return raw.trim();
}

function validateEnumString(
  raw: unknown,
  allowed: readonly string[],
  label: string,
  errors: string[],
): string | undefined {
  if (typeof raw !== 'string' || !allowed.includes(raw)) {
    errors.push(`${label} must be one of: ${allowed.join(', ')}.`);
    return undefined;
  }
  return raw;
}

function validatePositiveInt(
  raw: unknown,
  min: number,
  max: number,
  label: string,
  errors: string[],
): number | undefined {
  const num = typeof raw === 'string' && raw.trim() !== '' ? Number(raw) : raw;
  if (typeof num !== 'number' || !Number.isInteger(num) || num < min || num > max) {
    errors.push(`${label} must be an integer between ${min} and ${max}.`);
    return undefined;
  }
  return num;
}

function requireObjectPayload(payload: unknown): G1ValidationResult<Record<string, unknown>> {
  if (!isPlainRecord(payload)) {
    return { ok: false, errors: ['Response payload must be a JSON object.'] };
  }
  return { ok: true, value: payload };
}

function requireNonEmptyString(
  obj: Record<string, unknown>,
  field: string,
  errors: string[],
): void {
  if (typeof obj[field] !== 'string' || obj[field].trim().length === 0) {
    errors.push(`output.${field} must be a non-empty string.`);
  }
}

/** Validates input for syncacademia_importar_horario (POST /api/v1/syncacademia/importaciones/horario). */
export function validateSyncacademiaImportScheduleInput(
  input: G1OperationInput,
): G1ValidationResult<ValidatedG1HttpInput> {
  const errors: string[] = [
    ...collectDisallowedKeys(input.pathParams, [], 'pathParams'),
    ...collectDisallowedKeys(input.query, [], 'query'),
    ...collectDisallowedKeys(
      input.body,
      ['documentId', 'periodId', 'purpose', 'declaredFormat', 'metadata'],
      'body',
    ),
  ];

  const documentId = validateRequiredOpaqueId(input.body, 'documentId', 'body', errors);
  const periodId = validateRequiredOpaqueId(input.body, 'periodId', 'body', errors);
  const purpose = validateEnumString(
    input.body?.purpose,
    SYNCACADEMIA_ALLOWED_PURPOSES,
    'body.purpose',
    errors,
  );
  const declaredFormat = validateEnumString(
    input.body?.declaredFormat,
    SYNCACADEMIA_ALLOWED_FORMATS,
    'body.declaredFormat',
    errors,
  );

  if (input.body?.metadata !== undefined && !isPlainRecord(input.body.metadata)) {
    errors.push('body.metadata must be a JSON object.');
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
        documentId,
        periodId,
        purpose,
        declaredFormat,
        ...(input.body?.metadata !== undefined ? { metadata: input.body.metadata } : {}),
      },
    },
  };
}

/** Validates output for syncacademia_importar_horario (202 Accepted envelope). */
export function validateSyncacademiaImportScheduleOutput(
  payload: unknown,
): G1ValidationResult<Record<string, unknown>> {
  const root = requireObjectPayload(payload);
  if (!root.ok) {
    return root;
  }
  const errors: string[] = [];
  const data = root.value.data;
  const meta = root.value.meta;

  if (!isPlainRecord(data)) {
    errors.push('output.data must be an object.');
  } else {
    requireNonEmptyString(data, 'operationId', errors);
    requireNonEmptyString(data, 'status', errors);
    requireNonEmptyString(data, 'statusUrl', errors);
  }
  if (!isPlainRecord(meta)) {
    errors.push('output.meta must be an object.');
  } else {
    requireNonEmptyString(meta, 'requestId', errors);
    requireNonEmptyString(meta, 'generatedAt', errors);
  }

  return errors.length > 0 ? { ok: false, errors } : { ok: true, value: root.value };
}

/** Validates input for syncnotes_incorporar_material and injects authenticated ownerId. */
export function validateSyncnotesImportMaterialInput(
  input: G1OperationInput,
  user: AuthenticatedUser,
): G1ValidationResult<ValidatedG1HttpInput> {
  const errors: string[] = [
    ...collectDisallowedKeys(input.pathParams, [], 'pathParams'),
    ...collectDisallowedKeys(input.query, [], 'query'),
    ...collectDisallowedKeys(
      input.body,
      [
        'documentId',
        'subjectId',
        'periodId',
        'purpose',
        'fileName',
        'fileSize',
        'mediaType',
        'extension',
        'metadata',
      ],
      'body',
    ),
  ];

  const documentId = validateRequiredOpaqueId(input.body, 'documentId', 'body', errors);
  const subjectId = validateRequiredOpaqueId(input.body, 'subjectId', 'body', errors);
  const periodId = validateRequiredOpaqueId(input.body, 'periodId', 'body', errors);
  const purpose = validateEnumString(
    input.body?.purpose,
    SYNCNOTES_ALLOWED_PURPOSES,
    'body.purpose',
    errors,
  );

  const fileName = input.body?.fileName;
  if (
    typeof fileName !== 'string' ||
    fileName.trim().length === 0 ||
    fileName.includes('/') ||
    fileName.includes('\\') ||
    fileName.includes('..')
  ) {
    errors.push('body.fileName must be a safe file name without paths or traversal.');
  }

  const fileSize = validatePositiveInt(
    input.body?.fileSize,
    G1ValidationBounds.MIN_FILE_SIZE_BYTES,
    G1ValidationBounds.MAX_FILE_SIZE_BYTES,
    'body.fileSize',
    errors,
  );

  const mediaType =
    input.body?.mediaType !== undefined
      ? validateEnumString(
          input.body.mediaType,
          SYNCNOTES_ALLOWED_MEDIA_TYPES,
          'body.mediaType',
          errors,
        )
      : undefined;

  const extension =
    input.body?.extension !== undefined
      ? validateEnumString(
          input.body.extension,
          SYNCNOTES_ALLOWED_EXTENSIONS,
          'body.extension',
          errors,
        )
      : undefined;

  if (mediaType === undefined && extension === undefined) {
    errors.push('At least one of body.mediaType or body.extension must be provided.');
  }

  if (input.body?.metadata !== undefined && !isPlainRecord(input.body.metadata)) {
    errors.push('body.metadata must be a JSON object.');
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
        documentId,
        ownerId: user.userId,
        subjectId,
        periodId,
        purpose,
        fileName: (fileName as string).trim(),
        fileSize,
        ...(mediaType !== undefined ? { mediaType } : {}),
        ...(extension !== undefined ? { extension } : {}),
        ...(input.body?.metadata !== undefined ? { metadata: input.body.metadata } : {}),
      },
    },
  };
}

/** Validates output for syncnotes_incorporar_material (202 Accepted). */
export function validateSyncnotesImportMaterialOutput(
  payload: unknown,
): G1ValidationResult<Record<string, unknown>> {
  const root = requireObjectPayload(payload);
  if (!root.ok) {
    return root;
  }
  const errors: string[] = [];
  requireNonEmptyString(root.value, 'operationId', errors);
  requireNonEmptyString(root.value, 'status', errors);
  requireNonEmptyString(root.value, 'statusUrl', errors);
  requireNonEmptyString(root.value, 'materialId', errors);
  return errors.length > 0 ? { ok: false, errors } : { ok: true, value: root.value };
}

/** Validates input for syncnotes_listar_materiales (GET /api/v1/syncnotes/materials). */
export function validateSyncnotesListMaterialsInput(
  input: G1OperationInput,
): G1ValidationResult<ValidatedG1HttpInput> {
  const allowedQuery = [
    'subjectId',
    'periodId',
    'format',
    'sourceType',
    'documentId',
    'search',
    'accessRole',
    'versionStatus',
    'sortBy',
    'sortOrder',
    'limit',
    'cursor',
  ] as const;

  const errors: string[] = [
    ...collectDisallowedKeys(input.pathParams, [], 'pathParams'),
    ...collectDisallowedKeys(input.query, allowedQuery, 'query'),
    ...collectDisallowedKeys(input.body, [], 'body'),
  ];

  const query: Record<string, string> = {};
  const subjectId = validateOptionalOpaqueId(input.query, 'subjectId', 'query', errors);
  if (subjectId) query.subjectId = subjectId;

  const periodId = validateOptionalOpaqueId(input.query, 'periodId', 'query', errors);
  if (periodId) query.periodId = periodId;

  const documentId = validateOptionalOpaqueId(input.query, 'documentId', 'query', errors);
  if (documentId) query.documentId = documentId;

  if (input.query?.format !== undefined) {
    const format = validateEnumString(
      input.query.format,
      SYNCNOTES_ALLOWED_FORMATS,
      'query.format',
      errors,
    );
    if (format) query.format = format;
  }
  if (input.query?.sourceType !== undefined) {
    const sourceType = validateEnumString(
      input.query.sourceType,
      SYNCNOTES_ALLOWED_SOURCE_TYPES,
      'query.sourceType',
      errors,
    );
    if (sourceType) query.sourceType = sourceType;
  }
  if (input.query?.accessRole !== undefined) {
    const accessRole = validateEnumString(
      input.query.accessRole,
      SYNCNOTES_ALLOWED_ACCESS_ROLES,
      'query.accessRole',
      errors,
    );
    if (accessRole) query.accessRole = accessRole;
  }
  if (input.query?.versionStatus !== undefined) {
    const versionStatus = validateEnumString(
      input.query.versionStatus,
      SYNCNOTES_ALLOWED_VERSION_STATUSES,
      'query.versionStatus',
      errors,
    );
    if (versionStatus) query.versionStatus = versionStatus;
  }
  if (input.query?.sortBy !== undefined) {
    const sortBy = validateEnumString(
      input.query.sortBy,
      SYNCNOTES_ALLOWED_SORT_FIELDS,
      'query.sortBy',
      errors,
    );
    if (sortBy) query.sortBy = sortBy;
  }
  if (input.query?.sortOrder !== undefined) {
    const sortOrder = validateEnumString(
      input.query.sortOrder,
      SYNCNOTES_ALLOWED_SORT_ORDERS,
      'query.sortOrder',
      errors,
    );
    if (sortOrder) query.sortOrder = sortOrder;
  }
  if (input.query?.search !== undefined) {
    if (
      typeof input.query.search !== 'string' ||
      input.query.search.trim().length === 0 ||
      input.query.search.length > G1ValidationBounds.MAX_SEARCH_LENGTH
    ) {
      errors.push(
        `query.search must be a non-empty string up to ${G1ValidationBounds.MAX_SEARCH_LENGTH} characters.`,
      );
    } else {
      query.search = input.query.search.trim();
    }
  }
  if (input.query?.limit !== undefined) {
    const limit = validatePositiveInt(
      input.query.limit,
      G1ValidationBounds.MIN_LIST_LIMIT,
      G1ValidationBounds.MAX_LIST_LIMIT,
      'query.limit',
      errors,
    );
    if (limit !== undefined) query.limit = String(limit);
  }
  if (input.query?.cursor !== undefined) {
    if (typeof input.query.cursor !== 'string' || input.query.cursor.trim().length === 0) {
      errors.push('query.cursor must be a non-empty string.');
    } else {
      query.cursor = input.query.cursor.trim();
    }
  }

  return errors.length > 0 ? { ok: false, errors } : { ok: true, value: { pathParams: {}, query } };
}

/** Validates output for syncnotes_listar_materiales. */
export function validateSyncnotesListMaterialsOutput(
  payload: unknown,
): G1ValidationResult<Record<string, unknown>> {
  const root = requireObjectPayload(payload);
  if (!root.ok) {
    return root;
  }
  const errors: string[] = [];
  if (!Array.isArray(root.value.items)) {
    errors.push('output.items must be an array.');
  }
  if (typeof root.value.hasMore !== 'boolean') {
    errors.push('output.hasMore must be a boolean.');
  }
  if (root.value.nextCursor !== null && typeof root.value.nextCursor !== 'string') {
    errors.push('output.nextCursor must be a string or null.');
  }
  return errors.length > 0 ? { ok: false, errors } : { ok: true, value: root.value };
}

/** Validates input for syncnotes_consultar_material (GET /api/v1/syncnotes/materials/:materialId). */
export function validateSyncnotesGetMaterialInput(
  input: G1OperationInput,
): G1ValidationResult<ValidatedG1HttpInput> {
  const errors: string[] = [
    ...collectDisallowedKeys(input.pathParams, ['materialId'], 'pathParams'),
    ...collectDisallowedKeys(input.query, [], 'query'),
    ...collectDisallowedKeys(input.body, [], 'body'),
  ];
  const materialId = validateRequiredOpaqueId(input.pathParams, 'materialId', 'pathParams', errors);
  return errors.length > 0
    ? { ok: false, errors }
    : { ok: true, value: { pathParams: { materialId }, query: {} } };
}

/** Validates output for syncnotes_consultar_material. */
export function validateSyncnotesGetMaterialOutput(
  payload: unknown,
): G1ValidationResult<Record<string, unknown>> {
  const root = requireObjectPayload(payload);
  if (!root.ok) {
    return root;
  }
  const errors: string[] = [];
  requireNonEmptyString(root.value, 'materialId', errors);
  requireNonEmptyString(root.value, 'subjectId', errors);
  requireNonEmptyString(root.value, 'title', errors);
  requireNonEmptyString(root.value, 'status', errors);
  return errors.length > 0 ? { ok: false, errors } : { ok: true, value: root.value };
}

/** Validates input for syncnotes_retirar_material (DELETE /api/v1/syncnotes/materials/:materialId). */
export function validateSyncnotesRetireMaterialInput(
  input: G1OperationInput,
): G1ValidationResult<ValidatedG1HttpInput> {
  const errors: string[] = [
    ...collectDisallowedKeys(input.pathParams, ['materialId'], 'pathParams'),
    ...collectDisallowedKeys(input.query, ['expectedVersion', 'confirm'], 'query'),
    ...collectDisallowedKeys(input.body, [], 'body'),
  ];
  const materialId = validateRequiredOpaqueId(input.pathParams, 'materialId', 'pathParams', errors);
  const expectedVersion = validatePositiveInt(
    input.query?.expectedVersion,
    G1ValidationBounds.MIN_VERSION_NUMBER,
    Number.MAX_SAFE_INTEGER,
    'query.expectedVersion',
    errors,
  );
  const query: Record<string, string> = {};
  if (expectedVersion !== undefined) {
    query.expectedVersion = String(expectedVersion);
  }
  if (input.query?.confirm !== undefined) {
    if (input.query.confirm !== true && input.query.confirm !== 'true') {
      errors.push('query.confirm must be true when provided.');
    } else {
      query.confirm = 'true';
    }
  }
  return errors.length > 0
    ? { ok: false, errors }
    : { ok: true, value: { pathParams: { materialId }, query } };
}

/** Validates output for syncnotes_retirar_material. */
export function validateSyncnotesRetireMaterialOutput(
  payload: unknown,
): G1ValidationResult<Record<string, unknown>> {
  const root = requireObjectPayload(payload);
  if (!root.ok) {
    return root;
  }
  const errors: string[] = [];
  requireNonEmptyString(root.value, 'materialId', errors);
  requireNonEmptyString(root.value, 'status', errors);
  requireNonEmptyString(root.value, 'state', errors);
  if (typeof root.value.version !== 'number') {
    errors.push('output.version must be a number.');
  }
  return errors.length > 0 ? { ok: false, errors } : { ok: true, value: root.value };
}

/** Validates input for syncnotes_consultar_apuntes (POST /api/v1/syncnotes/consultas). */
export function validateSyncnotesConsultNotesInput(
  input: G1OperationInput,
): G1ValidationResult<ValidatedG1HttpInput> {
  const errors: string[] = [
    ...collectDisallowedKeys(input.pathParams, [], 'pathParams'),
    ...collectDisallowedKeys(input.query, [], 'query'),
    ...collectDisallowedKeys(
      input.body,
      ['question', 'subjectId', 'periodId', 'materialId', 'maxCitations'],
      'body',
    ),
  ];

  const question = input.body?.question;
  if (
    typeof question !== 'string' ||
    question.trim().length === 0 ||
    question.trim().length > G1ValidationBounds.MAX_QUESTION_LENGTH
  ) {
    errors.push(
      `body.question must be a non-empty string up to ${G1ValidationBounds.MAX_QUESTION_LENGTH} characters.`,
    );
  }

  const subjectId = validateOptionalOpaqueId(input.body, 'subjectId', 'body', errors);
  const periodId = validateOptionalOpaqueId(input.body, 'periodId', 'body', errors);
  const materialId = validateOptionalOpaqueId(input.body, 'materialId', 'body', errors);
  const maxCitations =
    input.body?.maxCitations !== undefined
      ? validatePositiveInt(
          input.body.maxCitations,
          G1ValidationBounds.MIN_CITATIONS,
          G1ValidationBounds.MAX_CITATIONS,
          'body.maxCitations',
          errors,
        )
      : undefined;

  if (errors.length > 0) {
    return { ok: false, errors };
  }

  return {
    ok: true,
    value: {
      pathParams: {},
      query: {},
      body: {
        question: (question as string).trim(),
        ...(subjectId !== undefined ? { subjectId } : {}),
        ...(periodId !== undefined ? { periodId } : {}),
        ...(materialId !== undefined ? { materialId } : {}),
        ...(maxCitations !== undefined ? { maxCitations } : {}),
      },
    },
  };
}

/** Validates output for syncnotes_consultar_apuntes. */
export function validateSyncnotesConsultNotesOutput(
  payload: unknown,
): G1ValidationResult<Record<string, unknown>> {
  const root = requireObjectPayload(payload);
  if (!root.ok) {
    return root;
  }
  const errors: string[] = [];
  requireNonEmptyString(root.value, 'answerStatus', errors);
  requireNonEmptyString(root.value, 'answer', errors);
  if (!Array.isArray(root.value.citations)) {
    errors.push('output.citations must be an array.');
  }
  if (!Array.isArray(root.value.limitations)) {
    errors.push('output.limitations must be an array.');
  }
  return errors.length > 0 ? { ok: false, errors } : { ok: true, value: root.value };
}

/** Validates input for syncnotes_consultar_operacion (GET /api/v1/syncnotes/operations/:operationId). */
export function validateSyncnotesGetOperationInput(
  input: G1OperationInput,
): G1ValidationResult<ValidatedG1HttpInput> {
  const errors: string[] = [
    ...collectDisallowedKeys(input.pathParams, ['operationId'], 'pathParams'),
    ...collectDisallowedKeys(input.query, [], 'query'),
    ...collectDisallowedKeys(input.body, [], 'body'),
  ];
  const operationId = validateRequiredOpaqueId(
    input.pathParams,
    'operationId',
    'pathParams',
    errors,
  );
  return errors.length > 0
    ? { ok: false, errors }
    : { ok: true, value: { pathParams: { operationId }, query: {} } };
}

/** Validates output for syncnotes_consultar_operacion. */
export function validateSyncnotesGetOperationOutput(
  payload: unknown,
): G1ValidationResult<Record<string, unknown>> {
  const root = requireObjectPayload(payload);
  if (!root.ok) {
    return root;
  }
  const errors: string[] = [];
  requireNonEmptyString(root.value, 'operationId', errors);
  requireNonEmptyString(root.value, 'status', errors);
  requireNonEmptyString(root.value, 'statusUrl', errors);
  return errors.length > 0 ? { ok: false, errors } : { ok: true, value: root.value };
}

/** Validates input for syncnotes_consultar_contenido (GET /api/v1/syncnotes/materials/:materialId/content). */
export function validateSyncnotesGetMaterialContentInput(
  input: G1OperationInput,
): G1ValidationResult<ValidatedG1HttpInput> {
  const errors: string[] = [
    ...collectDisallowedKeys(input.pathParams, ['materialId'], 'pathParams'),
    ...collectDisallowedKeys(input.query, ['versionId', 'versionNumber'], 'query'),
    ...collectDisallowedKeys(input.body, [], 'body'),
  ];
  const materialId = validateRequiredOpaqueId(input.pathParams, 'materialId', 'pathParams', errors);
  const query: Record<string, string> = {};

  const versionId = validateOptionalOpaqueId(input.query, 'versionId', 'query', errors);
  if (versionId) {
    query.versionId = versionId;
  }
  if (input.query?.versionNumber !== undefined) {
    const versionNumber = validatePositiveInt(
      input.query.versionNumber,
      G1ValidationBounds.MIN_VERSION_NUMBER,
      Number.MAX_SAFE_INTEGER,
      'query.versionNumber',
      errors,
    );
    if (versionNumber !== undefined) {
      query.versionNumber = String(versionNumber);
    }
  }
  if (query.versionId && query.versionNumber) {
    errors.push('query.versionId and query.versionNumber are mutually exclusive.');
  }

  return errors.length > 0
    ? { ok: false, errors }
    : { ok: true, value: { pathParams: { materialId }, query } };
}

/** Validates output for syncnotes_consultar_contenido. */
export function validateSyncnotesGetMaterialContentOutput(
  payload: unknown,
): G1ValidationResult<Record<string, unknown>> {
  const root = requireObjectPayload(payload);
  if (!root.ok) {
    return root;
  }
  const errors: string[] = [];
  requireNonEmptyString(root.value, 'materialId', errors);
  if (!Array.isArray(root.value.blocks)) {
    errors.push('output.blocks must be an array.');
  }
  if (typeof root.value.blockCount !== 'number') {
    errors.push('output.blockCount must be a number.');
  }
  return errors.length > 0 ? { ok: false, errors } : { ok: true, value: root.value };
}
