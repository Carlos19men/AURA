import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../prisma/prisma.service.js';
import type { DocumentPurpose } from '../../documents.constants.js';
import type {
  DocumentsRepositoryPort,
  ListActiveDocumentsInput,
} from '../../application/documents.repository.port.js';
import type {
  CreateStoredDocumentInput,
  StoredDocumentRecord,
} from '../../domain/documents.types.js';

/** Prisma implementation of {@link DocumentsRepositoryPort} scoped strictly by ownerId. */
@Injectable()
export class PrismaDocumentsRepository implements DocumentsRepositoryPort {
  constructor(private readonly prisma: PrismaService) {}

  async create(input: CreateStoredDocumentInput): Promise<StoredDocumentRecord> {
    return this.prisma.storedDocument.create({
      data: {
        id: input.id,
        ownerId: input.ownerId,
        originalName: input.originalName,
        mediaType: input.mediaType,
        extension: input.extension,
        sizeBytes: input.sizeBytes,
        checksumSha256: input.checksumSha256,
        purpose: input.purpose,
        storageKey: input.storageKey,
        createdAt: input.createdAt,
        expiresAt: input.expiresAt,
      },
    });
  }

  async findByIdAndOwner(
    documentId: string,
    ownerId: string,
  ): Promise<StoredDocumentRecord | null> {
    return this.prisma.storedDocument.findFirst({
      where: {
        id: documentId,
        ownerId,
      },
    });
  }

  async listRecentActiveByOwner(
    ownerId: string,
    limit: number,
    now: Date,
  ): Promise<StoredDocumentRecord[]> {
    return this.prisma.storedDocument.findMany({
      where: {
        ownerId,
        expiresAt: { gt: now },
      },
      orderBy: { createdAt: 'desc' },
      take: limit,
    });
  }

  async listActiveByOwnerPaginated(
    input: ListActiveDocumentsInput,
  ): Promise<StoredDocumentRecord[]> {
    const cursorFilter = input.cursor
      ? {
          OR: [
            { createdAt: { lt: input.cursor.createdAt } },
            {
              createdAt: input.cursor.createdAt,
              id: { lt: input.cursor.id },
            },
          ],
        }
      : {};

    return this.prisma.storedDocument.findMany({
      where: {
        ownerId: input.ownerId,
        expiresAt: { gt: input.now },
        ...cursorFilter,
      },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: input.limit + 1,
    });
  }

  async listActiveByOwnerAndPurpose(
    ownerId: string,
    purpose: DocumentPurpose,
    now: Date,
  ): Promise<StoredDocumentRecord[]> {
    return this.prisma.storedDocument.findMany({
      where: { ownerId, purpose, expiresAt: { gt: now } },
      orderBy: { createdAt: 'desc' },
    });
  }

  async listExpired(now: Date, limit: number): Promise<StoredDocumentRecord[]> {
    return this.prisma.storedDocument.findMany({
      where: { expiresAt: { lte: now } },
      orderBy: { expiresAt: 'asc' },
      take: limit,
    });
  }

  async deleteByIdAndOwner(documentId: string, ownerId: string): Promise<boolean> {
    const result = await this.prisma.storedDocument.deleteMany({
      where: {
        id: documentId,
        ownerId,
      },
    });
    return result.count > 0;
  }
}
