import { ConfigService } from '@nestjs/config';
import { describe, expect, it, vi } from 'vitest';
import type { DocumentStoragePort } from './document-storage.port.js';
import type { DocumentsRepositoryPort } from './documents.repository.port.js';
import { DocumentsUseCase } from './documents.use-case.js';
import type { StoredDocumentRecord } from '../domain/documents.types.js';
import { DocumentPurpose } from '../documents.constants.js';

function createStoredRecord(overrides: Partial<StoredDocumentRecord> = {}): StoredDocumentRecord {
  return {
    id: '550e8400-e29b-41d4-a716-446655440000',
    ownerId: 'owner-1',
    originalName: 'apuntes.pdf',
    mediaType: 'application/pdf',
    extension: '.pdf',
    sizeBytes: 1024,
    checksumSha256: 'abc123',
    purpose: DocumentPurpose.STUDY,
    storageKey: '550e8400-e29b-41d4-a716-446655440000.pdf',
    createdAt: new Date('2026-12-28T16:00:00.000Z'),
    expiresAt: new Date('2027-01-27T16:00:00.000Z'),
    ...overrides,
  };
}

describe('DocumentsUseCase.deleteDocument', () => {
  it('should delete only stored file bytes and repository record when owner deletes a document', async () => {
    const record = createStoredRecord();
    const repository: DocumentsRepositoryPort = {
      create: vi.fn(),
      findByIdAndOwner: vi.fn().mockResolvedValue(record),
      listRecentActiveByOwner: vi.fn(),
      listActiveByOwnerPaginated: vi.fn(),
      deleteByIdAndOwner: vi.fn().mockResolvedValue(true),
    };
    const storage: DocumentStoragePort = {
      write: vi.fn(),
      read: vi.fn(),
      delete: vi.fn().mockResolvedValue(undefined),
    };
    const configService = { get: vi.fn() } as unknown as ConfigService;
    const useCase = new DocumentsUseCase(repository, storage, configService);

    await useCase.deleteDocument(record.id, record.ownerId);

    expect(repository.findByIdAndOwner).toHaveBeenCalledWith(record.id, record.ownerId);
    expect(storage.delete).toHaveBeenCalledWith(record.storageKey);
    expect(repository.deleteByIdAndOwner).toHaveBeenCalledWith(record.id, record.ownerId);
  });
});
