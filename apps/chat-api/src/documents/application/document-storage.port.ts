import type { DocumentSidecarMetadata } from '../domain/documents.types.js';

/** Storage port for persisting private document bytes and metadata sidecar files. */
export interface DocumentStoragePort {
  write(input: {
    storageKey: string;
    buffer: Buffer;
    sidecar: DocumentSidecarMetadata;
  }): Promise<void>;
  read(storageKey: string): Promise<Buffer | null>;
  delete(storageKey: string): Promise<void>;
}
