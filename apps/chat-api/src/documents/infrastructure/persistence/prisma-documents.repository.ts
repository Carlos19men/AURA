import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../prisma/prisma.service.js';
import type { DocumentsRepositoryPort } from '../../application/documents.repository.port.js';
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
