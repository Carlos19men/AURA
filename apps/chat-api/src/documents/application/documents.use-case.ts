import { createHash, randomUUID } from 'node:crypto';
import {
  BadRequestException,
  GoneException,
  HttpException,
  Inject,
  Injectable,
  InternalServerErrorException,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  DEFAULT_CHAT_DOCUMENT_RETENTION_DAYS,
  DEFAULT_CHAT_MAX_DOCUMENT_BYTES,
  EnvKey,
} from '../../common/constants/app.constants.js';
import {
  DEFAULT_DOCUMENT_LIST_LIMIT,
  DOCUMENT_ERROR_MESSAGES,
  DOCUMENT_STORAGE,
  DOCUMENTS_REPOSITORY,
  DocumentDomainError,
  DocumentErrorCode,
  MILLISECONDS_PER_DAY,
  type DocumentErrorBody,
  type DocumentPurpose,
} from '../documents.constants.js';
import {
  decodeDocumentCursor,
  encodeDocumentCursor,
  parseDocumentPurpose,
  toDocumentListItem,
  toPublicStoredDocument,
  validateUploadedDocument,
} from '../domain/document.validator.js';
import type {
  AuthorizedDocumentContent,
  DocumentListCursor,
  DocumentListPage,
  PublicStoredDocument,
  UploadedFileInput,
} from '../domain/documents.types.js';
import type { DocumentStoragePort } from './document-storage.port.js';
import type { DocumentsRepositoryPort } from './documents.repository.port.js';

function toHttpException(error: DocumentDomainError): HttpException {
  const body: DocumentErrorBody = {
    code: error.code,
    message: error.message,
    ...(error.details ? { details: error.details } : {}),
  };
  return new HttpException(body, error.httpStatus);
}

/** Application use cases managing private uploaded documents scoped to the authenticated owner. */
@Injectable()
export class DocumentsUseCase {
  constructor(
    @Inject(DOCUMENTS_REPOSITORY)
    private readonly repository: DocumentsRepositoryPort,
    @Inject(DOCUMENT_STORAGE)
    private readonly storage: DocumentStoragePort,
    private readonly configService: ConfigService,
  ) {}

  private getMaxDocumentBytes(): number {
    return (
      this.configService.get<number>(EnvKey.CHAT_MAX_DOCUMENT_BYTES) ??
      DEFAULT_CHAT_MAX_DOCUMENT_BYTES
    );
  }

  private getRetentionDays(): number {
    return (
      this.configService.get<number>(EnvKey.CHAT_DOCUMENT_RETENTION_DAYS) ??
      DEFAULT_CHAT_DOCUMENT_RETENTION_DAYS
    );
  }

  /**
   * Validates, hashes, atomically writes bytes + sidecar, and persists metadata for a private document.
   * Rolls back written files if database persistence fails so no orphan records or files remain.
   */
  async uploadDocument(input: {
    ownerId: string;
    file: UploadedFileInput | undefined;
    purpose?: unknown;
    /** Days the document is kept, when it differs from the configured retention. */
    retentionDays?: number;
  }): Promise<PublicStoredDocument> {
    let validated;
    let purpose;
    try {
      validated = validateUploadedDocument(input.file, this.getMaxDocumentBytes());
      purpose = parseDocumentPurpose(input.purpose);
    } catch (error) {
      if (error instanceof DocumentDomainError) {
        throw toHttpException(error);
      }
      throw error;
    }

    const documentId = randomUUID();
    const storageKey = `${documentId}${validated.extension}`;
    const checksumSha256 = createHash('sha256').update(validated.buffer).digest('hex');
    const createdAt = new Date();
    const retentionDays = input.retentionDays ?? this.getRetentionDays();
    const expiresAt = new Date(createdAt.getTime() + retentionDays * MILLISECONDS_PER_DAY);

    try {
      await this.storage.write({
        storageKey,
        buffer: validated.buffer,
        sidecar: {
          ownerId: input.ownerId,
          documentId,
          purpose,
          mediaType: validated.mediaType,
          extension: validated.extension,
          checksumSha256,
          expiresAt: expiresAt.toISOString(),
        },
      });
    } catch {
      const body: DocumentErrorBody = {
        code: DocumentErrorCode.DOCUMENT_STORAGE_ERROR,
        message: DOCUMENT_ERROR_MESSAGES[DocumentErrorCode.DOCUMENT_STORAGE_ERROR],
      };
      throw new InternalServerErrorException(body);
    }

    try {
      const created = await this.repository.create({
        id: documentId,
        ownerId: input.ownerId,
        originalName: validated.originalName,
        mediaType: validated.mediaType,
        extension: validated.extension,
        sizeBytes: validated.sizeBytes,
        checksumSha256,
        purpose,
        storageKey,
        createdAt,
        expiresAt,
      });

      return toPublicStoredDocument(created);
    } catch {
      await this.storage.delete(storageKey).catch(() => undefined);
      const body: DocumentErrorBody = {
        code: DocumentErrorCode.DOCUMENT_STORAGE_ERROR,
        message: DOCUMENT_ERROR_MESSAGES[DocumentErrorCode.DOCUMENT_STORAGE_ERROR],
      };
      throw new InternalServerErrorException(body);
    }
  }

  /**
   * Returns sanitized metadata for an owned, non-expired document.
   * Non-existent, foreign, or expired documents return 404.
   */
  async getDocumentMetadata(documentId: string, ownerId: string): Promise<PublicStoredDocument> {
    const record = await this.repository.findByIdAndOwner(documentId, ownerId);

    if (!record || record.expiresAt.getTime() <= Date.now()) {
      const body: DocumentErrorBody = {
        code: DocumentErrorCode.DOCUMENT_NOT_FOUND,
        message: DOCUMENT_ERROR_MESSAGES[DocumentErrorCode.DOCUMENT_NOT_FOUND],
      };
      throw new NotFoundException(body);
    }

    return toPublicStoredDocument(record);
  }

  /**
   * Returns binary content strictly for the authenticated owner.
   * Returns 404 for non-existent or foreign documents, and 410 Gone when the owner's document expired.
   */
  async getDocumentContent(
    documentId: string,
    ownerId: string,
  ): Promise<AuthorizedDocumentContent> {
    const record = await this.repository.findByIdAndOwner(documentId, ownerId);

    if (!record) {
      const body: DocumentErrorBody = {
        code: DocumentErrorCode.DOCUMENT_NOT_FOUND,
        message: DOCUMENT_ERROR_MESSAGES[DocumentErrorCode.DOCUMENT_NOT_FOUND],
      };
      throw new NotFoundException(body);
    }

    if (record.expiresAt.getTime() <= Date.now()) {
      const body: DocumentErrorBody = {
        code: DocumentErrorCode.DOCUMENT_EXPIRED,
        message: DOCUMENT_ERROR_MESSAGES[DocumentErrorCode.DOCUMENT_EXPIRED],
      };
      throw new GoneException(body);
    }

    const buffer = await this.storage.read(record.storageKey);
    if (!buffer) {
      const body: DocumentErrorBody = {
        code: DocumentErrorCode.DOCUMENT_NOT_FOUND,
        message: DOCUMENT_ERROR_MESSAGES[DocumentErrorCode.DOCUMENT_NOT_FOUND],
      };
      throw new NotFoundException(body);
    }

    return {
      fileName: record.originalName,
      mediaType: record.mediaType,
      buffer,
    };
  }

  /** Lists recent non-expired documents owned by the user, newest first. */
  async listRecentDocuments(ownerId: string, limit = 5): Promise<PublicStoredDocument[]> {
    const records = await this.repository.listRecentActiveByOwner(ownerId, limit, new Date());
    return records.map(toPublicStoredDocument);
  }

  /** Lists the owner's non-expired documents with one purpose, newest first. */
  async listDocumentsByPurpose(
    ownerId: string,
    purpose: DocumentPurpose,
  ): Promise<PublicStoredDocument[]> {
    const records = await this.repository.listActiveByOwnerAndPurpose(ownerId, purpose, new Date());
    return records.map(toPublicStoredDocument);
  }

  /**
   * Lists active (non-expired, non-deleted) private documents owned by the user
   * using keyset cursor pagination ordered by `(createdAt DESC, id DESC)`.
   */
  async listDocuments(input: {
    ownerId: string;
    limit?: number;
    cursor?: string;
  }): Promise<DocumentListPage> {
    const limit = input.limit ?? DEFAULT_DOCUMENT_LIST_LIMIT;
    let decodedCursor: DocumentListCursor | undefined;
    if (input.cursor !== undefined) {
      try {
        decodedCursor = decodeDocumentCursor(input.cursor);
      } catch (error) {
        if (error instanceof DocumentDomainError) {
          const body: DocumentErrorBody = {
            code: error.code,
            message: error.message,
            ...(error.details ? { details: error.details } : {}),
          };
          throw new BadRequestException(body);
        }
        throw error;
      }
    }

    const records = await this.repository.listActiveByOwnerPaginated({
      ownerId: input.ownerId,
      limit,
      now: new Date(),
      cursor: decodedCursor,
    });
    const hasMore = records.length > limit;
    const pageRecords = hasMore ? records.slice(0, limit) : records;
    const lastRecord = pageRecords.length > 0 ? pageRecords[pageRecords.length - 1] : undefined;
    const nextCursor = hasMore && lastRecord ? encodeDocumentCursor(lastRecord) : null;

    return {
      items: pageRecords.map(toDocumentListItem),
      nextCursor,
    };
  }

  /**
   * Deletes bytes, sidecar metadata, and database row strictly for the authenticated owner.
   * Returns 404 with no side effects when the document does not exist or belongs to another user.
   */
  async deleteDocument(documentId: string, ownerId: string): Promise<void> {
    const record = await this.repository.findByIdAndOwner(documentId, ownerId);

    if (!record) {
      const body: DocumentErrorBody = {
        code: DocumentErrorCode.DOCUMENT_NOT_FOUND,
        message: DOCUMENT_ERROR_MESSAGES[DocumentErrorCode.DOCUMENT_NOT_FOUND],
      };
      throw new NotFoundException(body);
    }

    try {
      await this.storage.delete(record.storageKey);
    } catch {
      const body: DocumentErrorBody = {
        code: DocumentErrorCode.DOCUMENT_STORAGE_ERROR,
        message: DOCUMENT_ERROR_MESSAGES[DocumentErrorCode.DOCUMENT_STORAGE_ERROR],
      };
      throw new InternalServerErrorException(body);
    }

    const deleted = await this.repository.deleteByIdAndOwner(documentId, ownerId);
    if (!deleted) {
      const body: DocumentErrorBody = {
        code: DocumentErrorCode.DOCUMENT_NOT_FOUND,
        message: DOCUMENT_ERROR_MESSAGES[DocumentErrorCode.DOCUMENT_NOT_FOUND],
      };
      throw new NotFoundException(body);
    }
  }
}
