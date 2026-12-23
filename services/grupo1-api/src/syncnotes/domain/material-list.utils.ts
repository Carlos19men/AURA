import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
} from 'node:crypto';
import {
  ForbiddenException,
  UnprocessableEntityException,
} from '@nestjs/common';
import {
  AudienceType,
  MaterialVersionStatus,
  PermissionRole,
  Prisma,
  SourceType,
} from '@prisma/client';
import {
  DEFAULT_LIST_MATERIALS_LIMIT,
  ListMaterialsQueryDto,
  MAX_LIST_MATERIALS_LIMIT,
  MIN_LIST_MATERIALS_LIMIT,
  SYNCNOTES_MATERIAL_ACCESS_ROLES,
  SYNCNOTES_MATERIAL_FORMATS,
  SYNCNOTES_MATERIAL_SORT_FIELDS,
  SYNCNOTES_MATERIAL_SORT_ORDERS,
  SYNCNOTES_MATERIAL_SOURCE_TYPES,
  SYNCNOTES_MATERIAL_VERSION_STATUSES,
  SyncnotesMaterialAccessRoleFilter,
  SyncnotesMaterialFormat,
  SyncnotesMaterialSortField,
  SyncnotesMaterialSortOrder,
  SyncnotesMaterialSourceType,
  SyncnotesMaterialVersionStatus,
} from '../presentation/dto/list-materials.dto.js';

import {
  SyncnotesErrorCode,
  SyncnotesErrorMessage,
  SyncnotesErrorMessageBuilder,
  SyncnotesMaterialListLimits,
  SyncnotesParam,
  SyncnotesSortOrder,
  SyncnotesVersionStatusValue,
} from '../syncnotes.constants.js';

const CURSOR_VERSION = SyncnotesMaterialListLimits.CURSOR_VERSION;
const CURSOR_IV_BYTES = SyncnotesMaterialListLimits.CURSOR_IV_BYTES;
const CURSOR_AUTH_TAG_BYTES = SyncnotesMaterialListLimits.CURSOR_AUTH_TAG_BYTES;
const MAX_CURSOR_LENGTH = SyncnotesMaterialListLimits.MAX_CURSOR_LENGTH;
const MAX_IDENTIFIER_FILTER_LENGTH =
  SyncnotesMaterialListLimits.MAX_IDENTIFIER_FILTER_LENGTH;
const MAX_SEARCH_FILTER_LENGTH =
  SyncnotesMaterialListLimits.MAX_SEARCH_FILTER_LENGTH;
const FALLBACK_CURSOR_SECRET =
  SyncnotesMaterialListLimits.FALLBACK_CURSOR_SECRET;

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const VERSION_STATUS_TO_PRISMA: Record<
  SyncnotesMaterialVersionStatus,
  MaterialVersionStatus
> = {
  processing: MaterialVersionStatus.PROCESSING,
  ready: MaterialVersionStatus.READY,
  failed: MaterialVersionStatus.FAILED,
};

export const PRISMA_VERSION_STATUS_TO_DTO: Record<
  MaterialVersionStatus,
  SyncnotesMaterialVersionStatus
> = {
  [MaterialVersionStatus.PROCESSING]: SyncnotesVersionStatusValue.PROCESSING,
  [MaterialVersionStatus.READY]: SyncnotesVersionStatusValue.READY,
  [MaterialVersionStatus.FAILED]: SyncnotesVersionStatusValue.FAILED,
};

export interface ValidatedListMaterialsFilters {
  subjectId?: string;
  periodId?: string;
  format?: SyncnotesMaterialFormat;
  sourceType?: SyncnotesMaterialSourceType;
  documentId?: string;
  search?: string;
  accessRole?: SyncnotesMaterialAccessRoleFilter;
  versionStatus?: SyncnotesMaterialVersionStatus;
}

export interface ValidatedListMaterialsQuery
  extends ValidatedListMaterialsFilters {
  sortBy: SyncnotesMaterialSortField;
  sortOrder: SyncnotesMaterialSortOrder;
  limit: number;
  cursor?: string;
}

export interface MaterialListCursorPayload {
  v: 1;
  actorId: string;
  filterHash: string;
  sortBy: SyncnotesMaterialSortField;
  sortOrder: SyncnotesMaterialSortOrder;
  lastId: string;
  lastSortValue: string;
}

export function validateListMaterialsQuery(
  raw?: ListMaterialsQueryDto,
): ValidatedListMaterialsQuery {
  const input = (raw ?? {}) as Record<string, unknown>;

  const subjectId = parseOptionalTextFilter(
    input.subjectId,
    SyncnotesParam.SUBJECT_ID,
    MAX_IDENTIFIER_FILTER_LENGTH,
  );
  const periodId = parseOptionalTextFilter(
    input.periodId,
    SyncnotesParam.PERIOD_ID,
    MAX_IDENTIFIER_FILTER_LENGTH,
  );
  const documentId = parseOptionalTextFilter(
    input.documentId,
    SyncnotesParam.DOCUMENT_ID,
    MAX_IDENTIFIER_FILTER_LENGTH,
  );
  const search = parseOptionalTextFilter(
    input.search,
    SyncnotesParam.SEARCH,
    MAX_SEARCH_FILTER_LENGTH,
  );

  const format = parseOptionalEnumFilter(
    input.format,
    SyncnotesParam.FORMAT,
    SYNCNOTES_MATERIAL_FORMATS,
    (value) => value.toLowerCase(),
  );
  const sourceType = parseOptionalEnumFilter(
    input.sourceType,
    SyncnotesParam.SOURCE_TYPE,
    SYNCNOTES_MATERIAL_SOURCE_TYPES,
    (value) => value.toUpperCase(),
  );
  const accessRole = parseOptionalEnumFilter(
    input.accessRole,
    SyncnotesParam.ACCESS_ROLE,
    SYNCNOTES_MATERIAL_ACCESS_ROLES,
    (value) => value.toLowerCase(),
  );
  const versionStatus = parseOptionalEnumFilter(
    input.versionStatus,
    SyncnotesParam.VERSION_STATUS,
    SYNCNOTES_MATERIAL_VERSION_STATUSES,
    (value) => value.toLowerCase(),
  );

  const sortBy =
    parseOptionalEnumFilter(
      input.sortBy,
      SyncnotesParam.SORT_BY,
      SYNCNOTES_MATERIAL_SORT_FIELDS,
      (value) => value,
    ) ?? 'createdAt';
  const sortOrder =
    parseOptionalEnumFilter(
      input.sortOrder,
      SyncnotesParam.SORT_ORDER,
      SYNCNOTES_MATERIAL_SORT_ORDERS,
      (value) => value.toLowerCase(),
    ) ?? SyncnotesSortOrder.DESC;

  const limit = parseLimit(input.limit);
  const cursor = parseOptionalCursorInput(input.cursor);

  return {
    subjectId,
    periodId,
    format,
    sourceType,
    documentId,
    search,
    accessRole,
    versionStatus,
    sortBy,
    sortOrder,
    limit,
    cursor,
  };
}

export function computeMaterialListFilterHash(
  query: Pick<
    ValidatedListMaterialsQuery,
    | 'subjectId'
    | 'periodId'
    | 'format'
    | 'sourceType'
    | 'documentId'
    | 'search'
    | 'accessRole'
    | 'versionStatus'
    | 'sortBy'
    | 'sortOrder'
  >,
): string {
  const canonical = JSON.stringify({
    subjectId: query.subjectId ?? null,
    periodId: query.periodId ?? null,
    format: query.format ?? null,
    sourceType: query.sourceType ?? null,
    documentId: query.documentId ?? null,
    search: query.search ?? null,
    accessRole: query.accessRole ?? null,
    versionStatus: query.versionStatus ?? null,
    sortBy: query.sortBy,
    sortOrder: query.sortOrder,
  });

  return createHash('sha256').update(canonical, 'utf8').digest('hex');
}

export function encodeMaterialListCursor(
  payload: MaterialListCursorPayload,
  secretOverride?: string,
): string {
  const key = deriveCursorKey(secretOverride);
  const iv = randomBytes(CURSOR_IV_BYTES);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const plaintext = Buffer.from(JSON.stringify(payload), 'utf8');
  const encrypted = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const authTag = cipher.getAuthTag();

  return Buffer.concat([iv, authTag, encrypted]).toString('base64url');
}

export function decodeMaterialListCursor(
  cursor: string,
  secretOverride?: string,
): MaterialListCursorPayload {
  const trimmed = cursor.trim();
  if (
    trimmed.length === 0 ||
    trimmed.length > MAX_CURSOR_LENGTH ||
    !/^[A-Za-z0-9_-]+$/.test(trimmed)
  ) {
    throw createInvalidCursorException();
  }

  let raw: Buffer;
  try {
    raw = Buffer.from(trimmed, 'base64url');
  } catch {
    throw createInvalidCursorException();
  }

  if (raw.length <= CURSOR_IV_BYTES + CURSOR_AUTH_TAG_BYTES) {
    throw createInvalidCursorException();
  }

  const iv = raw.subarray(0, CURSOR_IV_BYTES);
  const authTag = raw.subarray(
    CURSOR_IV_BYTES,
    CURSOR_IV_BYTES + CURSOR_AUTH_TAG_BYTES,
  );
  const ciphertext = raw.subarray(CURSOR_IV_BYTES + CURSOR_AUTH_TAG_BYTES);

  let plaintext: string;
  try {
    const key = deriveCursorKey(secretOverride);
    const decipher = createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(authTag);
    plaintext = Buffer.concat([
      decipher.update(ciphertext),
      decipher.final(),
    ]).toString('utf8');
  } catch {
    throw createInvalidCursorException();
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(plaintext);
  } catch {
    throw createInvalidCursorException();
  }

  if (!isValidCursorPayload(parsed)) {
    throw createInvalidCursorException();
  }

  return parsed;
}

export function verifyMaterialListCursorBinding(
  cursor: MaterialListCursorPayload,
  expected: {
    actorId: string;
    filterHash: string;
    sortBy: SyncnotesMaterialSortField;
    sortOrder: SyncnotesMaterialSortOrder;
  },
): void {
  if (cursor.actorId !== expected.actorId) {
    throw new ForbiddenException({
      code: SyncnotesErrorCode.CURSOR_ACTOR_MISMATCH,
      message: SyncnotesErrorMessage.CURSOR_ACTOR_MISMATCH,
    });
  }

  if (
    cursor.filterHash !== expected.filterHash ||
    cursor.sortBy !== expected.sortBy ||
    cursor.sortOrder !== expected.sortOrder
  ) {
    throw new UnprocessableEntityException({
      code: SyncnotesErrorCode.CURSOR_STATE_MISMATCH,
      message: SyncnotesErrorMessage.CURSOR_STATE_MISMATCH,
    });
  }
}

export function buildMaterialFilterWhereClauses(
  query: ValidatedListMaterialsFilters,
  actorOwnerId: string,
): Prisma.StudyMaterialWhereInput[] {
  const clauses: Prisma.StudyMaterialWhereInput[] = [];

  if (query.subjectId !== undefined) {
    clauses.push({ subjectId: query.subjectId });
  }

  if (query.periodId !== undefined) {
    clauses.push({ periodId: query.periodId });
  }

  if (query.format !== undefined) {
    clauses.push({
      sources: {
        some: {
          label: {
            equals: query.format,
            mode: 'insensitive',
          },
        },
      },
    });
  }

  if (query.sourceType !== undefined) {
    clauses.push({
      sources: {
        some: {
          sourceType: query.sourceType as SourceType,
        },
      },
    });
  }

  if (query.documentId !== undefined) {
    clauses.push({
      sources: {
        some: {
          reference: query.documentId,
        },
      },
    });
  }

  if (query.search !== undefined) {
    clauses.push({
      title: {
        contains: query.search,
        mode: 'insensitive',
      },
    });
  }

  if (query.accessRole === 'owner') {
    clauses.push({ ownerId: actorOwnerId });
  } else if (query.accessRole === 'viewer') {
    clauses.push({
      AND: [
        { ownerId: { not: actorOwnerId } },
        {
          permissions: {
            some: {
              granteeId: actorOwnerId,
              audience: AudienceType.USER,
              role: PermissionRole.VIEWER,
            },
          },
        },
      ],
    });
  }

  if (query.versionStatus !== undefined) {
    clauses.push({
      versions: {
        some: {
          status: VERSION_STATUS_TO_PRISMA[query.versionStatus],
        },
      },
    });
  }

  return clauses;
}

export function buildMaterialCursorWhereClause(
  cursor: MaterialListCursorPayload,
): Prisma.StudyMaterialWhereInput {
  const comparison = cursor.sortOrder === SyncnotesSortOrder.ASC ? 'gt' : 'lt';

  if (cursor.sortBy === 'createdAt') {
    const boundaryDate = new Date(cursor.lastSortValue);
    return {
      OR: [
        { createdAt: { [comparison]: boundaryDate } },
        {
          AND: [
            { createdAt: boundaryDate },
            { id: { [comparison]: cursor.lastId } },
          ],
        },
      ],
    };
  }

  if (cursor.sortBy === 'updatedAt') {
    const boundaryDate = new Date(cursor.lastSortValue);
    return {
      OR: [
        { updatedAt: { [comparison]: boundaryDate } },
        {
          AND: [
            { updatedAt: boundaryDate },
            { id: { [comparison]: cursor.lastId } },
          ],
        },
      ],
    };
  }

  return {
    OR: [
      { title: { [comparison]: cursor.lastSortValue } },
      {
        AND: [
          { title: cursor.lastSortValue },
          { id: { [comparison]: cursor.lastId } },
        ],
      },
    ],
  };
}

export function buildMaterialOrderBy(
  sortBy: SyncnotesMaterialSortField,
  sortOrder: SyncnotesMaterialSortOrder,
): Prisma.StudyMaterialOrderByWithRelationInput[] {
  if (sortBy === 'updatedAt') {
    return [{ updatedAt: sortOrder }, { id: sortOrder }];
  }
  if (sortBy === 'title') {
    return [{ title: sortOrder }, { id: sortOrder }];
  }
  return [{ createdAt: sortOrder }, { id: sortOrder }];
}

export function extractSortCursorValue(
  material: { createdAt: Date; updatedAt: Date; title: string },
  sortBy: SyncnotesMaterialSortField,
): string {
  if (sortBy === 'updatedAt') {
    return material.updatedAt.toISOString();
  }
  if (sortBy === 'title') {
    return material.title;
  }
  return material.createdAt.toISOString();
}

function parseOptionalTextFilter(
  raw: unknown,
  field: string,
  maxLength: number,
): string | undefined {
  if (raw === undefined) {
    return undefined;
  }
  if (typeof raw !== 'string') {
    throw new UnprocessableEntityException({
      code: SyncnotesErrorCode.INVALID_FILTER,
      message: SyncnotesErrorMessageBuilder.filterNotString(field),
    });
  }
  const trimmed = raw.trim();
  if (trimmed.length === 0 || trimmed.length > maxLength) {
    throw new UnprocessableEntityException({
      code: SyncnotesErrorCode.INVALID_FILTER,
      message: SyncnotesErrorMessageBuilder.filterLength(field, maxLength),
    });
  }
  return trimmed;
}

function parseOptionalEnumFilter<T extends string>(
  raw: unknown,
  field: string,
  allowed: readonly T[],
  normalize: (value: string) => string,
): T | undefined {
  if (raw === undefined) {
    return undefined;
  }
  if (typeof raw !== 'string') {
    throw new UnprocessableEntityException({
      code: SyncnotesErrorCode.INVALID_FILTER,
      message: SyncnotesErrorMessageBuilder.filterAllowedValues(field, allowed),
    });
  }
  const normalized = normalize(raw.trim());
  if (!allowed.includes(normalized as T)) {
    throw new UnprocessableEntityException({
      code: SyncnotesErrorCode.INVALID_FILTER,
      message: SyncnotesErrorMessageBuilder.filterAllowedValues(field, allowed),
    });
  }
  return normalized as T;
}

function parseLimit(raw: unknown): number {
  if (raw === undefined) {
    return DEFAULT_LIST_MATERIALS_LIMIT;
  }

  let parsed: number;
  if (typeof raw === 'number') {
    parsed = raw;
  } else if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!/^\d+$/.test(trimmed)) {
      throw createInvalidLimitException();
    }
    parsed = Number(trimmed);
  } else {
    throw createInvalidLimitException();
  }

  if (
    !Number.isSafeInteger(parsed) ||
    parsed < MIN_LIST_MATERIALS_LIMIT ||
    parsed > MAX_LIST_MATERIALS_LIMIT
  ) {
    throw createInvalidLimitException();
  }

  return parsed;
}

function parseOptionalCursorInput(raw: unknown): string | undefined {
  if (raw === undefined) {
    return undefined;
  }
  if (typeof raw !== 'string') {
    throw createInvalidCursorException();
  }
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    throw createInvalidCursorException();
  }
  return trimmed;
}

function deriveCursorKey(secretOverride?: string): Buffer {
  const configured =
    secretOverride?.trim() ||
    process.env.SYNCNOTES_CURSOR_SECRET?.trim() ||
    FALLBACK_CURSOR_SECRET;

  return createHash('sha256')
    .update(`${SyncnotesMaterialListLimits.CURSOR_KEY_PREFIX}${configured}`, 'utf8')
    .digest();
}

function isValidCursorPayload(
  value: unknown,
): value is MaterialListCursorPayload {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return false;
  }

  const record = value as Record<string, unknown>;
  if (record.v !== CURSOR_VERSION) {
    return false;
  }
  if (
    typeof record.actorId !== 'string' ||
    record.actorId.trim().length === 0
  ) {
    return false;
  }
  if (
    typeof record.filterHash !== 'string' ||
    !/^[0-9a-f]{64}$/.test(record.filterHash)
  ) {
    return false;
  }
  if (
    typeof record.sortBy !== 'string' ||
    !SYNCNOTES_MATERIAL_SORT_FIELDS.includes(
      record.sortBy as SyncnotesMaterialSortField,
    )
  ) {
    return false;
  }
  if (
    typeof record.sortOrder !== 'string' ||
    !SYNCNOTES_MATERIAL_SORT_ORDERS.includes(
      record.sortOrder as SyncnotesMaterialSortOrder,
    )
  ) {
    return false;
  }
  if (typeof record.lastId !== 'string' || !UUID_REGEX.test(record.lastId)) {
    return false;
  }
  if (typeof record.lastSortValue !== 'string') {
    return false;
  }

  if (record.sortBy === 'createdAt' || record.sortBy === 'updatedAt') {
    const parsedDate = new Date(record.lastSortValue);
    if (Number.isNaN(parsedDate.getTime())) {
      return false;
    }
  }

  return true;
}

function createInvalidLimitException(): UnprocessableEntityException {
  return new UnprocessableEntityException({
    code: SyncnotesErrorCode.INVALID_LIMIT,
    message: SyncnotesErrorMessageBuilder.limitRange(
      MIN_LIST_MATERIALS_LIMIT,
      MAX_LIST_MATERIALS_LIMIT,
    ),
  });
}

function createInvalidCursorException(): UnprocessableEntityException {
  return new UnprocessableEntityException({
    code: SyncnotesErrorCode.INVALID_CURSOR,
    message: SyncnotesErrorMessage.INVALID_CURSOR,
  });
}
