import { createHash } from 'node:crypto';
import { UnprocessableEntityException } from '@nestjs/common';
import { OperationStatus, OperationType, Prisma } from '@prisma/client';
import {
  PRISMA_UNIQUE_CONSTRAINT_ERROR_CODE,
  SyncnotesErrorCode,
  SyncnotesErrorMessage,
  SyncnotesErrorMessageBuilder,
  SyncnotesOperationName,
  SyncnotesProblemDefaults,
} from '../syncnotes.constants.js';
import type { ValidatedImportMaterial } from './import-validation.js';
import {
  getIdempotencyKeyMaxLength,
  getIdempotencyWindowMs,
  getRequireIdempotencyKey,
} from '../infrastructure/syncnotes.config.js';

export interface CanonicalImportRequest {
  operation: 'import';
  ownerId: string;
  documentId: string;
  subjectId: string;
  periodId: string;
  purpose: string;
  fileName: string;
  fileSize: number;
  format: string;
  mediaType: string;
  extension: string;
  title: string;
  declaredMetadata: unknown;
}

export interface PersistedImportOperationForIdempotency {
  id: string;
  materialId: string;
  operationType: OperationType;
  status: OperationStatus;
  idempotencyKey: string | null;
  retentionUntil: Date | null;
  createdAt: Date;
  material?: {
    id: string;
    ownerId: string;
    subjectId: string;
    periodId: string;
    title: string;
    sources?: Array<{
      reference: string | null;
      label: string | null;
      metadata: Prisma.JsonValue | null;
    }>;
  } | null;
}

/**
 * Parses and validates an optional (or env-required) `Idempotency-Key` header.
 */
export function parseWriteIdempotencyKey(
  rawHeader: string | string[] | undefined,
  options?: {
    required?: boolean;
  },
): string | null {
  const isRequired = options?.required ?? getRequireIdempotencyKey();

  if (rawHeader === undefined) {
    if (isRequired) {
      throw new UnprocessableEntityException({
        code: SyncnotesErrorCode.IDEMPOTENCY_KEY_REQUIRED,
        message: SyncnotesErrorMessage.IDEMPOTENCY_KEY_REQUIRED,
      });
    }
    return null;
  }

  const maxLength = getIdempotencyKeyMaxLength();

  if (typeof rawHeader !== 'string') {
    throw new UnprocessableEntityException({
      code: SyncnotesErrorCode.INVALID_IDEMPOTENCY_KEY,
      message: SyncnotesErrorMessageBuilder.idempotencyKeyNotString(maxLength),
    });
  }

  const trimmed = rawHeader.trim();
  if (
    trimmed.length === 0 ||
    trimmed.length > maxLength ||
    hasControlCharacters(trimmed)
  ) {
    throw new UnprocessableEntityException({
      code: SyncnotesErrorCode.INVALID_IDEMPOTENCY_KEY,
      message: SyncnotesErrorMessageBuilder.idempotencyKeyInvalid(maxLength),
    });
  }

  return trimmed;
}

/**
 * Checks whether an existing `ProcessingOperation` is still within the active
 * idempotency window at `now`. In-flight operations (`QUEUED` / `PROCESSING`)
 * never expire their idempotency key while running.
 */
export function isOperationIdempotencyWindowActive(
  operation: {
    status?: OperationStatus | null;
    createdAt?: Date | null;
  },
  now: Date,
  windowMs = getIdempotencyWindowMs(),
): boolean {
  if (
    !operation.status ||
    operation.status === OperationStatus.QUEUED ||
    operation.status === OperationStatus.PROCESSING
  ) {
    return true;
  }

  if (!(operation.createdAt instanceof Date)) {
    return true;
  }

  return now.getTime() < operation.createdAt.getTime() + windowMs;
}

/**
 * Computes a deterministic SHA-256 fingerprint for a validated import request,
 * normalized by canonical owner UUID and recursively sorted JSON metadata.
 */
export function computeCanonicalImportFingerprint(
  ownerUuid: string,
  validated: ValidatedImportMaterial,
): string {
  const canonical: CanonicalImportRequest = {
    operation: SyncnotesOperationName.IMPORT,
    ownerId: ownerUuid.trim(),
    documentId: validated.documentId,
    subjectId: validated.subjectId,
    periodId: validated.periodId,
    purpose: validated.purpose,
    fileName: validated.fileName,
    fileSize: validated.fileSize,
    format: validated.format,
    mediaType: validated.mediaType,
    extension: validated.extension,
    title: validated.title,
    declaredMetadata: validated.metadata ?? null,
  };

  return hashCanonicalPayload(canonical);
}

/**
 * Reconstructs the canonical import fingerprint from an existing persisted
 * `ProcessingOperation` + `StudyMaterial` + primary `Source` without requiring
 * any schema changes. Returns `null` if the operation is not an `INGEST`
 * operation or lacks persisted import metadata.
 */
export function extractCanonicalImportFingerprintFromOperation(
  operation: PersistedImportOperationForIdempotency,
): string | null {
  if (operation.operationType !== OperationType.INGEST) {
    return null;
  }

  const material = operation.material;
  const source = material?.sources?.[0];
  if (!material || !source || typeof source.reference !== 'string') {
    return null;
  }

  const metadata = asPlainObject(source.metadata);
  if (!metadata) {
    return null;
  }

  const {
    purpose,
    fileName,
    fileSize,
    format,
    mediaType,
    extension,
    declaredMetadata,
  } = metadata;

  if (
    typeof purpose !== 'string' ||
    typeof fileName !== 'string' ||
    typeof fileSize !== 'number' ||
    typeof format !== 'string' ||
    typeof mediaType !== 'string' ||
    typeof extension !== 'string'
  ) {
    return null;
  }

  const canonical: CanonicalImportRequest = {
    operation: SyncnotesOperationName.IMPORT,
    ownerId: material.ownerId.trim(),
    documentId: source.reference.trim(),
    subjectId: material.subjectId.trim(),
    periodId: material.periodId.trim(),
    purpose,
    fileName,
    fileSize,
    format,
    mediaType,
    extension,
    title: material.title.trim(),
    declaredMetadata: declaredMetadata === undefined ? null : declaredMetadata,
  };

  return hashCanonicalPayload(canonical);
}

/**
 * Detects Prisma unique constraint violations (`P2002`) targeting
 * `ProcessingOperation.idempotencyKey` (`idempotency_key`).
 */
export function isIdempotencyKeyUniqueViolation(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) {
    return false;
  }

  const record = error as {
    code?: unknown;
    meta?: { target?: unknown };
  };

  if (record.code !== PRISMA_UNIQUE_CONSTRAINT_ERROR_CODE) {
    return false;
  }

  const target = record.meta?.target;
  if (Array.isArray(target)) {
    return target.some(
      (field) =>
        typeof field === 'string' &&
        (field === 'idempotencyKey' || field === 'idempotency_key'),
    );
  }
  if (typeof target === 'string') {
    return (
      target.includes('idempotencyKey') || target.includes('idempotency_key')
    );
  }

  return true;
}

export function stableStringify(value: unknown): string {
  if (value === null || value === undefined) {
    return 'null';
  }
  if (typeof value === 'number') {
    return Number.isFinite(value) ? JSON.stringify(value) : 'null';
  }
  if (typeof value === 'boolean' || typeof value === 'string') {
    return JSON.stringify(value);
  }
  if (value instanceof Date) {
    return JSON.stringify(value.toISOString());
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => stableStringify(item)).join(',')}]`;
  }
  if (typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, entryValue]) => entryValue !== undefined)
      .sort(([left], [right]) => left.localeCompare(right));
    return `{${entries
      .map(([key, entryValue]) => `${JSON.stringify(key)}:${stableStringify(entryValue)}`)
      .join(',')}}`;
  }
  if (typeof value === 'bigint') {
    return JSON.stringify(value.toString());
  }
  return 'null';
}

function hashCanonicalPayload(payload: CanonicalImportRequest): string {
  return createHash('sha256').update(stableStringify(payload)).digest('hex');
}

function asPlainObject(value: unknown): Record<string, unknown> | null {
  if (typeof value === 'object' && value !== null && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }
  return null;
}

function hasControlCharacters(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (
      code < SyncnotesProblemDefaults.CONTROL_CHAR_MAX ||
      code === SyncnotesProblemDefaults.DEL_CHAR_CODE
    ) {
      return true;
    }
  }
  return false;
}
