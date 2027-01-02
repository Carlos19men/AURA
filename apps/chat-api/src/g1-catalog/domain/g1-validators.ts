import type { AuthenticatedUser } from '../../auth/domain/session.types.js';
import {
  FORBIDDEN_INPUT_KEYS,
  G1ValidationBounds,
  SAFE_OPAQUE_ID_PATTERN,
  SYNCACADEMIA_ACADEMIC_TIMEZONE,
  SYNCACADEMIA_ALLOWED_COMPLETENESS,
  SYNCACADEMIA_ALLOWED_FORMATS,
  SYNCACADEMIA_ALLOWED_PURPOSES,
  SYNCACADEMIA_ALLOWED_RESOURCE_KINDS,
  SYNCACADEMIA_ALLOWED_VALIDATION_SCOPES,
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

function validateSyncnotesEnvelope(
  payload: unknown,
  validateData: (data: Record<string, unknown>, errors: string[]) => void,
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
    validateData(data, errors);
  }

  if (!isPlainRecord(meta)) {
    errors.push('output.meta must be an object.');
  } else {
    requireNonEmptyString(meta, 'requestId', errors);
    requireNonEmptyString(meta, 'generatedAt', errors);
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

  if (errors.length > 0) {
    return { ok: false, errors };
  }
  return { ok: true, value: data as Record<string, unknown> };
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

const LOCAL_TIME_HHMM_PATTERN = /^([01][0-9]|2[0-3]):[0-5][0-9]$/;

function hasControlCharacter(value: string): boolean {
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code <= 0x1f || code === 0x7f) {
      return true;
    }
  }
  return false;
}

function validateStringArray(value: unknown, label: string, errors: string[]): void {
  if (!Array.isArray(value) || !value.every((entry) => typeof entry === 'string')) {
    errors.push(`${label} must be an array of strings.`);
  }
}

function validateResourceWeeklyWindow(window: unknown, label: string, errors: string[]): void {
  if (!isPlainRecord(window)) {
    errors.push(`${label} must be an object.`);
    return;
  }
  if (
    typeof window.dayOfWeek !== 'number' ||
    !Number.isInteger(window.dayOfWeek) ||
    window.dayOfWeek < 1 ||
    window.dayOfWeek > 7
  ) {
    errors.push(`${label}.dayOfWeek must be an integer between 1 and 7.`);
  }
  if (
    typeof window.startLocalTime !== 'string' ||
    !LOCAL_TIME_HHMM_PATTERN.test(window.startLocalTime)
  ) {
    errors.push(`${label}.startLocalTime must match HH:MM.`);
  }
  if (
    typeof window.endLocalTime !== 'string' ||
    !LOCAL_TIME_HHMM_PATTERN.test(window.endLocalTime)
  ) {
    errors.push(`${label}.endLocalTime must match HH:MM.`);
  }
  if (window.timeZone !== SYNCACADEMIA_ACADEMIC_TIMEZONE) {
    errors.push(`${label}.timeZone must be ${SYNCACADEMIA_ACADEMIC_TIMEZONE}.`);
  }
}

function validateResourceKnownException(exception: unknown, label: string, errors: string[]): void {
  if (!isPlainRecord(exception)) {
    errors.push(`${label} must be an object.`);
    return;
  }
  if (typeof exception.startAt !== 'string' || exception.startAt.trim().length === 0) {
    errors.push(`${label}.startAt must be a non-empty string.`);
  }
  if (typeof exception.endAt !== 'string' || exception.endAt.trim().length === 0) {
    errors.push(`${label}.endAt must be a non-empty string.`);
  }
  if (typeof exception.reason !== 'string' || exception.reason.trim().length === 0) {
    errors.push(`${label}.reason must be a non-empty string.`);
  }
}

function validateResourceSource(source: unknown, label: string, errors: string[]): void {
  if (!isPlainRecord(source)) {
    errors.push(`${label} must be an object.`);
    return;
  }
  if (typeof source.sourceId !== 'string' || source.sourceId.trim().length === 0) {
    errors.push(`${label}.sourceId must be a non-empty string.`);
  }
  if (typeof source.title !== 'string' || source.title.trim().length === 0) {
    errors.push(`${label}.title must be a non-empty string.`);
  }
  if (
    source.documentId !== null &&
    (typeof source.documentId !== 'string' || source.documentId.trim().length === 0)
  ) {
    errors.push(`${label}.documentId must be a non-empty string or null.`);
  }
  if (
    typeof source.version !== 'number' ||
    !Number.isInteger(source.version) ||
    source.version < 1
  ) {
    errors.push(`${label}.version must be an integer >= 1.`);
  }
  if (typeof source.reviewedAt !== 'string' || source.reviewedAt.trim().length === 0) {
    errors.push(`${label}.reviewedAt must be a non-empty string.`);
  }
  if (typeof source.validFrom !== 'string' || source.validFrom.trim().length === 0) {
    errors.push(`${label}.validFrom must be a non-empty string.`);
  }
  if (
    source.validUntil !== null &&
    (typeof source.validUntil !== 'string' || source.validUntil.trim().length === 0)
  ) {
    errors.push(`${label}.validUntil must be a non-empty string or null.`);
  }
  if (
    typeof source.validationScope !== 'string' ||
    !(SYNCACADEMIA_ALLOWED_VALIDATION_SCOPES as readonly string[]).includes(source.validationScope)
  ) {
    errors.push(
      `${label}.validationScope must be one of: ${SYNCACADEMIA_ALLOWED_VALIDATION_SCOPES.join(', ')}.`,
    );
  }
}

function validateResourceItem(item: unknown, index: number, errors: string[]): void {
  const prefix = `output.data.items[${index}]`;
  if (!isPlainRecord(item)) {
    errors.push(`${prefix} must be an object.`);
    return;
  }

  if (typeof item.resourceId !== 'string' || item.resourceId.trim().length === 0) {
    errors.push(`${prefix}.resourceId must be a non-empty string.`);
  }
  if (
    typeof item.kind !== 'string' ||
    !(SYNCACADEMIA_ALLOWED_RESOURCE_KINDS as readonly string[]).includes(item.kind)
  ) {
    errors.push(
      `${prefix}.kind must be one of: ${SYNCACADEMIA_ALLOWED_RESOURCE_KINDS.join(', ')}.`,
    );
  }
  if (typeof item.name !== 'string' || item.name.trim().length === 0) {
    errors.push(`${prefix}.name must be a non-empty string.`);
  }
  if (typeof item.campus !== 'string') {
    errors.push(`${prefix}.campus must be a string.`);
  }
  if (typeof item.location !== 'string') {
    errors.push(`${prefix}.location must be a string.`);
  }
  if (
    item.capacity !== undefined &&
    (typeof item.capacity !== 'number' || !Number.isInteger(item.capacity) || item.capacity < 0)
  ) {
    errors.push(`${prefix}.capacity must be a non-negative integer when provided.`);
  }

  validateStringArray(item.capabilities, `${prefix}.capabilities`, errors);
  validateStringArray(item.conditions, `${prefix}.conditions`, errors);

  if (!Array.isArray(item.weeklyWindows)) {
    errors.push(`${prefix}.weeklyWindows must be an array.`);
  } else {
    item.weeklyWindows.forEach((window, windowIdx) => {
      validateResourceWeeklyWindow(window, `${prefix}.weeklyWindows[${windowIdx}]`, errors);
    });
  }

  if (item.requiresOnSiteConfirmation !== true) {
    errors.push(`${prefix}.requiresOnSiteConfirmation must be true.`);
  }

  if (!Array.isArray(item.knownExceptions)) {
    errors.push(`${prefix}.knownExceptions must be an array.`);
  } else {
    item.knownExceptions.forEach((exception, exceptionIdx) => {
      validateResourceKnownException(
        exception,
        `${prefix}.knownExceptions[${exceptionIdx}]`,
        errors,
      );
    });
  }

  validateResourceSource(item.source, `${prefix}.source`, errors);
}

/** Validates input for syncacademia_consultar_recursos (GET /api/v1/syncacademia/recursos). */
export function validateSyncacademiaListResourcesInput(
  input: G1OperationInput,
): G1ValidationResult<ValidatedG1HttpInput> {
  const allowedQuery = ['kind', 'campus', 'capability', 'limit', 'cursor'] as const;
  const errors: string[] = [
    ...collectDisallowedKeys(input.pathParams, [], 'pathParams'),
    ...collectDisallowedKeys(input.query, allowedQuery, 'query'),
    ...collectDisallowedKeys(input.body, [], 'body'),
  ];

  const query: Record<string, string> = {};

  if (input.query?.kind !== undefined) {
    const kind = validateEnumString(
      input.query.kind,
      SYNCACADEMIA_ALLOWED_RESOURCE_KINDS,
      'query.kind',
      errors,
    );
    if (kind) {
      query.kind = kind;
    }
  }

  for (const filterKey of ['campus', 'capability'] as const) {
    const raw = input.query?.[filterKey];
    if (raw !== undefined) {
      if (typeof raw !== 'string') {
        errors.push(`query.${filterKey} must be a non-empty string.`);
      } else {
        const trimmed = raw.trim();
        if (
          trimmed.length === 0 ||
          trimmed.length > G1ValidationBounds.MAX_RESOURCE_FILTER_LENGTH ||
          hasControlCharacter(trimmed) ||
          UNSAFE_URL_SCHEME_PATTERN.test(trimmed)
        ) {
          errors.push(
            `query.${filterKey} must be a safe non-empty string up to ${G1ValidationBounds.MAX_RESOURCE_FILTER_LENGTH} characters.`,
          );
        } else {
          query[filterKey] = trimmed;
        }
      }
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
    if (limit !== undefined) {
      query.limit = String(limit);
    }
  }

  if (input.query?.cursor !== undefined) {
    const rawCursor = input.query.cursor;
    if (typeof rawCursor !== 'string') {
      errors.push('query.cursor must be a non-empty string.');
    } else {
      const trimmed = rawCursor.trim();
      if (
        trimmed.length === 0 ||
        trimmed.length > G1ValidationBounds.MAX_CURSOR_LENGTH ||
        hasControlCharacter(trimmed)
      ) {
        errors.push(
          `query.cursor must be a non-empty string up to ${G1ValidationBounds.MAX_CURSOR_LENGTH} characters.`,
        );
      } else {
        query.cursor = trimmed;
      }
    }
  }

  return errors.length > 0 ? { ok: false, errors } : { ok: true, value: { pathParams: {}, query } };
}

/** Validates output for syncacademia_consultar_recursos (200 ResourcePage + Meta envelope). */
export function validateSyncacademiaListResourcesOutput(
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
    if (!Array.isArray(data.items)) {
      errors.push('output.data.items must be an array.');
    } else {
      data.items.forEach((item, index) => {
        validateResourceItem(item, index, errors);
      });
    }

    if (!isPlainRecord(data.page)) {
      errors.push('output.data.page must be an object.');
    } else if (data.page.nextCursor !== null && typeof data.page.nextCursor !== 'string') {
      errors.push('output.data.page.nextCursor must be a string or null.');
    }
  }

  if (!isPlainRecord(meta)) {
    errors.push('output.meta must be an object.');
  } else {
    requireNonEmptyString(meta, 'requestId', errors);
    requireNonEmptyString(meta, 'generatedAt', errors);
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
        'nrc',
        'teacherName',
        'termCut',
        'topic',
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

  const nrc = validateOptionalStringField(input.body?.nrc, 'body.nrc', errors);
  const teacherName = validateOptionalStringField(
    input.body?.teacherName,
    'body.teacherName',
    errors,
  );
  const topic = validateOptionalStringField(input.body?.topic, 'body.topic', errors);
  const termCut =
    input.body?.termCut !== undefined
      ? validatePositiveInt(input.body.termCut, 1, 4, 'body.termCut', errors)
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
        ...(nrc !== undefined ? { nrc } : {}),
        ...(teacherName !== undefined ? { teacherName } : {}),
        ...(termCut !== undefined ? { termCut } : {}),
        ...(topic !== undefined ? { topic } : {}),
      },
    },
  };
}

/** Validates output for syncnotes_incorporar_material (202 Accepted envelope). */
export function validateSyncnotesImportMaterialOutput(
  payload: unknown,
): G1ValidationResult<Record<string, unknown>> {
  return validateSyncnotesEnvelope(payload, (data, errors) => {
    requireNonEmptyString(data, 'operationId', errors);
    requireNonEmptyString(data, 'status', errors);
    requireNonEmptyString(data, 'statusUrl', errors);
    requireNonEmptyString(data, 'materialId', errors);
  });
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

function validateOptionalStringField(
  raw: unknown,
  label: string,
  errors: string[],
): string | undefined {
  if (raw === undefined) {
    return undefined;
  }
  if (
    typeof raw !== 'string' ||
    raw.trim().length === 0 ||
    raw.trim().length > G1ValidationBounds.MAX_ID_LENGTH
  ) {
    errors.push(
      `${label} must be a non-empty string up to ${G1ValidationBounds.MAX_ID_LENGTH} characters.`,
    );
    return undefined;
  }
  return raw.trim();
}

function validateOptionalNullableInteger(
  obj: Record<string, unknown>,
  field: string,
  errors: string[],
  prefix = 'output',
): void {
  const value = obj[field];
  if (
    value !== undefined &&
    value !== null &&
    (typeof value !== 'number' || !Number.isInteger(value))
  ) {
    errors.push(`${prefix}.${field} must be an integer, null, or undefined.`);
  }
}

function validateOptionalNullableString(
  obj: Record<string, unknown>,
  field: string,
  errors: string[],
  prefix = 'output',
): void {
  const value = obj[field];
  if (value !== undefined && value !== null && typeof value !== 'string') {
    errors.push(`${prefix}.${field} must be a string, null, or undefined.`);
  }
}

function validateOptionalBoolean(
  obj: Record<string, unknown>,
  field: string,
  errors: string[],
  prefix = 'output',
): void {
  const value = obj[field];
  if (value !== undefined && typeof value !== 'boolean') {
    errors.push(`${prefix}.${field} must be a boolean or undefined.`);
  }
}

/** Validates output for syncnotes_listar_materiales ({ data, meta } envelope). */
export function validateSyncnotesListMaterialsOutput(
  payload: unknown,
): G1ValidationResult<Record<string, unknown>> {
  return validateSyncnotesEnvelope(payload, (data, errors) => {
    if (!Array.isArray(data.items)) {
      errors.push('output.items must be an array.');
    } else {
      data.items.forEach((item, index) => {
        if (isPlainRecord(item)) {
          validateOptionalNullableString(item, 'contributorName', errors, `output.items[${index}]`);
          validateOptionalBoolean(item, 'ownedByMe', errors, `output.items[${index}]`);
          validateOptionalNullableString(item, 'nrc', errors, `output.items[${index}]`);
          validateOptionalNullableString(item, 'teacherName', errors, `output.items[${index}]`);
          validateOptionalNullableInteger(item, 'termCut', errors, `output.items[${index}]`);
          validateOptionalNullableString(item, 'topic', errors, `output.items[${index}]`);
        }
      });
    }
    if (typeof data.hasMore !== 'boolean') {
      errors.push('output.hasMore must be a boolean.');
    }
    if (data.nextCursor !== null && typeof data.nextCursor !== 'string') {
      errors.push('output.nextCursor must be a string or null.');
    }
  });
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

/** Validates output for syncnotes_consultar_material ({ data, meta } envelope). */
export function validateSyncnotesGetMaterialOutput(
  payload: unknown,
): G1ValidationResult<Record<string, unknown>> {
  return validateSyncnotesEnvelope(payload, (data, errors) => {
    requireNonEmptyString(data, 'materialId', errors);
    requireNonEmptyString(data, 'subjectId', errors);
    requireNonEmptyString(data, 'title', errors);
    requireNonEmptyString(data, 'status', errors);
    validateOptionalNullableString(data, 'contributorName', errors);
    validateOptionalBoolean(data, 'ownedByMe', errors);
    validateOptionalNullableString(data, 'nrc', errors);
    validateOptionalNullableString(data, 'teacherName', errors);
    validateOptionalNullableInteger(data, 'termCut', errors);
    validateOptionalNullableString(data, 'topic', errors);
  });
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

/** Validates output for syncnotes_retirar_material ({ data, meta } envelope). */
export function validateSyncnotesRetireMaterialOutput(
  payload: unknown,
): G1ValidationResult<Record<string, unknown>> {
  return validateSyncnotesEnvelope(payload, (data, errors) => {
    requireNonEmptyString(data, 'materialId', errors);
    requireNonEmptyString(data, 'status', errors);
    requireNonEmptyString(data, 'state', errors);
    if (typeof data.version !== 'number') {
      errors.push('output.version must be a number.');
    }
  });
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
      [
        'question',
        'subjectId',
        'periodId',
        'materialId',
        'maxCitations',
        'nrc',
        'teacherName',
        'termCut',
        'topic',
        'createdFrom',
        'createdTo',
      ],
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
  const nrc = validateOptionalStringField(input.body?.nrc, 'body.nrc', errors);
  const teacherName = validateOptionalStringField(
    input.body?.teacherName,
    'body.teacherName',
    errors,
  );
  const topic = validateOptionalStringField(input.body?.topic, 'body.topic', errors);
  const termCut =
    input.body?.termCut !== undefined
      ? validatePositiveInt(input.body.termCut, 1, 4, 'body.termCut', errors)
      : undefined;
  const createdFrom = validateOptionalStringField(
    input.body?.createdFrom,
    'body.createdFrom',
    errors,
  );
  const createdTo = validateOptionalStringField(input.body?.createdTo, 'body.createdTo', errors);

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
        ...(nrc !== undefined ? { nrc } : {}),
        ...(teacherName !== undefined ? { teacherName } : {}),
        ...(termCut !== undefined ? { termCut } : {}),
        ...(topic !== undefined ? { topic } : {}),
        ...(createdFrom !== undefined ? { createdFrom } : {}),
        ...(createdTo !== undefined ? { createdTo } : {}),
      },
    },
  };
}

/** Validates output for syncnotes_consultar_apuntes ({ data, meta } envelope). */
export function validateSyncnotesConsultNotesOutput(
  payload: unknown,
): G1ValidationResult<Record<string, unknown>> {
  return validateSyncnotesEnvelope(payload, (data, errors) => {
    requireNonEmptyString(data, 'answerStatus', errors);
    requireNonEmptyString(data, 'answer', errors);
    if (!Array.isArray(data.citations)) {
      errors.push('output.citations must be an array.');
    }
    if (!Array.isArray(data.limitations)) {
      errors.push('output.limitations must be an array.');
    }
  });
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

/** Validates output for syncnotes_consultar_operacion ({ data, meta } envelope). */
export function validateSyncnotesGetOperationOutput(
  payload: unknown,
): G1ValidationResult<Record<string, unknown>> {
  return validateSyncnotesEnvelope(payload, (data, errors) => {
    requireNonEmptyString(data, 'operationId', errors);
    requireNonEmptyString(data, 'status', errors);
    requireNonEmptyString(data, 'statusUrl', errors);
  });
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

/** Validates output for syncnotes_consultar_contenido ({ data, meta } envelope). */
export function validateSyncnotesGetMaterialContentOutput(
  payload: unknown,
): G1ValidationResult<Record<string, unknown>> {
  return validateSyncnotesEnvelope(payload, (data, errors) => {
    requireNonEmptyString(data, 'materialId', errors);
    if (!Array.isArray(data.blocks)) {
      errors.push('output.blocks must be an array.');
    }
    if (typeof data.blockCount !== 'number') {
      errors.push('output.blockCount must be a number.');
    }
    validateOptionalNullableString(data, 'contributorName', errors);
    validateOptionalBoolean(data, 'ownedByMe', errors);
    validateOptionalNullableString(data, 'nrc', errors);
    validateOptionalNullableString(data, 'teacherName', errors);
    validateOptionalNullableInteger(data, 'termCut', errors);
    validateOptionalNullableString(data, 'topic', errors);
  });
}

/** Validates input for syncacademia_consultar_catalogo (GET /api/v1/syncacademia/catalogo). */
export function validateSyncacademiaCatalogInput(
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
  return {
    ok: true,
    value: {
      pathParams: {},
      query: {},
    },
  };
}

/** Validates output for syncacademia_consultar_catalogo (200 OK envelope). */
export function validateSyncacademiaCatalogOutput(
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
    if (!Array.isArray(data.periods)) {
      errors.push('output.data.periods must be an array.');
    }
    if (!Array.isArray(data.subjects)) {
      errors.push('output.data.subjects must be an array.');
    }
  }

  if (!isPlainRecord(meta)) {
    errors.push('output.meta must be an object.');
  } else {
    requireNonEmptyString(meta, 'requestId', errors);
    requireNonEmptyString(meta, 'generatedAt', errors);
  }

  return errors.length > 0 ? { ok: false, errors } : { ok: true, value: root.value };
}

/** Checks the envelope of an administrative reference; Grupo 1 validates the record itself. */
export function validateSyncacademiaReferenceInput(
  input: G1OperationInput,
): G1ValidationResult<ValidatedG1HttpInput> {
  const errors: string[] = [
    ...collectDisallowedKeys(input.pathParams, ['referenceId'], 'pathParams'),
    ...collectDisallowedKeys(input.query, [], 'query'),
    ...collectDisallowedKeys(input.body, ['expectedVersion', 'kind', 'record'], 'body'),
  ];
  const referenceId = validateRequiredOpaqueId(
    input.pathParams,
    'referenceId',
    'pathParams',
    errors,
  );
  if (!isPlainRecord(input.body?.record)) {
    errors.push('body.record must be an object.');
  }
  return errors.length > 0
    ? { ok: false, errors }
    : { ok: true, value: { pathParams: { referenceId }, query: {}, body: input.body } };
}

/** Validates output for syncacademia_mantener_referencia ({ data, meta } envelope). */
export function validateSyncacademiaReferenceOutput(
  payload: unknown,
): G1ValidationResult<Record<string, unknown>> {
  const errors: string[] = [];
  const data = isPlainRecord(payload) && isPlainRecord(payload.data) ? payload.data : {};
  requireNonEmptyString(data, 'referenceId', errors);
  if (typeof data.version !== 'number') {
    errors.push('output.version must be a number.');
  }
  return errors.length > 0 ? { ok: false, errors } : { ok: true, value: data };
}
