import type { DocumentPurpose } from '../documents.constants.js';
import type {
  CreateStoredDocumentInput,
  DocumentListCursor,
  StoredDocumentRecord,
} from '../domain/documents.types.js';

/** Input for cursor-paginated listing of active private documents owned by a user. */
export interface ListActiveDocumentsInput {
  ownerId: string;
  limit: number;
  now: Date;
  cursor?: DocumentListCursor;
}

/** Persistence port for private platform stored document metadata. */
export interface DocumentsRepositoryPort {
  create(input: CreateStoredDocumentInput): Promise<StoredDocumentRecord>;
  findByIdAndOwner(documentId: string, ownerId: string): Promise<StoredDocumentRecord | null>;
  listRecentActiveByOwner(
    ownerId: string,
    limit: number,
    now: Date,
  ): Promise<StoredDocumentRecord[]>;
  listActiveByOwnerPaginated(input: ListActiveDocumentsInput): Promise<StoredDocumentRecord[]>;
  listActiveByOwnerAndPurpose(
    ownerId: string,
    purpose: DocumentPurpose,
    now: Date,
  ): Promise<StoredDocumentRecord[]>;
  listExpired(now: Date, limit: number): Promise<StoredDocumentRecord[]>;
  deleteByIdAndOwner(documentId: string, ownerId: string): Promise<boolean>;
}
