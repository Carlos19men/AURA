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
} from '../presentation/dto/import-material.dto.js';

import { MimeType } from '../../common/constants/http.constants.js';
import {
  DEFAULT_MAX_FILE_SIZE_BYTES,
  DEFAULT_MAX_PDF_PAGES,
  DEFAULT_MAX_XLSX_SHEETS,
  DEFAULT_MIN_FILE_SIZE_BYTES,
  parsePositiveIntEnv,
} from '../infrastructure/syncnotes.config.js';
import {
  SYNCNOTES_MARKDOWN_MIME_TYPE,
  SYNCNOTES_XLSX_MIME_TYPE,
  SyncnotesErrorCode,
  SyncnotesErrorMessage,
  SyncnotesExtension,
  SyncnotesFieldBounds,
  SyncnotesFormat,
} from '../syncnotes.constants.js';

export type SyncnotesDocumentFormat =
  | typeof SyncnotesFormat.PDF
  | typeof SyncnotesFormat.XLSX
  | typeof SyncnotesFormat.MD;

export const PDF_MEDIA_TYPE = MimeType.APPLICATION_PDF;
export const XLSX_MEDIA_TYPE = SYNCNOTES_XLSX_MIME_TYPE;
export const MARKDOWN_MEDIA_TYPE = SYNCNOTES_MARKDOWN_MIME_TYPE;

export {
  DEFAULT_MIN_FILE_SIZE_BYTES,
  DEFAULT_MAX_FILE_SIZE_BYTES,
  DEFAULT_MAX_PDF_PAGES,
  DEFAULT_MAX_XLSX_SHEETS,
};

const MAX_IDENTIFIER_LENGTH = SyncnotesFieldBounds.MAX_ID_LENGTH;
const MAX_FILE_NAME_LENGTH = 255;
const MIN_TERM_CUT = 1;
const MAX_TERM_CUT = 4;

const MEDIA_TYPE_TO_FORMAT = new Map<string, SyncnotesDocumentFormat>([
  [PDF_MEDIA_TYPE, SyncnotesFormat.PDF],
  [XLSX_MEDIA_TYPE, SyncnotesFormat.XLSX],
  [MARKDOWN_MEDIA_TYPE, SyncnotesFormat.MD],
]);

const EXTENSION_TO_FORMAT = new Map<string, SyncnotesDocumentFormat>([
  [SyncnotesExtension.PDF, SyncnotesFormat.PDF],
  [SyncnotesFormat.PDF, SyncnotesFormat.PDF],
  [SyncnotesExtension.XLSX, SyncnotesFormat.XLSX],
  [SyncnotesFormat.XLSX, SyncnotesFormat.XLSX],
  [SyncnotesExtension.MD, SyncnotesFormat.MD],
  [SyncnotesFormat.MD, SyncnotesFormat.MD],
]);

const FORMAT_TO_CANONICAL: Record<
  SyncnotesDocumentFormat,
  {
    mediaType: (typeof SYNCNOTES_ALLOWED_MEDIA_TYPES)[number];
    extension: (typeof SYNCNOTES_ALLOWED_EXTENSIONS)[number];
  }
> = {
  [SyncnotesFormat.PDF]: {
    mediaType: PDF_MEDIA_TYPE,
    extension: SyncnotesExtension.PDF,
  },
  [SyncnotesFormat.XLSX]: {
    mediaType: XLSX_MEDIA_TYPE,
    extension: SyncnotesExtension.XLSX,
  },
  [SyncnotesFormat.MD]: {
    mediaType: MARKDOWN_MEDIA_TYPE,
    extension: SyncnotesExtension.MD,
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
  nrc?: string;
  teacherName?: string;
  termCut?: number;
  topic?: string;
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
  const maxBytes =
    format === SyncnotesFormat.PDF
      ? parsePositiveIntEnv('SYNCNOTES_MAX_PDF_SIZE_BYTES', defaultMaxBytes)
      : format === SyncnotesFormat.XLSX
        ? parsePositiveIntEnv('SYNCNOTES_MAX_XLSX_SIZE_BYTES', defaultMaxBytes)
        : defaultMaxBytes;

  return { minBytes, maxBytes };
}

export function validateImportMaterialInput(
  dto: ImportMaterialDto | undefined,
): ValidatedImportMaterial {
  if (!isPlainObject(dto)) {
    throw new UnprocessableEntityException({
      code: SyncnotesErrorCode.INVALID_INPUT,
      message: SyncnotesErrorMessage.REQUEST_BODY_MUST_BE_OBJECT,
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
      code: SyncnotesErrorCode.INVALID_INPUT,
      message: SyncnotesErrorMessage.FILE_SIZE_REQUIRED,
    });
  }

  validateDocumentReference(documentId);
  validateIdentifierLength(ownerId, 'ownerId');
  validateIdentifierLength(subjectId, 'subjectId');
  validateIdentifierLength(periodId, 'periodId');

  if (!SYNCNOTES_IMPORT_PURPOSES.includes(purpose as never)) {
    throw new UnprocessableEntityException({
      code: SyncnotesErrorCode.INVALID_PURPOSE,
      message: SyncnotesErrorMessage.INVALID_PURPOSE,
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
  const nrc = parseOptionalClassificationText(dto.nrc, 'nrc');
  const teacherName = parseOptionalClassificationText(dto.teacherName, 'teacherName');
  const termCut = parseOptionalTermCut(dto.termCut);
  const topic = parseOptionalClassificationText(dto.topic, 'topic');

  const canonical = FORMAT_TO_CANONICAL[format];
  const declaredTitle =
    typeof metadata?.title === 'string' ? metadata.title.trim() : undefined;

  return {
    documentId,
    ownerId,
    subjectId,
    periodId,
    ...(nrc !== undefined ? { nrc } : {}),
    ...(teacherName !== undefined ? { teacherName } : {}),
    ...(termCut !== undefined ? { termCut } : {}),
    ...(topic !== undefined ? { topic } : {}),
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

function parseOptionalClassificationText(value: unknown, field: string): string | undefined {
  if (value === undefined || value === null) {
    return undefined;
  }
  if (typeof value !== 'string') {
    throw new UnprocessableEntityException({
      code: SyncnotesErrorCode.INVALID_INPUT,
      message: `${field} must be a string`,
    });
  }
  const trimmed = value.trim();
  if (trimmed.length === 0) {
    return undefined;
  }
  validateIdentifierLength(trimmed, field);
  return trimmed;
}

function parseOptionalTermCut(value: unknown): number | undefined {
  if (value === undefined || value === null) {
    return undefined;
  }
  if (
    typeof value !== 'number' ||
    !Number.isInteger(value) ||
    value < MIN_TERM_CUT ||
    value > MAX_TERM_CUT
  ) {
    throw new UnprocessableEntityException({
      code: SyncnotesErrorCode.INVALID_INPUT,
      message: `termCut must be an integer between ${MIN_TERM_CUT} and ${MAX_TERM_CUT}`,
    });
  }
  return value;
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
      code: SyncnotesErrorCode.INVALID_INPUT,
      message: `${field} is required`,
    });
  }
  return value.trim();
}

function validateIdentifierLength(value: string, field: string): void {
  if (value.length > MAX_IDENTIFIER_LENGTH || hasControlChars(value)) {
    throw new UnprocessableEntityException({
      code: SyncnotesErrorCode.INVALID_INPUT,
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
      code: SyncnotesErrorCode.INVALID_DOCUMENT_REFERENCE,
      message: SyncnotesErrorMessage.INVALID_DOCUMENT_REFERENCE_URL,
    });
  }

  if (
    documentId.length > MAX_IDENTIFIER_LENGTH ||
    hasControlChars(documentId) ||
    documentId.includes('..') ||
    documentId.includes('\\')
  ) {
    throw new UnprocessableEntityException({
      code: SyncnotesErrorCode.INVALID_DOCUMENT_REFERENCE,
      message: SyncnotesErrorMessage.INVALID_DOCUMENT_REFERENCE,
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
      code: SyncnotesErrorCode.INVALID_FILE_NAME,
      message: SyncnotesErrorMessage.INVALID_FILE_NAME,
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
      code: SyncnotesErrorCode.INVALID_INPUT,
      message: SyncnotesErrorMessage.MEDIA_TYPE_MUST_BE_STRING,
    });
  }
  if (extension !== undefined && typeof extension !== 'string') {
    throw new UnprocessableEntityException({
      code: SyncnotesErrorCode.INVALID_INPUT,
      message: SyncnotesErrorMessage.EXTENSION_MUST_BE_STRING,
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
      code: SyncnotesErrorCode.INVALID_INPUT,
      message: SyncnotesErrorMessage.MEDIA_TYPE_NOT_EMPTY,
    });
  }
  if (
    extension !== undefined &&
    extension.trim().length === 0 &&
    normalizedMediaType !== undefined
  ) {
    throw new UnprocessableEntityException({
      code: SyncnotesErrorCode.INVALID_INPUT,
      message: SyncnotesErrorMessage.EXTENSION_NOT_EMPTY,
    });
  }

  if (!normalizedMediaType && !normalizedExtension) {
    throw new UnsupportedMediaTypeException({
      code: SyncnotesErrorCode.UNSUPPORTED_FORMAT,
      message: SyncnotesErrorMessage.UNSUPPORTED_PDF_XLSX,
    });
  }

  const mediaFormat = normalizedMediaType
    ? MEDIA_TYPE_TO_FORMAT.get(normalizedMediaType)
    : undefined;
  if (normalizedMediaType && !mediaFormat) {
    throw new UnsupportedMediaTypeException({
      code: SyncnotesErrorCode.UNSUPPORTED_FORMAT,
      message: SyncnotesErrorMessage.UNSUPPORTED_PDF_XLSX,
    });
  }

  const extensionFormat = normalizedExtension
    ? EXTENSION_TO_FORMAT.get(normalizedExtension)
    : undefined;
  if (normalizedExtension && !extensionFormat) {
    throw new UnsupportedMediaTypeException({
      code: SyncnotesErrorCode.UNSUPPORTED_FORMAT,
      message: SyncnotesErrorMessage.UNSUPPORTED_PDF_XLSX,
    });
  }

  const fileNameExt = extractFileNameExtension(fileName);
  const fileNameFormat = fileNameExt
    ? EXTENSION_TO_FORMAT.get(fileNameExt)
    : undefined;
  if (fileNameExt && !fileNameFormat) {
    throw new UnsupportedMediaTypeException({
      code: SyncnotesErrorCode.UNSUPPORTED_FORMAT,
      message: SyncnotesErrorMessage.UNSUPPORTED_PDF_XLSX,
    });
  }

  if (mediaFormat && extensionFormat && mediaFormat !== extensionFormat) {
    throw new UnprocessableEntityException({
      code: SyncnotesErrorCode.MEDIA_TYPE_EXTENSION_MISMATCH,
      message: SyncnotesErrorMessage.MEDIA_TYPE_EXTENSION_MISMATCH,
    });
  }

  const declaredFormat = (mediaFormat ?? extensionFormat)!;

  if (fileNameFormat && fileNameFormat !== declaredFormat) {
    throw new UnprocessableEntityException({
      code: SyncnotesErrorCode.MEDIA_TYPE_EXTENSION_MISMATCH,
      message: SyncnotesErrorMessage.FILE_NAME_EXTENSION_MISMATCH,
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
      code: SyncnotesErrorCode.INVALID_FILE_SIZE,
      message: SyncnotesErrorMessage.INVALID_FILE_SIZE,
    });
  }

  const { minBytes, maxBytes } = getSyncnotesSizeLimits(format);

  if (fileSize > maxBytes) {
    throw new PayloadTooLargeException({
      code: SyncnotesErrorCode.FILE_TOO_LARGE,
      message: `File size exceeds the maximum allowed limit of ${maxBytes} bytes`,
    });
  }

  if (fileSize < minBytes) {
    throw new UnprocessableEntityException({
      code: SyncnotesErrorCode.FILE_TOO_SMALL,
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
      code: SyncnotesErrorCode.INVALID_METADATA,
      message: SyncnotesErrorMessage.METADATA_MUST_BE_OBJECT,
    });
  }

  if (metadata.title !== undefined) {
    if (typeof metadata.title !== 'string' || metadata.title.trim().length === 0) {
      throw new UnprocessableEntityException({
        code: SyncnotesErrorCode.INVALID_METADATA,
        message: SyncnotesErrorMessage.METADATA_TITLE_NON_EMPTY,
      });
    }
  }

  if (metadata.visibility !== undefined) {
    if (
      typeof metadata.visibility !== 'string' ||
      metadata.visibility.trim().toLowerCase() !== 'private'
    ) {
      throw new UnprocessableEntityException({
        code: SyncnotesErrorCode.INVALID_METADATA,
        message: SyncnotesErrorMessage.METADATA_VISIBILITY_PRIVATE,
      });
    }
  }

  if (metadata.corrupted !== undefined) {
    if (typeof metadata.corrupted !== 'boolean') {
      throw new UnprocessableEntityException({
        code: SyncnotesErrorCode.INVALID_METADATA,
        message: SyncnotesErrorMessage.METADATA_CORRUPTED_BOOLEAN,
      });
    }
    if (metadata.corrupted) {
      throw new UnprocessableEntityException({
        code: SyncnotesErrorCode.CORRUPTED_DOCUMENT,
        message: SyncnotesErrorMessage.CORRUPTED_DOCUMENT_IMPORT,
      });
    }
  }

  for (const flag of ['encrypted', 'passwordProtected'] as const) {
    if (metadata[flag] !== undefined) {
      if (typeof metadata[flag] !== 'boolean') {
        throw new UnprocessableEntityException({
          code: SyncnotesErrorCode.INVALID_METADATA,
          message: `metadata.${flag} must be a boolean`,
        });
      }
      if (metadata[flag]) {
        throw new UnprocessableEntityException({
          code: SyncnotesErrorCode.DOCUMENT_PROTECTED,
          message: SyncnotesErrorMessage.DOCUMENT_PROTECTED,
        });
      }
    }
  }

  if (metadata.hasMacros !== undefined) {
    if (typeof metadata.hasMacros !== 'boolean') {
      throw new UnprocessableEntityException({
        code: SyncnotesErrorCode.INVALID_METADATA,
        message: SyncnotesErrorMessage.METADATA_HAS_MACROS_BOOLEAN,
      });
    }
    if (metadata.hasMacros) {
      throw new UnprocessableEntityException({
        code: SyncnotesErrorCode.MACROS_NOT_ALLOWED,
        message: SyncnotesErrorMessage.MACROS_NOT_ALLOWED_IMPORT,
      });
    }
  }

  if (format === SyncnotesFormat.XLSX) {
    validateExcelMetadata(metadata);
  } else if (format === SyncnotesFormat.PDF) {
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
        code: SyncnotesErrorCode.INVALID_METADATA,
        message: SyncnotesErrorMessage.METADATA_SHEET_COUNT_MIN,
      });
    }
    if (metadata.sheetCount > maxSheets) {
      throw new UnprocessableEntityException({
        code: SyncnotesErrorCode.INVALID_METADATA,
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
        code: SyncnotesErrorCode.INVALID_METADATA,
        message: SyncnotesErrorMessage.METADATA_SHEET_NAMES_NON_EMPTY,
      });
    }
    if (metadata.sheetNames.length > maxSheets) {
      throw new UnprocessableEntityException({
        code: SyncnotesErrorCode.INVALID_METADATA,
        message: `metadata.sheetNames exceeds the maximum allowed limit of ${maxSheets}`,
      });
    }
    if (
      declaredSheetCount !== undefined &&
      declaredSheetCount !== metadata.sheetNames.length
    ) {
      throw new UnprocessableEntityException({
        code: SyncnotesErrorCode.INVALID_METADATA,
        message: SyncnotesErrorMessage.METADATA_SHEET_COUNT_MISMATCH,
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
        code: SyncnotesErrorCode.INVALID_METADATA,
        message: SyncnotesErrorMessage.METADATA_PAGE_COUNT_MIN,
      });
    }
    if (metadata.pageCount > maxPages) {
      throw new UnprocessableEntityException({
        code: SyncnotesErrorCode.INVALID_METADATA,
        message: `metadata.pageCount exceeds the maximum allowed limit of ${maxPages}`,
      });
    }
  }
}
