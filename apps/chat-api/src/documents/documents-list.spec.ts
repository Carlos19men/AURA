import { BadRequestException } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import { describe, expect, it, vi } from 'vitest';
import type { DocumentStoragePort } from './application/document-storage.port.js';
import type { DocumentsRepositoryPort } from './application/documents.repository.port.js';
import { DocumentsUseCase } from './application/documents.use-case.js';
import {
  AllowedDocumentExtension,
  AllowedDocumentMediaType,
  DEFAULT_DOCUMENT_LIST_LIMIT,
  DOCUMENT_ERROR_MESSAGES,
  DocumentErrorCode,
  DocumentPurpose,
  DocumentStatus,
} from './documents.constants.js';
import {
  decodeDocumentCursor,
  encodeDocumentCursor,
  toDocumentListItem,
} from './domain/document.validator.js';
import type { StoredDocumentRecord } from './domain/documents.types.js';

const OWNER_ID = '11111111-1111-4111-8111-111111111111';
const DOC_ONE_ID = '22222222-2222-4222-8222-222222222222';
const DOC_TWO_ID = '33333333-3333-4333-8333-333333333333';
const DOC_THREE_ID = '44444444-4444-4444-8444-444444444444';

function buildRecord(
  id: string,
  createdAt: Date,
  overrides: Partial<StoredDocumentRecord> = {},
): StoredDocumentRecord {
  const expiresAt = new Date(createdAt.getTime() + 86_400_000 * 30);
  return {
    id,
    ownerId: OWNER_ID,
    originalName: 'notes.pdf',
    mediaType: AllowedDocumentMediaType.PDF,
    extension: AllowedDocumentExtension.PDF,
    sizeBytes: 1024,
    checksumSha256: 'abc123',
    purpose: DocumentPurpose.STUDY,
    storageKey: `${id}.pdf`,
    createdAt,
    expiresAt,
    ...overrides,
  };
}

function buildUseCase(repository: DocumentsRepositoryPort): DocumentsUseCase {
  const storage = {
    write: vi.fn(),
    read: vi.fn(),
    delete: vi.fn(),
  } as unknown as DocumentStoragePort;
  const configService = {
    get: vi.fn(),
  } as unknown as ConfigService;
  return new DocumentsUseCase(repository, storage, configService);
}

describe('document cursor helpers', () => {
  it('should round-trip cursor payload when valid id and date are provided', () => {
    // Arrange
    const createdAt = new Date('2026-12-28T16:00:00.000Z');

    // Act
    const encoded = encodeDocumentCursor({ id: DOC_ONE_ID, createdAt });
    const decoded = decodeDocumentCursor(encoded);

    // Assert
    expect(decoded.id).toBe(DOC_ONE_ID);
    expect(decoded.createdAt.toISOString()).toBe(createdAt.toISOString());
  });

  it('should throw DOCUMENT_INVALID_CURSOR when cursor is malformed', () => {
    // Arrange
    const malformed = 'not-a-valid-cursor!!!';

    // Act & Assert
    expect(() => decodeDocumentCursor(malformed)).toThrowError(
      expect.objectContaining({
        code: DocumentErrorCode.DOCUMENT_INVALID_CURSOR,
      }),
    );
  });

  it('should throw DOCUMENT_INVALID_CURSOR when cursor has invalid uuid', () => {
    // Arrange
    const payload = JSON.stringify({
      id: 'not-a-uuid',
      createdAt: '2026-12-28T16:00:00.000Z',
    });
    const encoded = Buffer.from(payload, 'utf8').toString('base64url');

    // Act & Assert
    expect(() => decodeDocumentCursor(encoded)).toThrowError(
      expect.objectContaining({
        code: DocumentErrorCode.DOCUMENT_INVALID_CURSOR,
      }),
    );
  });
});

describe('toDocumentListItem', () => {
  it('should include available status and omit storageKey when mapping a record', () => {
    // Arrange
    const record = buildRecord(DOC_ONE_ID, new Date('2026-12-28T16:00:00.000Z'));

    // Act
    const mapped = toDocumentListItem(record);

    // Assert
    expect(mapped.documentId).toBe(DOC_ONE_ID);
    expect(mapped.fileName).toBe(record.originalName);
    expect(mapped.mediaType).toBe(record.mediaType);
    expect(mapped.sizeBytes).toBe(record.sizeBytes);
    expect(mapped.createdAt).toEqual(record.createdAt);
    expect(mapped.status).toBe(DocumentStatus.AVAILABLE);
    expect('storageKey' in mapped).toBe(false);
    expect('ownerId' in mapped).toBe(false);
  });
});

describe('DocumentsUseCase.listDocuments', () => {
  it('should return paginated items with nextCursor when more records exist', async () => {
    // Arrange
    const first = buildRecord(DOC_ONE_ID, new Date('2026-12-30T12:00:00.000Z'));
    const second = buildRecord(DOC_TWO_ID, new Date('2026-12-29T12:00:00.000Z'));
    const third = buildRecord(DOC_THREE_ID, new Date('2026-12-28T12:00:00.000Z'));
    const listActiveByOwnerPaginated = vi.fn().mockResolvedValue([first, second, third]);
    const repository = {
      listActiveByOwnerPaginated,
    } as unknown as DocumentsRepositoryPort;
    const useCase = buildUseCase(repository);

    // Act
    const page = await useCase.listDocuments({
      ownerId: OWNER_ID,
      limit: 2,
    });

    // Assert
    expect(page.items).toHaveLength(2);
    expect(page.items[0].documentId).toBe(DOC_ONE_ID);
    expect(page.items[1].documentId).toBe(DOC_TWO_ID);
    expect(page.items[0].status).toBe(DocumentStatus.AVAILABLE);
    expect(page.nextCursor).not.toBeNull();
    expect(decodeDocumentCursor(page.nextCursor as string).id).toBe(DOC_TWO_ID);
  });

  it('should return null nextCursor when result fits within requested limit', async () => {
    // Arrange
    const first = buildRecord(DOC_ONE_ID, new Date('2026-12-30T12:00:00.000Z'));
    const listActiveByOwnerPaginated = vi.fn().mockResolvedValue([first]);
    const repository = {
      listActiveByOwnerPaginated,
    } as unknown as DocumentsRepositoryPort;
    const useCase = buildUseCase(repository);

    // Act
    const page = await useCase.listDocuments({ ownerId: OWNER_ID });

    // Assert
    expect(listActiveByOwnerPaginated).toHaveBeenCalledWith(
      expect.objectContaining({
        ownerId: OWNER_ID,
        limit: DEFAULT_DOCUMENT_LIST_LIMIT,
      }),
    );
    expect(page.items).toHaveLength(1);
    expect(page.nextCursor).toBeNull();
  });

  it('should throw BadRequestException when cursor query param is invalid', async () => {
    // Arrange
    const listActiveByOwnerPaginated = vi.fn();
    const repository = {
      listActiveByOwnerPaginated,
    } as unknown as DocumentsRepositoryPort;
    const useCase = buildUseCase(repository);

    // Act & Assert
    await expect(
      useCase.listDocuments({
        ownerId: OWNER_ID,
        cursor: 'bad-cursor',
      }),
    ).rejects.toThrow(BadRequestException);

    try {
      await useCase.listDocuments({
        ownerId: OWNER_ID,
        cursor: 'bad-cursor',
      });
    } catch (error) {
      const response = (error as BadRequestException).getResponse();
      expect(response).toEqual({
        code: DocumentErrorCode.DOCUMENT_INVALID_CURSOR,
        message: DOCUMENT_ERROR_MESSAGES[DocumentErrorCode.DOCUMENT_INVALID_CURSOR],
      });
    }
    expect(listActiveByOwnerPaginated).not.toHaveBeenCalled();
  });
});
