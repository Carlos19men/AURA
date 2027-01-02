import type { HttpStatus } from '@nestjs/common';

/** Route prefix for private document storage endpoints. */
export const DOCUMENTS_ROUTE_PREFIX = 'documents';

/** Route prefix for internal service-to-service document transfer endpoints. */
export const INTERNAL_DOCUMENTS_ROUTE_PREFIX = 'internal/documents';

/** Relative route segment for reading or deleting a stored document by UUID. */
export const DOCUMENT_DETAIL_ROUTE = ':documentId';

/** Relative route segment for downloading the binary content of a stored document. */
export const DOCUMENT_CONTENT_ROUTE = ':documentId/content';

/** Route parameter name identifying a stored document UUID. */
export const DOCUMENT_ID_PARAM = 'documentId';

/** Swagger tag grouping private document endpoints. */
export const DOCUMENTS_SWAGGER_TAG = 'Documents';

/** Request header names used for signed internal document transfers. */
export const InternalDocumentHeader = {
  OWNER: 'x-aura-document-owner',
  TIME: 'x-aura-document-time',
  PURPOSE: 'x-aura-document-purpose',
  SIGNATURE: 'x-aura-document-signature',
} as const;

/** Response header names emitted by internal document transfers. */
export const DocumentResponseHeader = {
  CONTENT_TYPE: 'Content-Type',
  CONTENT_LENGTH: 'Content-Length',
  CHECKSUM: 'X-Aura-Document-Checksum',
  PURPOSE: 'X-Aura-Document-Purpose',
  CACHE_CONTROL: 'Cache-Control',
  CONTENT_TYPE_OPTIONS: 'X-Content-Type-Options',
} as const;

/** Cache-Control header value preventing storage of private document responses. */
export const DOCUMENT_CACHE_CONTROL_NO_STORE = 'no-store';

/** X-Content-Type-Options header value disabling MIME sniffing. */
export const DOCUMENT_CONTENT_TYPE_OPTIONS_NOSNIFF = 'nosniff';

/** Multipart form field name expected for uploaded files. */
export const DOCUMENT_UPLOAD_FIELD_NAME = 'file';

/** Maximum allowed length for a sanitized uploaded filename. */
export const DOCUMENT_FILENAME_MAX_LENGTH = 255;

/** Default number of documents returned per paginated list request. */
export const DEFAULT_DOCUMENT_LIST_LIMIT = 20;

/** Minimum allowed page size for listing private documents. */
export const MIN_DOCUMENT_LIST_LIMIT = 1;

/** Maximum allowed page size for listing private documents. */
export const MAX_DOCUMENT_LIST_LIMIT = 50;

/** Lifecycle status exposed in public private document responses. */
export const DocumentStatus = {
  AVAILABLE: 'available',
} as const;

export type DocumentStatus = (typeof DocumentStatus)[keyof typeof DocumentStatus];

/** Milliseconds per calendar day used to compute document expiration timestamps. */
export const MILLISECONDS_PER_DAY = 86_400_000;

/** DI token for the stored documents repository port. */
export const DOCUMENTS_REPOSITORY = Symbol('DOCUMENTS_REPOSITORY');

/** DI token for the private document binary/sidecar storage port. */
export const DOCUMENT_STORAGE = Symbol('DOCUMENT_STORAGE');

/** Allowed purposes accepted when uploading a private platform document. */
export const DocumentPurpose = {
  ACADEMIC_SCHEDULE_IMPORT: 'academic_schedule_import',
  STUDY: 'study',
  PRIVATE_STUDY: 'private_study',
  ACADEMIC_NOTES: 'academic_notes',
  COURSE_MATERIAL: 'course_material',
  STUDY_GUIDE: 'study_guide',
} as const;

export type DocumentPurpose = (typeof DocumentPurpose)[keyof typeof DocumentPurpose];

/** Default purpose applied when the client omits the optional `purpose` field. */
export const DEFAULT_DOCUMENT_PURPOSE: DocumentPurpose = DocumentPurpose.STUDY;

/** Ordered list of allowed document purposes. */
export const ALLOWED_DOCUMENT_PURPOSES: readonly DocumentPurpose[] = Object.values(DocumentPurpose);

/** Time between two searches for expired documents. */
export const EXPIRED_DOCUMENTS_CLEANUP_INTERVAL_MS = 60 * 60 * 1_000;

/** Expired documents deleted in each search. */
export const EXPIRED_DOCUMENTS_CLEANUP_BATCH = 500;

/** Allowed media types for private uploaded documents. */
export const AllowedDocumentMediaType = {
  PDF: 'application/pdf',
  XLSX: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  MARKDOWN: 'text/markdown',
} as const;

export type AllowedDocumentMediaType =
  (typeof AllowedDocumentMediaType)[keyof typeof AllowedDocumentMediaType];

/** Allowed lowercase extensions for private uploaded documents. */
export const AllowedDocumentExtension = {
  PDF: '.pdf',
  XLSX: '.xlsx',
  MD: '.md',
} as const;

export type AllowedDocumentExtension =
  (typeof AllowedDocumentExtension)[keyof typeof AllowedDocumentExtension];

/** Binary magic-byte signatures required for each allowed document format. */
export const DOCUMENT_FORMAT_SPECS: ReadonlyArray<{
  mediaType: AllowedDocumentMediaType;
  extension: AllowedDocumentExtension;
  signature: readonly number[];
}> = [
  {
    mediaType: AllowedDocumentMediaType.PDF,
    extension: AllowedDocumentExtension.PDF,
    // %PDF-
    signature: [0x25, 0x50, 0x44, 0x46, 0x2d],
  },
  {
    mediaType: AllowedDocumentMediaType.XLSX,
    extension: AllowedDocumentExtension.XLSX,
    // ZIP local file header PK\x03\x04
    signature: [0x50, 0x4b, 0x03, 0x04],
  },
  {
    mediaType: AllowedDocumentMediaType.MARKDOWN,
    extension: AllowedDocumentExtension.MD,
    // Plain UTF-8 Markdown has no fixed magic bytes.
    signature: [],
  },
];

/** Stable machine-readable error codes returned by private document endpoints. */
export const DocumentErrorCode = {
  DOCUMENT_REQUIRED: 'DOCUMENT_REQUIRED',
  DOCUMENT_EMPTY: 'DOCUMENT_EMPTY',
  DOCUMENT_INVALID_ID: 'DOCUMENT_INVALID_ID',
  DOCUMENT_INVALID_CURSOR: 'DOCUMENT_INVALID_CURSOR',
  DOCUMENT_INVALID_FILENAME: 'DOCUMENT_INVALID_FILENAME',
  DOCUMENT_INVALID_PURPOSE: 'DOCUMENT_INVALID_PURPOSE',
  DOCUMENT_VALIDATION_ERROR: 'DOCUMENT_VALIDATION_ERROR',
  DOCUMENT_TOO_LARGE: 'DOCUMENT_TOO_LARGE',
  DOCUMENT_UNSUPPORTED_MEDIA_TYPE: 'DOCUMENT_UNSUPPORTED_MEDIA_TYPE',
  DOCUMENT_SIGNATURE_MISMATCH: 'DOCUMENT_SIGNATURE_MISMATCH',
  DOCUMENT_NOT_FOUND: 'DOCUMENT_NOT_FOUND',
  DOCUMENT_EXPIRED: 'DOCUMENT_EXPIRED',
  DOCUMENT_STORAGE_ERROR: 'DOCUMENT_STORAGE_ERROR',
  DOCUMENT_SERVICE_UNAVAILABLE: 'DOCUMENT_SERVICE_UNAVAILABLE',
  DOCUMENT_INVALID_SERVICE_CREDENTIAL: 'DOCUMENT_INVALID_SERVICE_CREDENTIAL',
  DOCUMENT_NOT_AVAILABLE_FOR_STUDY: 'DOCUMENT_NOT_AVAILABLE_FOR_STUDY',
  DOCUMENT_NOT_AVAILABLE_FOR_SCHEDULE: 'DOCUMENT_NOT_AVAILABLE_FOR_SCHEDULE',
  DOCUMENT_CONTENT_UNAVAILABLE: 'DOCUMENT_CONTENT_UNAVAILABLE',
} as const;

export type DocumentErrorCode = (typeof DocumentErrorCode)[keyof typeof DocumentErrorCode];

/** Human-readable error explanations paired with {@link DocumentErrorCode}. */
export const DOCUMENT_ERROR_MESSAGES: Record<DocumentErrorCode, string> = {
  [DocumentErrorCode.DOCUMENT_REQUIRED]: 'A file must be uploaded in the "file" multipart field.',
  [DocumentErrorCode.DOCUMENT_EMPTY]: 'Uploaded file must not be empty.',
  [DocumentErrorCode.DOCUMENT_INVALID_ID]: 'Document ID must be a valid UUID.',
  [DocumentErrorCode.DOCUMENT_INVALID_CURSOR]: 'Pagination cursor is invalid.',
  [DocumentErrorCode.DOCUMENT_INVALID_FILENAME]:
    'Uploaded filename is invalid or contains disallowed path or control characters.',
  [DocumentErrorCode.DOCUMENT_INVALID_PURPOSE]: `Document purpose must be one of: ${ALLOWED_DOCUMENT_PURPOSES.join(', ')}.`,
  [DocumentErrorCode.DOCUMENT_VALIDATION_ERROR]: 'Document upload request failed validation.',
  [DocumentErrorCode.DOCUMENT_TOO_LARGE]:
    'Uploaded file exceeds the maximum allowed document size.',
  [DocumentErrorCode.DOCUMENT_UNSUPPORTED_MEDIA_TYPE]:
    'Only PDF (.pdf), Excel (.xlsx), and Markdown (.md) documents are supported.',
  [DocumentErrorCode.DOCUMENT_SIGNATURE_MISMATCH]:
    'Uploaded file content signature or MIME type does not match its declared extension.',
  [DocumentErrorCode.DOCUMENT_NOT_FOUND]: 'Document was not found.',
  [DocumentErrorCode.DOCUMENT_EXPIRED]:
    'Document has expired and its content is no longer available.',
  [DocumentErrorCode.DOCUMENT_STORAGE_ERROR]:
    'Failed to store or retrieve the private document securely.',
  [DocumentErrorCode.DOCUMENT_SERVICE_UNAVAILABLE]: 'Document service is not configured.',
  [DocumentErrorCode.DOCUMENT_INVALID_SERVICE_CREDENTIAL]: 'Invalid document service credential.',
  [DocumentErrorCode.DOCUMENT_NOT_AVAILABLE_FOR_STUDY]: 'Document is not available for study.',
  [DocumentErrorCode.DOCUMENT_NOT_AVAILABLE_FOR_SCHEDULE]:
    'Document is not available for schedule import.',
  [DocumentErrorCode.DOCUMENT_CONTENT_UNAVAILABLE]: 'Document content is unavailable.',
};

/** Standardized error payload emitted by document endpoints. */
export interface DocumentErrorBody {
  code: DocumentErrorCode;
  message: string;
  details?: Record<string, unknown>;
}

/** Domain validation error mapping directly to an HTTP status and stable error code. */
export class DocumentDomainError extends Error {
  readonly httpStatus: HttpStatus;
  readonly code: DocumentErrorCode;
  readonly details?: Record<string, unknown>;

  constructor(
    httpStatus: HttpStatus,
    code: DocumentErrorCode,
    message: string = DOCUMENT_ERROR_MESSAGES[code],
    details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = 'DocumentDomainError';
    this.httpStatus = httpStatus;
    this.code = code;
    this.details = details;
  }
}
