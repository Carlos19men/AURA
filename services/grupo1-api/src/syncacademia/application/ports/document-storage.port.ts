import type { StorageMode } from '../../domain/syncacademia.enums.js';

/** Injection token for the authorized document storage port. */
export const DOCUMENT_STORAGE_PORT = Symbol('DOCUMENT_STORAGE_PORT');

/**
 * Descriptor of an authorized document retrieved through the platform document
 * storage port.
 */
export interface StoredDocumentDescriptor {
  documentId: string;
  ownerExternalId: string;
  authorizedActorIds?: string[];
  allowedPurposes: string[];
  periodId?: string;
  mimeType: string;
  extension?: string;
  fileName: string;
  sizeBytes: number;
  checksumSha256: string;
  pageCount?: number;
  storageMode: StorageMode;
  uploadedAt: string;
  metadata?: Record<string, unknown>;
}

/**
 * Port reading document metadata by authorized opaque reference without
 * permitting arbitrary external URLs.
 */
export interface DocumentStoragePort {
  readonly storageMode: StorageMode;
  getDocumentDescriptor(
    documentId: string,
    ownerExternalId?: string,
  ): Promise<StoredDocumentDescriptor | null>;
  getDocumentContent?(
    documentId: string,
    ownerExternalId?: string,
  ): Promise<Buffer | null>;
}
