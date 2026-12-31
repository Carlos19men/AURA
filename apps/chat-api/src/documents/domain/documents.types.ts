import type {
  AllowedDocumentExtension,
  AllowedDocumentMediaType,
  DocumentPurpose,
  DocumentStatus,
} from '../documents.constants.js';

/** Minimal uploaded file shape provided by Express/Multer memory storage. */
export interface UploadedFileInput {
  originalname: string;
  mimetype: string;
  size: number;
  buffer: Buffer;
}

/** Validated file attributes ready to be persisted to storage and PostgreSQL. */
export interface ValidatedDocumentUpload {
  originalName: string;
  mediaType: AllowedDocumentMediaType;
  extension: AllowedDocumentExtension;
  sizeBytes: number;
  buffer: Buffer;
}

/** Persisted stored document row including internal storageKey (never exposed publicly). */
export interface StoredDocumentRecord {
  id: string;
  ownerId: string;
  originalName: string;
  mediaType: string;
  extension: string;
  sizeBytes: number;
  checksumSha256: string;
  purpose: string;
  storageKey: string;
  createdAt: Date;
  expiresAt: Date;
}

/** Input required to insert a stored document metadata record in persistence. */
export interface CreateStoredDocumentInput {
  id: string;
  ownerId: string;
  originalName: string;
  mediaType: string;
  extension: string;
  sizeBytes: number;
  checksumSha256: string;
  purpose: DocumentPurpose;
  storageKey: string;
  createdAt: Date;
  expiresAt: Date;
}

/** Sidecar JSON metadata persisted alongside the binary file on disk. */
export interface DocumentSidecarMetadata {
  ownerId: string;
  documentId: string;
  purpose: DocumentPurpose;
  mediaType: string;
  extension: string;
  checksumSha256: string;
  expiresAt: string;
}

/** Sanitized public metadata returned to the document owner (never includes storageKey or paths). */
export interface PublicStoredDocument {
  documentId: string;
  fileName: string;
  mediaType: string;
  extension: string;
  sizeBytes: number;
  checksumSha256: string;
  purpose: string;
  createdAt: Date;
  expiresAt: Date;
}

/** Public item returned in the cursor-paginated private documents list. */
export interface DocumentListItem extends PublicStoredDocument {
  status: DocumentStatus;
}

/** Decoded pagination cursor pointing to the last returned document. */
export interface DocumentListCursor {
  id: string;
  createdAt: Date;
}

/** Cursor-paginated list response for a user's active private documents. */
export interface DocumentListPage {
  items: DocumentListItem[];
  nextCursor: string | null;
}

/** Authorized binary content payload returned internally for streaming to the owner. */
export interface AuthorizedDocumentContent {
  fileName: string;
  mediaType: string;
  buffer: Buffer;
}
