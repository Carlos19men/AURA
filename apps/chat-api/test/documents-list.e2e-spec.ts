import {
  ExecutionContext,
  INestApplication,
  Injectable,
} from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerModule } from '@nestjs/throttler';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { AuthenticatedUser } from '../src/auth/domain/session.types.js';
import type { DocumentStoragePort } from '../src/documents/application/document-storage.port.js';
import type {
  DocumentsRepositoryPort,
  ListActiveDocumentsInput,
} from '../src/documents/application/documents.repository.port.js';
import { DocumentsModule } from '../src/documents/documents.module.js';
import {
  AllowedDocumentMediaType,
  DOCUMENT_STORAGE,
  DOCUMENTS_REPOSITORY,
  DOCUMENTS_ROUTE_PREFIX,
  DocumentErrorCode,
  DocumentStatus,
} from '../src/documents/documents.constants.js';
import type {
  CreateStoredDocumentInput,
  DocumentSidecarMetadata,
  StoredDocumentRecord,
} from '../src/documents/domain/documents.types.js';
import { PrismaDocumentsRepository } from '../src/documents/infrastructure/persistence/prisma-documents.repository.js';
import { LocalDocumentStorageAdapter } from '../src/documents/infrastructure/storage/local-document-storage.adapter.js';

const USER_A_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const USER_B_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const TEST_USER_HEADER = 'x-test-user-id';
const PDF_CONTENT = Buffer.from('%PDF-1.4\nhello world\n', 'utf8');

@Injectable()
class TestAuthGuard {
  canActivate(context: ExecutionContext): boolean {
    const req = context.switchToHttp().getRequest<{
      headers: Record<string, string | undefined>;
      user?: AuthenticatedUser;
    }>();
    const userId = req.headers[TEST_USER_HEADER] ?? USER_A_ID;
    req.user = {
      userId,
      sessionId: `session-${userId}`,
      email: `${userId}@example.com`,
      displayName: 'Test User',
      role: 'USER',
    };
    return true;
  }
}

class InMemoryDocumentsRepository implements DocumentsRepositoryPort {
  records = new Map<string, StoredDocumentRecord>();

  async create(input: CreateStoredDocumentInput): Promise<StoredDocumentRecord> {
    const record: StoredDocumentRecord = { ...input };
    this.records.set(record.id, record);
    return record;
  }

  async findByIdAndOwner(
    documentId: string,
    ownerId: string,
  ): Promise<StoredDocumentRecord | null> {
    const record = this.records.get(documentId);
    if (!record || record.ownerId !== ownerId) {
      return null;
    }
    return record;
  }

  async listRecentActiveByOwner(
    ownerId: string,
    limit: number,
    now: Date,
  ): Promise<StoredDocumentRecord[]> {
    return this.listActiveByOwnerPaginated({ ownerId, limit, now });
  }

  async listActiveByOwnerPaginated(
    input: ListActiveDocumentsInput,
  ): Promise<StoredDocumentRecord[]> {
    const sorted = Array.from(this.records.values())
      .filter((record) => record.ownerId === input.ownerId && record.expiresAt > input.now)
      .sort((a, b) => {
        const diff = b.createdAt.getTime() - a.createdAt.getTime();
        if (diff !== 0) {
          return diff;
        }
        return b.id.localeCompare(a.id);
      });

    const filtered = input.cursor
      ? sorted.filter((record) => {
          const time = record.createdAt.getTime();
          const cursorTime = input.cursor!.createdAt.getTime();
          if (time < cursorTime) {
            return true;
          }
          if (time === cursorTime) {
            return record.id.localeCompare(input.cursor!.id) < 0;
          }
          return false;
        })
      : sorted;

    return filtered.slice(0, input.limit + 1);
  }

  async listActiveByOwnerAndPurpose(): Promise<StoredDocumentRecord[]> {
    return [];
  }

  async listExpired(): Promise<StoredDocumentRecord[]> {
    return [];
  }

  async deleteByIdAndOwner(documentId: string, ownerId: string): Promise<boolean> {
    const record = this.records.get(documentId);
    if (!record || record.ownerId !== ownerId) {
      return false;
    }
    return this.records.delete(documentId);
  }
}

class InMemoryDocumentStorage implements DocumentStoragePort {
  files = new Map<string, { buffer: Buffer; sidecar: DocumentSidecarMetadata }>();

  async write(input: {
    storageKey: string;
    buffer: Buffer;
    sidecar: DocumentSidecarMetadata;
  }): Promise<void> {
    this.files.set(input.storageKey, {
      buffer: input.buffer,
      sidecar: input.sidecar,
    });
  }

  async read(storageKey: string): Promise<Buffer | null> {
    return this.files.get(storageKey)?.buffer ?? null;
  }

  async delete(storageKey: string): Promise<void> {
    this.files.delete(storageKey);
  }
}

describe('Documents list and isolation (e2e)', () => {
  let app: INestApplication;
  let repository: InMemoryDocumentsRepository;
  let storage: InMemoryDocumentStorage;

  beforeAll(async () => {
    repository = new InMemoryDocumentsRepository();
    storage = new InMemoryDocumentStorage();

    const moduleRef = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({
          isGlobal: true,
          ignoreEnvFile: true,
        }),
        DocumentsModule,
        ThrottlerModule.forRoot(),
      ],
      providers: [
        {
          provide: APP_GUARD,
          useClass: TestAuthGuard,
        },
      ],
    })
      .overrideProvider(PrismaDocumentsRepository)
      .useValue(repository)
      .overrideProvider(LocalDocumentStorageAdapter)
      .useValue(storage)
      .overrideProvider(DOCUMENTS_REPOSITORY)
      .useValue(repository)
      .overrideProvider(DOCUMENT_STORAGE)
      .useValue(storage)
      .compile();

    app = moduleRef.createNestApplication();
    await app.init();
  });

  beforeEach(() => {
    repository.records.clear();
    storage.files.clear();
  });

  afterAll(async () => {
    await app?.close();
  });

  async function uploadPdfAs(userId: string, fileName: string): Promise<string> {
    const response = await request(app.getHttpServer())
      .post(`/${DOCUMENTS_ROUTE_PREFIX}`)
      .set(TEST_USER_HEADER, userId)
      .attach('file', PDF_CONTENT, {
        filename: fileName,
        contentType: AllowedDocumentMediaType.PDF,
      })
      .expect(201);
    return response.body.documentId as string;
  }

  it('should paginate own active documents with cursor and exclude expired ones', async () => {
    // Arrange
    const doc1 = await uploadPdfAs(USER_A_ID, 'one.pdf');
    const doc2 = await uploadPdfAs(USER_A_ID, 'two.pdf');
    const doc3 = await uploadPdfAs(USER_A_ID, 'three.pdf');
    const expiredId = await uploadPdfAs(USER_A_ID, 'expired.pdf');

    const expired = repository.records.get(expiredId)!;
    expired.expiresAt = new Date(Date.now() - 1_000);

    // Act: first page of size 2
    const page1 = await request(app.getHttpServer())
      .get(`/${DOCUMENTS_ROUTE_PREFIX}?limit=2`)
      .set(TEST_USER_HEADER, USER_A_ID)
      .expect(200);

    // Assert: first page
    expect(page1.body.items).toHaveLength(2);
    expect(page1.body.nextCursor).toEqual(expect.any(String));
    expect(page1.body.items[0]).toEqual(
      expect.objectContaining({
        documentId: expect.any(String),
        fileName: expect.any(String),
        mediaType: AllowedDocumentMediaType.PDF,
        sizeBytes: PDF_CONTENT.length,
        createdAt: expect.any(String),
        status: DocumentStatus.AVAILABLE,
      }),
    );

    // Act: second page using cursor
    const page2 = await request(app.getHttpServer())
      .get(`/${DOCUMENTS_ROUTE_PREFIX}?limit=2&cursor=${encodeURIComponent(page1.body.nextCursor)}`)
      .set(TEST_USER_HEADER, USER_A_ID)
      .expect(200);

    // Assert: second page completes the 3 active documents without the expired one
    expect(page2.body.items).toHaveLength(1);
    expect(page2.body.nextCursor).toBeNull();
    const returnedIds = [
      ...page1.body.items.map((item: { documentId: string }) => item.documentId),
      ...page2.body.items.map((item: { documentId: string }) => item.documentId),
    ];
    expect(new Set(returnedIds)).toEqual(new Set([doc1, doc2, doc3]));
    expect(returnedIds).not.toContain(expiredId);
  });

  it('should prevent another account from listing, reading, or deleting foreign documents', async () => {
    // Arrange
    const docId = await uploadPdfAs(USER_A_ID, 'private.pdf');

    // Act & Assert: list
    const listResponse = await request(app.getHttpServer())
      .get(`/${DOCUMENTS_ROUTE_PREFIX}`)
      .set(TEST_USER_HEADER, USER_B_ID)
      .expect(200);
    expect(listResponse.body.items).toEqual([]);
    expect(listResponse.body.nextCursor).toBeNull();

    // Act & Assert: metadata
    await request(app.getHttpServer())
      .get(`/${DOCUMENTS_ROUTE_PREFIX}/${docId}`)
      .set(TEST_USER_HEADER, USER_B_ID)
      .expect(404);

    // Act & Assert: content
    await request(app.getHttpServer())
      .get(`/${DOCUMENTS_ROUTE_PREFIX}/${docId}/content`)
      .set(TEST_USER_HEADER, USER_B_ID)
      .expect(404);

    // Act & Assert: delete
    await request(app.getHttpServer())
      .delete(`/${DOCUMENTS_ROUTE_PREFIX}/${docId}`)
      .set(TEST_USER_HEADER, USER_B_ID)
      .expect(404);
  });

  it('should return 404 when reading a document after deleting it', async () => {
    // Arrange
    const docId = await uploadPdfAs(USER_A_ID, 'to-delete.pdf');

    // Act: delete
    await request(app.getHttpServer())
      .delete(`/${DOCUMENTS_ROUTE_PREFIX}/${docId}`)
      .set(TEST_USER_HEADER, USER_A_ID)
      .expect(204);

    // Assert: reading metadata and content returns 404
    const readResponse = await request(app.getHttpServer())
      .get(`/${DOCUMENTS_ROUTE_PREFIX}/${docId}`)
      .set(TEST_USER_HEADER, USER_A_ID)
      .expect(404);
    expect(readResponse.body.code).toBe(DocumentErrorCode.DOCUMENT_NOT_FOUND);

    await request(app.getHttpServer())
      .get(`/${DOCUMENTS_ROUTE_PREFIX}/${docId}/content`)
      .set(TEST_USER_HEADER, USER_A_ID)
      .expect(404);

    // Assert: deleted document is excluded from list
    const listResponse = await request(app.getHttpServer())
      .get(`/${DOCUMENTS_ROUTE_PREFIX}`)
      .set(TEST_USER_HEADER, USER_A_ID)
      .expect(200);
    expect(listResponse.body.items).toEqual([]);
  });
});
