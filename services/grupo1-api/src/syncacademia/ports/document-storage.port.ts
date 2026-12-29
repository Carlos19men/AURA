export const DOCUMENT_STORAGE_PORT = Symbol('DOCUMENT_STORAGE_PORT');

export type StorageMode = 'local_double' | 'platform_storage';

/**
 * Descriptor de documento autorizado obtenido desde el puerto de almacenamiento de plataforma.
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
 * Puerto de lectura de documentos por referencia autorizada (sin acceso directo a URLs arbitrarias).
 */
export interface DocumentStoragePort {
  readonly storageMode: StorageMode;
  getDocumentDescriptor(
    documentId: string,
  ): Promise<StoredDocumentDescriptor | null>;
}
