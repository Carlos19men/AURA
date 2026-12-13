import {
  PayloadTooLargeException,
  UnprocessableEntityException,
  UnsupportedMediaTypeException,
} from '@nestjs/common';
import {
  ImportMaterialDto,
  SYNCNOTES_ALLOWED_EXTENSIONS,
  SYNCNOTES_ALLOWED_MEDIA_TYPES,
  SYNCNOTES_IMPORT_PURPOSES,
} from './dto/import-material.dto.js';

export type SyncnotesDocumentFormat = 'pdf' | 'xlsx';

export const PDF_MEDIA_TYPE = 'application/pdf';
export const XLSX_MEDIA_TYPE =
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

export const DEFAULT_MIN_FILE_SIZE_BYTES = 1024;
export const DEFAULT_MAX_FILE_SIZE_BYTES = 25 * 1024 * 1024;
export const DEFAULT_MAX_PDF_PAGES = 100;
export const DEFAULT_MAX_XLSX_SHEETS = 50;

const MAX_IDENTIFIER_LENGTH = 128;
const MAX_FILE_NAME_LENGTH = 255;

const MEDIA_TYPE_TO_FORMAT = new Map<string, SyncnotesDocumentFormat>([
  [PDF_MEDIA_TYPE, 'pdf'],
  [XLSX_MEDIA_TYPE, 'xlsx'],
]);

const EXTENSION_TO_FORMAT = new Map<string, SyncnotesDocumentFormat>([
  ['.pdf', 'pdf'],
  ['pdf', 'pdf'],
  ['.xlsx', 'xlsx'],
  ['xlsx', 'xlsx'],
]);

const FORMAT_TO_CANONICAL: Record<
  SyncnotesDocumentFormat,
  {
    mediaType: (typeof SYNCNOTES_ALLOWED_MEDIA_TYPES)[number];
    extension: (typeof SYNCNOTES_ALLOWED_EXTENSIONS)[number];
  }
> = {
  pdf: {
    mediaType: PDF_MEDIA_TYPE,
    extension: '.pdf',
  },
  xlsx: {
    mediaType: XLSX_MEDIA_TYPE,
    extension: '.xlsx',
  },
};

export interface SyncnotesSizeLimits {
  minBytes: number;
  maxBytes: number;
}

export interface ValidatedImportMaterial {
  documentId: string;
  ownerId: string;
  subjectId: string;
  periodId: string;
  purpose: (typeof SYNCNOTES_IMPORT_PURPOSES)[number];
  fileName: string;
  fileSize: number;
  format: SyncnotesDocumentFormat;
  mediaType: (typeof SYNCNOTES_ALLOWED_MEDIA_TYPES)[number];
  extension: (typeof SYNCNOTES_ALLOWED_EXTENSIONS)[number];
  title: string;
  metadata: Record<string, unknown> | undefined;
}

export function getSyncnotesSizeLimits(
  format: SyncnotesDocumentFormat,
): SyncnotesSizeLimits {
  const minBytes = parsePositiveIntEnv(
    'SYNCNOTES_MIN_FILE_SIZE_BYTES',
    DEFAULT_MIN_FILE_SIZE_BYTES,
  );
  const defaultMaxBytes = parsePositiveIntEnv(
    'SYNCNOTES_MAX_FILE_SIZE_BYTES',
    DEFAULT_MAX_FILE_SIZE_BYTES,
  );
  const formatEnvName =
    format === 'pdf'
      ? 'SYNCNOTES_MAX_PDF_SIZE_BYTES'
      : 'SYNCNOTES_MAX_XLSX_SIZE_BYTES';
  const maxBytes = parsePositiveIntEnv(formatEnvName, defaultMaxBytes);

  return { minBytes, maxBytes };
}

export function validateImportMaterialInput(
  dto: ImportMaterialDto | undefined,
): ValidatedImportMaterial {
  if (!isPlainObject(dto)) {
    throw new UnprocessableEntityException({
      code: 'INVALID_INPUT',
      message: 'Request body must be a JSON object',
    });
  }

  const documentId = requireText(dto.documentId, 'documentId');
  const ownerId = requireText(dto.ownerId, 'ownerId');
  const subjectId = requireText(dto.subjectId, 'subjectId');
  const periodId = requireText(dto.periodId, 'periodId');
  const purpose = requireText(dto.purpose, 'purpose');
  const fileName = requireText(dto.fileName, 'fileName');

  if (dto.fileSize === undefined || dto.fileSize === null) {
    throw new UnprocessableEntityException({
      code: 'INVALID_INPUT',
      message: 'fileSize is required',
    });
  }

  validateDocumentReference(documentId);
  validateIdentifierLength(ownerId, 'ownerId');
  validateIdentifierLength(subjectId, 'subjectId');
  validateIdentifierLength(periodId, 'periodId');

  if (!SYNCNOTES_IMPORT_PURPOSES.includes(purpose as never)) {
    throw new UnprocessableEntityException({
      code: 'INVALID_PURPOSE',
      message: 'The import purpose is not supported',
    });
  }

  validateFileName(fileName);

  const format = resolveAndValidateFormat(
    dto.mediaType,
    dto.extension,
    fileName,
  );

  const fileSize = validateFileSize(dto.fileSize, format);
  const metadata = validateMetadata(dto.metadata, format);

  const canonical = FORMAT_TO_CANONICAL[format];
  const declaredTitle =
    typeof metadata?.title === 'string' ? metadata.title.trim() : undefined;

  return {
    documentId,
    ownerId,
    subjectId,
    periodId,
    purpose: purpose as (typeof SYNCNOTES_IMPORT_PURPOSES)[number],
    fileName,
    fileSize,
    format,
    mediaType: canonical.mediaType,
    extension: canonical.extension,
    title: declaredTitle || fileName,
    metadata,
  };
}

function parsePositiveIntEnv(name: string, fallback: number): number {
  const raw = process.env[name];
  if (raw === undefined || raw.trim() === '') {
    return fallback;
  }
  const trimmed = raw.trim();
  if (!/^\d+$/.test(trimmed)) {
    return fallback;
  }
  const parsed = Number(trimmed);
  if (!Number.isSafeInteger(parsed) || parsed <= 0) {
    return fallback;
  }
  return parsed;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function hasControlChars(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code <= 0x1f || code === 0x7f) {
      return true;
    }
  }
  return false;
}

function requireText(value: unknown, field: string): string {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new UnprocessableEntityException({
      code: 'INVALID_INPUT',
      message: `${field} is required`,
    });
  }
  return value.trim();
}

function validateIdentifierLength(value: string, field: string): void {
  if (value.length > MAX_IDENTIFIER_LENGTH || hasControlChars(value)) {
    throw new UnprocessableEntityException({
      code: 'INVALID_INPUT',
      message: `${field} must be a valid identifier up to ${MAX_IDENTIFIER_LENGTH} characters`,
    });
  }
}

function validateDocumentReference(documentId: string): void {
  if (
    /^[a-z][a-z0-9+.-]*:\/\//i.test(documentId) ||
    /^(data|javascript|blob):/i.test(documentId) ||
    documentId.startsWith('//')
  ) {
    throw new UnprocessableEntityException({
      code: 'INVALID_DOCUMENT_REFERENCE',
      message: 'documentId must be a document reference, not a URL',
    });
  }

  if (
    documentId.length > MAX_IDENTIFIER_LENGTH ||
    hasControlChars(documentId) ||
    documentId.includes('..') ||
    documentId.includes('\\')
  ) {
    throw new UnprocessableEntityException({
      code: 'INVALID_DOCUMENT_REFERENCE',
      message: 'documentId is not a valid document reference',
    });
  }
}

function validateFileName(fileName: string): void {
  if (
    fileName.length > MAX_FILE_NAME_LENGTH ||
    hasControlChars(fileName) ||
    fileName.includes('/') ||
    fileName.includes('\\') ||
    fileName.includes('..') ||
    fileName.startsWith('.') ||
    fileName.endsWith('.')
  ) {
    throw new UnprocessableEntityException({
      code: 'INVALID_FILE_NAME',
      message: 'fileName must be a valid file name without path segments',
    });
  }
}

function extractFileNameExtension(fileName: string): string | undefined {
  const lastDot = fileName.lastIndexOf('.');
  if (lastDot <= 0 || lastDot === fileName.length - 1) {
    return undefined;
  }
  return fileName.slice(lastDot).toLowerCase();
}

function resolveAndValidateFormat(
  mediaType: unknown,
  extension: unknown,
  fileName: string,
): SyncnotesDocumentFormat {
  if (mediaType !== undefined && typeof mediaType !== 'string') {
    throw new UnprocessableEntityException({
      code: 'INVALID_INPUT',
      message: 'mediaType must be a string',
    });
  }
  if (extension !== undefined && typeof extension !== 'string') {
    throw new UnprocessableEntityException({
      code: 'INVALID_INPUT',
      message: 'extension must be a string',
    });
  }

  const normalizedMediaType =
    typeof mediaType === 'string' && mediaType.trim().length > 0
      ? mediaType.trim().toLowerCase()
      : undefined;
  const normalizedExtension =
    typeof extension === 'string' && extension.trim().length > 0
      ? extension.trim().toLowerCase()
      : undefined;

  if (
    mediaType !== undefined &&
    mediaType.trim().length === 0 &&
    normalizedExtension !== undefined
  ) {
    throw new UnprocessableEntityException({
      code: 'INVALID_INPUT',
      message: 'mediaType must not be empty when provided',
    });
  }
  if (
    extension !== undefined &&
    extension.trim().length === 0 &&
    normalizedMediaType !== undefined
  ) {
    throw new UnprocessableEntityException({
      code: 'INVALID_INPUT',
      message: 'extension must not be empty when provided',
    });
  }

  if (!normalizedMediaType && !normalizedExtension) {
    throw new UnsupportedMediaTypeException({
      code: 'UNSUPPORTED_FORMAT',
      message: 'Only PDF and XLSX documents are supported',
    });
  }

  const mediaFormat = normalizedMediaType
    ? MEDIA_TYPE_TO_FORMAT.get(normalizedMediaType)
    : undefined;
  if (normalizedMediaType && !mediaFormat) {
    throw new UnsupportedMediaTypeException({
      code: 'UNSUPPORTED_FORMAT',
      message: 'Only PDF and XLSX documents are supported',
    });
  }

  const extensionFormat = normalizedExtension
    ? EXTENSION_TO_FORMAT.get(normalizedExtension)
    : undefined;
  if (normalizedExtension && !extensionFormat) {
    throw new UnsupportedMediaTypeException({
      code: 'UNSUPPORTED_FORMAT',
      message: 'Only PDF and XLSX documents are supported',
    });
  }

  const fileNameExt = extractFileNameExtension(fileName);
  const fileNameFormat = fileNameExt
    ? EXTENSION_TO_FORMAT.get(fileNameExt)
    : undefined;
  if (fileNameExt && !fileNameFormat) {
    throw new UnsupportedMediaTypeException({
      code: 'UNSUPPORTED_FORMAT',
      message: 'Only PDF and XLSX documents are supported',
    });
  }

  if (mediaFormat && extensionFormat && mediaFormat !== extensionFormat) {
    throw new UnprocessableEntityException({
      code: 'MEDIA_TYPE_EXTENSION_MISMATCH',
      message: 'mediaType and extension must refer to the same document format',
    });
  }

  const declaredFormat = (mediaFormat ?? extensionFormat)!;

  if (fileNameFormat && fileNameFormat !== declaredFormat) {
    throw new UnprocessableEntityException({
      code: 'MEDIA_TYPE_EXTENSION_MISMATCH',
      message:
        'fileName extension must match the declared mediaType and extension',
    });
  }

  return declaredFormat;
}

function validateFileSize(
  fileSize: unknown,
  format: SyncnotesDocumentFormat,
): number {
  if (
    typeof fileSize !== 'number' ||
    !Number.isFinite(fileSize) ||
    !Number.isInteger(fileSize) ||
    fileSize <= 0
  ) {
    throw new UnprocessableEntityException({
      code: 'INVALID_FILE_SIZE',
      message: 'fileSize must be a positive integer representing bytes',
    });
  }

  const { minBytes, maxBytes } = getSyncnotesSizeLimits(format);

  if (fileSize > maxBytes) {
    throw new PayloadTooLargeException({
      code: 'FILE_TOO_LARGE',
      message: `File size exceeds the maximum allowed limit of ${maxBytes} bytes`,
    });
  }

  if (fileSize < minBytes) {
    throw new UnprocessableEntityException({
      code: 'FILE_TOO_SMALL',
      message: `File size is below the minimum allowed limit of ${minBytes} bytes`,
    });
  }

  return fileSize;
}

function validateMetadata(
  metadata: unknown,
  format: SyncnotesDocumentFormat,
): Record<string, unknown> | undefined {
  if (metadata === undefined) {
    return undefined;
  }

  if (!isPlainObject(metadata)) {
    throw new UnprocessableEntityException({
      code: 'INVALID_METADATA',
      message: 'metadata must be a JSON object',
    });
  }

  if (metadata.title !== undefined) {
    if (typeof metadata.title !== 'string' || metadata.title.trim().length === 0) {
      throw new UnprocessableEntityException({
        code: 'INVALID_METADATA',
        message: 'metadata.title must be a non-empty string when provided',
      });
    }
  }

  if (metadata.visibility !== undefined) {
    if (
      typeof metadata.visibility !== 'string' ||
      metadata.visibility.trim().toLowerCase() !== 'private'
    ) {
      throw new UnprocessableEntityException({
        code: 'INVALID_METADATA',
        message: 'Imported materials must start with private visibility',
      });
    }
  }

  if (metadata.corrupted !== undefined) {
    if (typeof metadata.corrupted !== 'boolean') {
      throw new UnprocessableEntityException({
        code: 'INVALID_METADATA',
        message: 'metadata.corrupted must be a boolean',
      });
    }
    if (metadata.corrupted) {
      throw new UnprocessableEntityException({
        code: 'CORRUPTED_DOCUMENT',
        message: 'Corrupted documents cannot be imported',
      });
    }
  }

  for (const flag of ['encrypted', 'passwordProtected'] as const) {
    if (metadata[flag] !== undefined) {
      if (typeof metadata[flag] !== 'boolean') {
        throw new UnprocessableEntityException({
          code: 'INVALID_METADATA',
          message: `metadata.${flag} must be a boolean`,
        });
      }
      if (metadata[flag]) {
        throw new UnprocessableEntityException({
          code: 'DOCUMENT_PROTECTED',
          message: 'Encrypted or password-protected documents are not supported',
        });
      }
    }
  }

  if (metadata.hasMacros !== undefined) {
    if (typeof metadata.hasMacros !== 'boolean') {
      throw new UnprocessableEntityException({
        code: 'INVALID_METADATA',
        message: 'metadata.hasMacros must be a boolean',
      });
    }
    if (metadata.hasMacros) {
      throw new UnprocessableEntityException({
        code: 'MACROS_NOT_ALLOWED',
        message: 'Documents containing macros are not allowed',
      });
    }
  }

  if (format === 'xlsx') {
    validateExcelMetadata(metadata);
  } else {
    validatePdfMetadata(metadata);
  }

  return metadata;
}

function validateExcelMetadata(metadata: Record<string, unknown>): void {
  const maxSheets = parsePositiveIntEnv(
    'SYNCNOTES_MAX_XLSX_SHEETS',
    DEFAULT_MAX_XLSX_SHEETS,
  );

  let declaredSheetCount: number | undefined;
  if (metadata.sheetCount !== undefined) {
    if (
      typeof metadata.sheetCount !== 'number' ||
      !Number.isInteger(metadata.sheetCount) ||
      metadata.sheetCount < 1
    ) {
      throw new UnprocessableEntityException({
        code: 'INVALID_METADATA',
        message: 'metadata.sheetCount must be an integer greater than or equal to 1',
      });
    }
    if (metadata.sheetCount > maxSheets) {
      throw new UnprocessableEntityException({
        code: 'INVALID_METADATA',
        message: `metadata.sheetCount exceeds the maximum allowed limit of ${maxSheets}`,
      });
    }
    declaredSheetCount = metadata.sheetCount;
  }

  if (metadata.sheetNames !== undefined) {
    if (
      !Array.isArray(metadata.sheetNames) ||
      metadata.sheetNames.length === 0 ||
      metadata.sheetNames.some(
        (name) => typeof name !== 'string' || name.trim().length === 0,
      )
    ) {
      throw new UnprocessableEntityException({
        code: 'INVALID_METADATA',
        message: 'metadata.sheetNames must be a non-empty array of sheet names',
      });
    }
    if (metadata.sheetNames.length > maxSheets) {
      throw new UnprocessableEntityException({
        code: 'INVALID_METADATA',
        message: `metadata.sheetNames exceeds the maximum allowed limit of ${maxSheets}`,
      });
    }
    if (
      declaredSheetCount !== undefined &&
      declaredSheetCount !== metadata.sheetNames.length
    ) {
      throw new UnprocessableEntityException({
        code: 'INVALID_METADATA',
        message: 'metadata.sheetCount must match metadata.sheetNames length',
      });
    }
  }
}

function validatePdfMetadata(metadata: Record<string, unknown>): void {
  const maxPages = parsePositiveIntEnv(
    'SYNCNOTES_MAX_PDF_PAGES',
    DEFAULT_MAX_PDF_PAGES,
  );

  if (metadata.pageCount !== undefined) {
    if (
      typeof metadata.pageCount !== 'number' ||
      !Number.isInteger(metadata.pageCount) ||
      metadata.pageCount < 1
    ) {
      throw new UnprocessableEntityException({
        code: 'INVALID_METADATA',
        message: 'metadata.pageCount must be an integer greater than or equal to 1',
      });
    }
    if (metadata.pageCount > maxPages) {
      throw new UnprocessableEntityException({
        code: 'INVALID_METADATA',
        message: `metadata.pageCount exceeds the maximum allowed limit of ${maxPages}`,
      });
    }
  }
}
