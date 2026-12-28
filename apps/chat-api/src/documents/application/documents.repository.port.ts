import type {
  CreateStoredDocumentInput,
  StoredDocumentRecord,
} from '../domain/documents.types.js';

/** Persistence port for private platform stored document metadata. */
export interface DocumentsRepositoryPort {
  create(input: CreateStoredDocumentInput): Promise<StoredDocumentRecord>;
  findByIdAndOwner(documentId: string, ownerId: string): Promise<StoredDocumentRecord | null>;
  deleteByIdAndOwner(documentId: string, ownerId: string): Promise<boolean>;
}
