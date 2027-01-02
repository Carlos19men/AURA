import { SYNCNOTES_ALLOWED_PURPOSES } from '../../g1-catalog/g1-catalog.constants.js';
import {
  DEFAULT_NOTES_IMPORT_PURPOSE,
  NotesImportStatus,
} from '../conversations.constants.js';
import type { ImportReferenceRecord, PublicImportReference } from './conversations.types.js';
import { isSafeCitationUrl } from './notes-consultation.sanitizer.js';

export type SyncnotesImportPurpose = (typeof SYNCNOTES_ALLOWED_PURPOSES)[number];

const ALLOWED_SYNCNOTES_PURPOSE_SET = new Set<string>(SYNCNOTES_ALLOWED_PURPOSES);
const ALLOWED_IMPORT_STATUS_SET = new Set<string>(Object.values(NotesImportStatus));

const MAX_ERROR_CODE_LENGTH = 128;
const MAX_ERROR_MESSAGE_LENGTH = 500;

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function stripControlCharacters(value: string): string {
  let result = '';
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code > 0x1f && code !== 0x7f) {
      result += value[index];
    }
  }
  return result;
}

function readOptionalTrimmedString(value: unknown): string | undefined {
  if (typeof value !== 'string') {
    return undefined;
  }
  const trimmed = stripControlCharacters(value).trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

/** Resolves a valid SyncNotes import purpose from the request body, falling back to document purpose or 'study'. */
export function resolveSyncnotesImportPurpose(
  requestedPurpose: string | undefined,
  documentPurpose: string,
): SyncnotesImportPurpose {
  if (requestedPurpose !== undefined) {
    const trimmed = requestedPurpose.trim();
    if (ALLOWED_SYNCNOTES_PURPOSE_SET.has(trimmed)) {
      return trimmed as SyncnotesImportPurpose;
    }
  }

  const normalizedDocumentPurpose = documentPurpose.trim();
  if (ALLOWED_SYNCNOTES_PURPOSE_SET.has(normalizedDocumentPurpose)) {
    return normalizedDocumentPurpose as SyncnotesImportPurpose;
  }

  return DEFAULT_NOTES_IMPORT_PURPOSE;
}

/** Normalizes a Grupo 1 SyncNotes asynchronous operation status into the closed union. */
export function normalizeNotesImportStatus(rawStatus: unknown): NotesImportStatus | null {
  if (typeof rawStatus !== 'string') {
    return null;
  }
  const normalized = rawStatus.trim().toLowerCase();
  if (!ALLOWED_IMPORT_STATUS_SET.has(normalized)) {
    return null;
  }
  return normalized as NotesImportStatus;
}

/** Parses an optional ISO-8601 timestamp returned by Grupo 1 into a Date or null. */
export function parseOptionalIsoDate(raw: unknown): Date | null {
  if (raw instanceof Date) {
    return Number.isNaN(raw.getTime()) ? null : raw;
  }
  if (typeof raw !== 'string') {
    return null;
  }
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    return null;
  }
  const parsed = new Date(trimmed);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

/** Validates and sanitizes an upstream statusUrl, rejecting unsafe schemes, credentials, or HTML chars. */
export function sanitizeImportStatusUrl(raw: unknown): string | null {
  const candidate = readOptionalTrimmedString(raw);
  if (!candidate) {
    return null;
  }
  return isSafeCitationUrl(candidate) ? candidate : null;
}

function sanitizeErrorField(raw: unknown, maxLength: number): string | null {
  const cleaned = readOptionalTrimmedString(raw);
  if (!cleaned) {
    return null;
  }
  return cleaned.length > maxLength ? cleaned.slice(0, maxLength) : cleaned;
}

function extractMaterialIdFromResultRefs(rawResultRefs: unknown): string | null {
  if (!Array.isArray(rawResultRefs)) {
    return null;
  }

  let fallbackId: string | null = null;
  for (const entry of rawResultRefs) {
    if (!isPlainRecord(entry)) {
      continue;
    }
    const resourceId = readOptionalTrimmedString(entry.resourceId);
    if (!resourceId) {
      continue;
    }
    if (entry.kind === 'material') {
      return resourceId;
    }
    if (!fallbackId) {
      fallbackId = resourceId;
    }
  }

  return fallbackId;
}

/** Sanitized output parsed from syncnotes_incorporar_material (202 Accepted). */
export interface ParsedImportAcceptedOutput {
  operationId: string;
  status: NotesImportStatus;
  statusUrl: string;
  materialId: string | null;
  expiresAt: Date | null;
}

/** Extracts and validates the initial operation tracking fields from syncnotes_incorporar_material output. */
export function extractImportAcceptedOutput(
  payload: Record<string, unknown>,
): ParsedImportAcceptedOutput | null {
  const operationId = readOptionalTrimmedString(payload.operationId);
  const status = normalizeNotesImportStatus(payload.status);
  const statusUrl = sanitizeImportStatusUrl(payload.statusUrl);

  if (!operationId || !status || !statusUrl) {
    return null;
  }

  const materialId = readOptionalTrimmedString(payload.materialId) ?? null;
  const expiresAt = parseOptionalIsoDate(payload.expiresAt);

  return {
    operationId,
    status,
    statusUrl,
    materialId,
    expiresAt,
  };
}

/** Fallback metadata from the persisted ImportReference when polling operation status. */
export interface ImportStatusFallback {
  statusUrl: string;
  materialId: string | null;
  expiresAt: Date | null;
}

/** Sanitized output parsed from syncnotes_consultar_operacion (200 OK). */
export interface ParsedOperationStatusOutput {
  operationId: string;
  status: NotesImportStatus;
  statusUrl: string;
  materialId: string | null;
  errorCode: string | null;
  errorMessage: string | null;
  expiresAt: Date | null;
}

/** Extracts and normalizes operation status, materialId, and failure details from syncnotes_consultar_operacion output. */
export function extractOperationStatusOutput(
  payload: Record<string, unknown>,
  fallback: ImportStatusFallback,
): ParsedOperationStatusOutput | null {
  const operationId = readOptionalTrimmedString(payload.operationId);
  const status = normalizeNotesImportStatus(payload.status);
  if (!operationId || !status) {
    return null;
  }

  const statusUrl = sanitizeImportStatusUrl(payload.statusUrl) ?? fallback.statusUrl;
  const materialId =
    readOptionalTrimmedString(payload.materialId) ??
    extractMaterialIdFromResultRefs(payload.resultRefs) ??
    fallback.materialId;
  const expiresAt = parseOptionalIsoDate(payload.expiresAt) ?? fallback.expiresAt;

  let errorCode: string | null = null;
  let errorMessage: string | null = null;

  if (status === NotesImportStatus.FAILED && isPlainRecord(payload.error)) {
    errorCode = sanitizeErrorField(payload.error.code, MAX_ERROR_CODE_LENGTH);
    errorMessage = sanitizeErrorField(payload.error.message, MAX_ERROR_MESSAGE_LENGTH);
  }

  return {
    operationId,
    status,
    statusUrl,
    materialId,
    errorCode,
    errorMessage,
    expiresAt,
  };
}

/** Maps a persisted ImportReference row to the sanitized public DTO (no secrets, tokens, or internal ownerId). */
export function toPublicImportReference(record: ImportReferenceRecord): PublicImportReference {
  return {
    importId: record.id,
    documentId: record.documentId,
    documentName: record.documentName,
    operationId: record.operationId,
    statusUrl: record.statusUrl,
    materialId: record.materialId,
    status: record.status,
    errorCode: record.errorCode,
    errorMessage: record.errorMessage,
    expiresAt: record.expiresAt,
    createdAt: record.createdAt,
    updatedAt: record.updatedAt,
  };
}
