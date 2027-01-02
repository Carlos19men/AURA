import { createHash, createHmac } from 'node:crypto';
import { Test, type TestingModule } from '@nestjs/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DelegatedAuthEnv, G1AuthMode } from '../../../common/auth/delegated-auth.constants.js';
import { PrismaService } from '../../../prisma/prisma.service.js';
import { DOCUMENT_STORAGE_PORT } from '../../application/ports/document-storage.port.js';
import { ScheduleImportPurpose, StorageMode } from '../../domain/syncacademia.enums.js';
import { ScheduleStorageErrorCode } from '../../syncacademia.constants.js';
import { SyncacademiaModule } from '../../syncacademia.module.js';
import { PdfValidationConfig } from '../config/pdf-validation.config.js';
import {
  ChatDocumentStorageAdapter,
  ChatDocumentStorageError,
} from './chat-document-storage.adapter.js';
import { LocalDocumentStorageAdapter } from './local-document-storage.adapter.js';

const SECRET = 'test-syncacademia-storage-secret-at-least-32-chars';
const DOCUMENT_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const OWNER_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const PDF_BYTES = Buffer.from(
  '%PDF-1.3\n1 0 obj\n<< /Type /Catalog >>\nendobj\n%%EOF\n',
  'latin1',
);
const PDF_CHECKSUM = createHash('sha256').update(PDF_BYTES).digest('hex');

const ORIGINAL_MODE = process.env[DelegatedAuthEnv.G1_AUTH_MODE];
const ORIGINAL_URL = process.env.CHAT_API_INTERNAL_URL;
const ORIGINAL_SECRET = process.env.AURA_DELEGATED_TOKEN_SECRET;

function restoreEnv(): void {
  if (ORIGINAL_MODE === undefined) delete process.env[DelegatedAuthEnv.G1_AUTH_MODE];
  else process.env[DelegatedAuthEnv.G1_AUTH_MODE] = ORIGINAL_MODE;
  if (ORIGINAL_URL === undefined) delete process.env.CHAT_API_INTERNAL_URL;
  else process.env.CHAT_API_INTERNAL_URL = ORIGINAL_URL;
  if (ORIGINAL_SECRET === undefined) delete process.env.AURA_DELEGATED_TOKEN_SECRET;
  else process.env.AURA_DELEGATED_TOKEN_SECRET = ORIGINAL_SECRET;
}

describe('ChatDocumentStorageAdapter', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    restoreEnv();
  });

  it('wires DOCUMENT_STORAGE_PORT to ChatDocumentStorageAdapter in integrated mode without using LocalDocumentStorageAdapter', async () => {
    process.env[DelegatedAuthEnv.G1_AUTH_MODE] = G1AuthMode.INTEGRATED;
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [SyncacademiaModule],
    })
      .overrideProvider(PrismaService)
      .useValue({})
      .compile();

    const port = moduleFixture.get(DOCUMENT_STORAGE_PORT);
    const localAdapter = moduleFixture.get(LocalDocumentStorageAdapter);
    const localDescriptorSpy = vi.spyOn(localAdapter, 'getDocumentDescriptor');
    const localContentSpy = vi.spyOn(localAdapter, 'getDocumentContent');

    expect(port).toBeInstanceOf(ChatDocumentStorageAdapter);
    expect(port.storageMode).toBe(StorageMode.PLATFORM_STORAGE);

    // Synthetic local fixture IDs are rejected without falling back to LocalDocumentStorageAdapter.
    await expect(
      port.getDocumentDescriptor('doc-horario-2026-01', OWNER_ID),
    ).resolves.toBeNull();
    expect(localDescriptorSpy).not.toHaveBeenCalled();
    expect(localContentSpy).not.toHaveBeenCalled();
  });

  it('keeps LocalDocumentStorageAdapter active in local_double mode', async () => {
    process.env[DelegatedAuthEnv.G1_AUTH_MODE] = G1AuthMode.LOCAL_DOUBLE;
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [SyncacademiaModule],
    })
      .overrideProvider(PrismaService)
      .useValue({})
      .compile();

    const port = moduleFixture.get(DOCUMENT_STORAGE_PORT);
    expect(port).toBeInstanceOf(LocalDocumentStorageAdapter);
    expect(port.storageMode).toBe(StorageMode.LOCAL_DOUBLE);
  });

  it('signs descriptor and content requests with academic_schedule_import purpose and validates integrity', async () => {
    process.env.CHAT_API_INTERNAL_URL = 'http://chat-api.local:3001';
    process.env.AURA_DELEGATED_TOKEN_SECRET = SECRET;

    const adapter = new ChatDocumentStorageAdapter(new PdfValidationConfig());
    const fetchMock = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            documentId: DOCUMENT_ID,
            fileName: 'horario.pdf',
            mediaType: 'application/pdf',
            extension: '.pdf',
            sizeBytes: PDF_BYTES.length,
            checksumSha256: PDF_CHECKSUM,
            purpose: ScheduleImportPurpose.ACADEMIC_SCHEDULE_IMPORT,
            createdAt: '2026-12-30T12:00:00.000Z',
            expiresAt: '2027-01-30T12:00:00.000Z',
          }),
          {
            status: 200,
            headers: {
              'content-type': 'application/json',
              'x-aura-document-purpose': ScheduleImportPurpose.ACADEMIC_SCHEDULE_IMPORT,
            },
          },
        ),
      )
      .mockResolvedValueOnce(
        new Response(PDF_BYTES, {
          status: 200,
          headers: {
            'content-type': 'application/pdf',
            'content-length': String(PDF_BYTES.length),
            'x-aura-document-checksum': PDF_CHECKSUM,
            'x-aura-document-purpose': ScheduleImportPurpose.ACADEMIC_SCHEDULE_IMPORT,
          },
        }),
      );

    const descriptor = await adapter.getDocumentDescriptor(DOCUMENT_ID, OWNER_ID);
    expect(descriptor).toMatchObject({
      documentId: DOCUMENT_ID,
      ownerExternalId: OWNER_ID,
      allowedPurposes: [ScheduleImportPurpose.ACADEMIC_SCHEDULE_IMPORT],
      mimeType: 'application/pdf',
      extension: '.pdf',
      fileName: 'horario.pdf',
      sizeBytes: PDF_BYTES.length,
      checksumSha256: PDF_CHECKSUM,
      storageMode: StorageMode.PLATFORM_STORAGE,
      uploadedAt: '2026-12-30T12:00:00.000Z',
    });

    const content = await adapter.getDocumentContent(DOCUMENT_ID, OWNER_ID);
    expect(content).toEqual(PDF_BYTES);

    expect(fetchMock).toHaveBeenCalledTimes(2);
    const [descUrl, descInit] = fetchMock.mock.calls[0]!;
    expect(descUrl instanceof URL ? descUrl.href : '').toBe(
      `http://chat-api.local:3001/internal/documents/${DOCUMENT_ID}`,
    );
    const descHeaders = descInit?.headers as Record<string, string>;
    expect(descHeaders['x-aura-document-owner']).toBe(OWNER_ID);
    expect(descHeaders['x-aura-document-purpose']).toBe(
      ScheduleImportPurpose.ACADEMIC_SCHEDULE_IMPORT,
    );
    const expectedSig = createHmac('sha256', SECRET)
      .update(
        `aura.internal-document-read.v1\n${DOCUMENT_ID}\n${OWNER_ID}\n${descHeaders['x-aura-document-time']}\n${ScheduleImportPurpose.ACADEMIC_SCHEDULE_IMPORT}`,
      )
      .digest('hex');
    expect(descHeaders['x-aura-document-signature']).toBe(expectedSig);
    expect(descInit?.redirect).toBe('error');

    const [contentUrl] = fetchMock.mock.calls[1]!;
    expect(contentUrl instanceof URL ? contentUrl.href : '').toBe(
      `http://chat-api.local:3001/internal/documents/${DOCUMENT_ID}/content`,
    );
  });

  it('rejects non-UUID references before making any HTTP call', async () => {
    process.env.CHAT_API_INTERNAL_URL = 'http://chat-api.local:3001';
    process.env.AURA_DELEGATED_TOKEN_SECRET = SECRET;
    const fetchMock = vi.spyOn(globalThis, 'fetch');
    const adapter = new ChatDocumentStorageAdapter(new PdfValidationConfig());

    await expect(
      adapter.getDocumentDescriptor('https://evil.example/a.pdf', OWNER_ID),
    ).resolves.toBeNull();
    await expect(
      adapter.getDocumentDescriptor('doc-horario-2026-01', OWNER_ID),
    ).resolves.toBeNull();
    await expect(
      adapter.getDocumentContent('doc-horario-2026-01', OWNER_ID),
    ).rejects.toMatchObject({
      code: ScheduleStorageErrorCode.DOCUMENT_CONTENT_UNAVAILABLE,
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('maps unreachable chat-api, 403 purpose denial, and checksum mismatch to readable errors', async () => {
    process.env.CHAT_API_INTERNAL_URL = 'http://chat-api.local:3001';
    process.env.AURA_DELEGATED_TOKEN_SECRET = SECRET;
    const adapter = new ChatDocumentStorageAdapter(new PdfValidationConfig());

    vi.spyOn(globalThis, 'fetch').mockRejectedValueOnce(new TypeError('fetch failed'));
    await expect(
      adapter.getDocumentDescriptor(DOCUMENT_ID, OWNER_ID),
    ).rejects.toSatisfy(
      (err: unknown) =>
        err instanceof ChatDocumentStorageError &&
        err.code === ScheduleStorageErrorCode.DOCUMENT_STORAGE_UNAVAILABLE &&
        err.httpStatus === 503,
    );

    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response('Forbidden', { status: 403 }),
    );
    await expect(
      adapter.getDocumentDescriptor(DOCUMENT_ID, OWNER_ID),
    ).rejects.toSatisfy(
      (err: unknown) =>
        err instanceof ChatDocumentStorageError &&
        err.code === ScheduleStorageErrorCode.DOCUMENT_PURPOSE_DENIED &&
        err.httpStatus === 403,
    );

    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(PDF_BYTES, {
        status: 200,
        headers: {
          'content-type': 'application/pdf',
          'content-length': String(PDF_BYTES.length),
          'x-aura-document-checksum': '0'.repeat(64),
          'x-aura-document-purpose': ScheduleImportPurpose.ACADEMIC_SCHEDULE_IMPORT,
        },
      }),
    );
    await expect(
      adapter.getDocumentContent(DOCUMENT_ID, OWNER_ID),
    ).rejects.toSatisfy(
      (err: unknown) =>
        err instanceof ChatDocumentStorageError &&
        err.code === ScheduleStorageErrorCode.DOCUMENT_INTEGRITY_FAILED &&
        err.httpStatus === 503,
    );

    vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(
      new Response(PDF_BYTES, {
        status: 200,
        headers: {
          'content-type': 'application/pdf',
          'content-length': String(PDF_BYTES.length),
          'x-aura-document-checksum': PDF_CHECKSUM,
          'x-aura-document-purpose': 'study',
        },
      }),
    );
    await expect(
      adapter.getDocumentContent(DOCUMENT_ID, OWNER_ID),
    ).rejects.toSatisfy(
      (err: unknown) =>
        err instanceof ChatDocumentStorageError &&
        err.code === ScheduleStorageErrorCode.DOCUMENT_INTEGRITY_FAILED,
    );
  });
});
