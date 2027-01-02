import { HttpStatus } from '@nestjs/common';
import {
  ALLOWED_DOCUMENT_PURPOSES,
  DEFAULT_DOCUMENT_PURPOSE,
  DOCUMENT_ERROR_MESSAGES,
  DOCUMENT_FILENAME_MAX_LENGTH,
  DOCUMENT_FORMAT_SPECS,
  DocumentDomainError,
  DocumentErrorCode,
  DocumentStatus,
  type DocumentPurpose,
} from '../documents.constants.js';
import type {
  DocumentListCursor,
  DocumentListItem,
  PublicStoredDocument,
  StoredDocumentRecord,
  UploadedFileInput,
  ValidatedDocumentUpload,
} from './documents.types.js';

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const DISALLOWED_FILENAME_CHARS_PATTERN = /[<>:"/\\|?*]/;
const ALLOWED_PURPOSES_SET = new Set<string>(ALLOWED_DOCUMENT_PURPOSES);

function hasControlCharacters(value: string): boolean {
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code <= 0x1f || code === 0x7f) {
      return true;
    }
  }
  return false;
}

function stripControlCharacters(value: string): string {
  let result = '';
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    result += code <= 0x1f || code === 0x7f ? '_' : value[index];
  }
  return result;
}
const SPEC_BY_MEDIA_TYPE = new Map(
  DOCUMENT_FORMAT_SPECS.map((spec) => [spec.mediaType as string, spec]),
);
const SPEC_BY_EXTENSION = new Map(
  DOCUMENT_FORMAT_SPECS.map((spec) => [spec.extension as string, spec]),
);

function normalizeMediaType(rawMime: unknown): string {
  if (typeof rawMime !== 'string') {
    return '';
  }

  return rawMime.split(';', 1)[0].trim().toLowerCase();
}

function hasMagicSignature(buffer: Buffer, signature: readonly number[]): boolean {
  if (buffer.length < signature.length) {
    return false;
  }

  for (let index = 0; index < signature.length; index += 1) {
    if (buffer[index] !== signature[index]) {
      return false;
    }
  }

  return true;
}

/**
 * Validates and normalizes the optional document purpose field.
 * Defaults to {@link DEFAULT_DOCUMENT_PURPOSE} when undefined, null, or blank.
 */
export function parseDocumentPurpose(rawPurpose?: unknown): DocumentPurpose {
  if (rawPurpose === undefined || rawPurpose === null) {
    return DEFAULT_DOCUMENT_PURPOSE;
  }

  if (typeof rawPurpose !== 'string') {
    throw new DocumentDomainError(HttpStatus.BAD_REQUEST, DocumentErrorCode.DOCUMENT_INVALID_PURPOSE);
  }

  const trimmed = rawPurpose.trim();
  if (trimmed.length === 0) {
    return DEFAULT_DOCUMENT_PURPOSE;
  }

  if (!ALLOWED_PURPOSES_SET.has(trimmed)) {
    throw new DocumentDomainError(HttpStatus.BAD_REQUEST, DocumentErrorCode.DOCUMENT_INVALID_PURPOSE);
  }

  return trimmed as DocumentPurpose;
}

/**
 * Validates filename safety (no path separators, traversal, control characters, or HTML chars)
 * and extracts the normalized lowercase extension.
 */
export function validateDocumentFilename(rawFilename: unknown): {
  originalName: string;
  extension: string;
} {
  if (typeof rawFilename !== 'string') {
    throw new DocumentDomainError(
      HttpStatus.BAD_REQUEST,
      DocumentErrorCode.DOCUMENT_INVALID_FILENAME,
    );
  }

  if (hasControlCharacters(rawFilename)) {
    throw new DocumentDomainError(
      HttpStatus.BAD_REQUEST,
      DocumentErrorCode.DOCUMENT_INVALID_FILENAME,
    );
  }

  const trimmed = rawFilename.trim();
  if (
    trimmed.length === 0 ||
    trimmed.length > DOCUMENT_FILENAME_MAX_LENGTH ||
    trimmed === '.' ||
    trimmed === '..' ||
    trimmed.includes('..') ||
    DISALLOWED_FILENAME_CHARS_PATTERN.test(trimmed)
  ) {
    throw new DocumentDomainError(
      HttpStatus.BAD_REQUEST,
      DocumentErrorCode.DOCUMENT_INVALID_FILENAME,
    );
  }

  const lastDotIndex = trimmed.lastIndexOf('.');
  if (lastDotIndex <= 0 || lastDotIndex === trimmed.length - 1) {
    throw new DocumentDomainError(
      HttpStatus.UNSUPPORTED_MEDIA_TYPE,
      DocumentErrorCode.DOCUMENT_UNSUPPORTED_MEDIA_TYPE,
    );
  }

  const extension = trimmed.slice(lastDotIndex).toLowerCase();
  return {
    originalName: trimmed,
    extension,
  };
}

/**
 * Strictly validates an uploaded private document: presence, filename, size, MIME type,
 * extension coherence, and binary magic-byte signature.
 */
export function validateUploadedDocument(
  file: UploadedFileInput | undefined,
  maxDocumentBytes: number,
): ValidatedDocumentUpload {
  if (!file || !Buffer.isBuffer(file.buffer)) {
    throw new DocumentDomainError(HttpStatus.BAD_REQUEST, DocumentErrorCode.DOCUMENT_REQUIRED);
  }

  const { originalName, extension } = validateDocumentFilename(file.originalname);

  const actualSize = file.buffer.length;
  if (actualSize === 0 || file.size === 0) {
    throw new DocumentDomainError(HttpStatus.BAD_REQUEST, DocumentErrorCode.DOCUMENT_EMPTY);
  }

  if (actualSize > maxDocumentBytes || file.size > maxDocumentBytes) {
    throw new DocumentDomainError(
      HttpStatus.PAYLOAD_TOO_LARGE,
      DocumentErrorCode.DOCUMENT_TOO_LARGE,
      DOCUMENT_ERROR_MESSAGES[DocumentErrorCode.DOCUMENT_TOO_LARGE],
      { maxBytes: maxDocumentBytes },
    );
  }

  const normalizedMime = normalizeMediaType(file.mimetype);
  const specByExtension = SPEC_BY_EXTENSION.get(extension);
  const specByMime = SPEC_BY_MEDIA_TYPE.get(normalizedMime);

  if (!specByExtension || !specByMime) {
    throw new DocumentDomainError(
      HttpStatus.UNSUPPORTED_MEDIA_TYPE,
      DocumentErrorCode.DOCUMENT_UNSUPPORTED_MEDIA_TYPE,
    );
  }

  if (specByExtension.mediaType !== specByMime.mediaType) {
    throw new DocumentDomainError(
      HttpStatus.UNPROCESSABLE_ENTITY,
      DocumentErrorCode.DOCUMENT_SIGNATURE_MISMATCH,
    );
  }

  if (!hasMagicSignature(file.buffer, specByExtension.signature)) {
    throw new DocumentDomainError(
      HttpStatus.UNPROCESSABLE_ENTITY,
      DocumentErrorCode.DOCUMENT_SIGNATURE_MISMATCH,
    );
  }

  return {
    originalName,
    mediaType: specByExtension.mediaType,
    extension: specByExtension.extension,
    sizeBytes: actualSize,
    buffer: file.buffer,
  };
}

/**
 * Builds a hardened `Content-Disposition: attachment` header value with an ASCII fallback
 * and RFC 5987 UTF-8 filename encoding, eliminating header injection characters.
 */
export function buildSafeContentDisposition(fileName: string): string {
  const cleaned = stripControlCharacters(fileName)
    .replace(/[<>:"/\\|?*]+/g, '_')
    .trim();
  const asciiFallback =
    cleaned
      .replace(/[^\x20-\x7E]/g, '_')
      .replace(/["\\;]/g, '_')
      .slice(0, DOCUMENT_FILENAME_MAX_LENGTH) || 'document';
  const encodedUtf8 = encodeURIComponent(cleaned || 'document').replace(
    /['()*]/g,
    (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`,
  );

  return `attachment; filename="${asciiFallback}"; filename*=UTF-8''${encodedUtf8}`;
}

/**
 * Encodes a pagination cursor for a stored document ordered by `(createdAt DESC, id DESC)`.
 */
export function encodeDocumentCursor(cursor: DocumentListCursor): string {
  const payload = JSON.stringify({
    id: cursor.id,
    createdAt: cursor.createdAt.toISOString(),
  });
  return Buffer.from(payload, 'utf8').toString('base64url');
}

/**
 * Decodes and validates a base64url pagination cursor produced by {@link encodeDocumentCursor}.
 * Throws {@link DocumentDomainError} with {@link DocumentErrorCode.DOCUMENT_INVALID_CURSOR}
 * when malformed.
 */
export function decodeDocumentCursor(rawCursor: string): DocumentListCursor {
  if (typeof rawCursor !== 'string' || rawCursor.trim().length === 0) {
    throw new DocumentDomainError(
      HttpStatus.BAD_REQUEST,
      DocumentErrorCode.DOCUMENT_INVALID_CURSOR,
    );
  }

  let parsed: unknown;
  try {
    const decoded = Buffer.from(rawCursor, 'base64url').toString('utf8');
    parsed = JSON.parse(decoded);
  } catch {
    throw new DocumentDomainError(
      HttpStatus.BAD_REQUEST,
      DocumentErrorCode.DOCUMENT_INVALID_CURSOR,
    );
  }

  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new DocumentDomainError(
      HttpStatus.BAD_REQUEST,
      DocumentErrorCode.DOCUMENT_INVALID_CURSOR,
    );
  }

  const record = parsed as Record<string, unknown>;
  const id = record.id;
  const createdAtRaw = record.createdAt;
  if (typeof id !== 'string' || !UUID_PATTERN.test(id) || typeof createdAtRaw !== 'string') {
    throw new DocumentDomainError(
      HttpStatus.BAD_REQUEST,
      DocumentErrorCode.DOCUMENT_INVALID_CURSOR,
    );
  }

  const createdAt = new Date(createdAtRaw);
  if (Number.isNaN(createdAt.getTime())) {
    throw new DocumentDomainError(
      HttpStatus.BAD_REQUEST,
      DocumentErrorCode.DOCUMENT_INVALID_CURSOR,
    );
  }

  return { id, createdAt };
}

/**
 * Maps an internal stored document record to the sanitized public DTO shape.
 * Explicitly omits `storageKey`, `ownerId`, and any filesystem path or public URL.
 */
export function toPublicStoredDocument(record: StoredDocumentRecord): PublicStoredDocument {
  return {
    documentId: record.id,
    fileName: record.originalName,
    mediaType: record.mediaType,
    extension: record.extension,
    sizeBytes: record.sizeBytes,
    checksumSha256: record.checksumSha256,
    purpose: record.purpose,
    createdAt: record.createdAt,
    expiresAt: record.expiresAt,
  };
}

/**
 * Maps an internal active stored document record to a list item including lifecycle status.
 */
export function toDocumentListItem(record: StoredDocumentRecord): DocumentListItem {
  return {
    ...toPublicStoredDocument(record),
    status: DocumentStatus.AVAILABLE,
  };
}
