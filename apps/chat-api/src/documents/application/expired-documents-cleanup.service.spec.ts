import { Logger } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import type { StoredDocumentRecord } from '../domain/documents.types.js';
import type { DocumentStoragePort } from './document-storage.port.js';
import type { DocumentsRepositoryPort } from './documents.repository.port.js';
import { ExpiredDocumentsCleanupService } from './expired-documents-cleanup.service.js';

const NOW = new Date('2027-01-02T12:00:00.000Z');

describe('ExpiredDocumentsCleanupService', () => {
  it('should keep the record when its file cannot be deleted and go on with the rest', async () => {
    vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    const expired = ['one', 'two'].map(
      (id) => ({ id, ownerId: 'owner', storageKey: `${id}.pdf` }) as StoredDocumentRecord,
    );
    const repository = {
      listExpired: vi.fn().mockResolvedValue(expired),
      deleteByIdAndOwner: vi.fn().mockResolvedValue(true),
    };
    const storage = {
      delete: vi.fn().mockRejectedValueOnce(new Error('disk')).mockResolvedValue(undefined),
    };
    const service = new ExpiredDocumentsCleanupService(
      repository as unknown as DocumentsRepositoryPort,
      storage as unknown as DocumentStoragePort,
    );

    await expect(service.deleteExpired(NOW)).resolves.toBe(1);

    expect(repository.listExpired).toHaveBeenCalledWith(NOW, expect.any(Number));
    expect(repository.deleteByIdAndOwner).toHaveBeenCalledExactlyOnceWith('two', 'owner');
  });
});
