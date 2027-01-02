import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { ConfigService } from '@nestjs/config';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { EnvKey } from '../../../common/constants/app.constants.js';
import { AllowedDocumentExtension, AllowedDocumentMediaType, DocumentPurpose } from '../../documents.constants.js';
import { LocalDocumentStorageAdapter } from './local-document-storage.adapter.js';

const DOC_ID = '550e8400-e29b-41d4-a716-446655440010';
const STORAGE_KEY = `${DOC_ID}.pdf`;
const PAYLOAD = Buffer.from('%PDF-1.7\nstorage adapter test\n%%EOF\n');

describe('LocalDocumentStorageAdapter', () => {
  let defaultDir: string;
  let overrideDir: string;
  let previousStorageDirEnv: string | undefined;

  beforeEach(() => {
    defaultDir = mkdtempSync(path.join(os.tmpdir(), 'aura-storage-default-'));
    overrideDir = mkdtempSync(path.join(os.tmpdir(), 'aura-storage-override-'));
    previousStorageDirEnv = process.env[EnvKey.CHAT_DOCUMENT_STORAGE_DIR];
    delete process.env[EnvKey.CHAT_DOCUMENT_STORAGE_DIR];
  });

  afterEach(() => {
    if (previousStorageDirEnv === undefined) {
      delete process.env[EnvKey.CHAT_DOCUMENT_STORAGE_DIR];
    } else {
      process.env[EnvKey.CHAT_DOCUMENT_STORAGE_DIR] = previousStorageDirEnv;
    }
    rmSync(defaultDir, { recursive: true, force: true });
    rmSync(overrideDir, { recursive: true, force: true });
  });

  it('should prioritize non-empty runtime process.env CHAT_DOCUMENT_STORAGE_DIR over ConfigService', async () => {
    const configService = {
      get: (key: string) => (key === EnvKey.CHAT_DOCUMENT_STORAGE_DIR ? defaultDir : undefined),
    } as unknown as ConfigService;

    const adapter = new LocalDocumentStorageAdapter(configService);
    process.env[EnvKey.CHAT_DOCUMENT_STORAGE_DIR] = overrideDir;

    await adapter.write({
      storageKey: STORAGE_KEY,
      buffer: PAYLOAD,
      sidecar: {
        ownerId: '00000000-0000-4000-8000-000000000001',
        documentId: DOC_ID,
        purpose: DocumentPurpose.STUDY,
        mediaType: AllowedDocumentMediaType.PDF,
        extension: AllowedDocumentExtension.PDF,
        checksumSha256: 'a'.repeat(64),
        expiresAt: '2027-01-27T00:00:00.000Z',
      },
    });

    expect(existsSync(path.join(overrideDir, STORAGE_KEY))).toBe(true);
    expect(existsSync(path.join(overrideDir, `${DOC_ID}.meta.json`))).toBe(true);
    expect(existsSync(path.join(defaultDir, STORAGE_KEY))).toBe(false);

    const readBack = await adapter.read(STORAGE_KEY);
    expect(readBack).not.toBeNull();
    expect(Buffer.compare(readBack!, PAYLOAD)).toBe(0);

    const sidecar = JSON.parse(
      readFileSync(path.join(overrideDir, `${DOC_ID}.meta.json`), 'utf8'),
    ) as Record<string, unknown>;
    expect(sidecar.documentId).toBe(DOC_ID);

    await adapter.delete(STORAGE_KEY);
    expect(existsSync(path.join(overrideDir, STORAGE_KEY))).toBe(false);
    expect(existsSync(path.join(overrideDir, `${DOC_ID}.meta.json`))).toBe(false);
  });

  it('should fall back to ConfigService when process.env CHAT_DOCUMENT_STORAGE_DIR is unset or blank', async () => {
    const configService = {
      get: (key: string) => (key === EnvKey.CHAT_DOCUMENT_STORAGE_DIR ? defaultDir : undefined),
    } as unknown as ConfigService;

    const adapter = new LocalDocumentStorageAdapter(configService);
    process.env[EnvKey.CHAT_DOCUMENT_STORAGE_DIR] = '   ';

    await adapter.write({
      storageKey: STORAGE_KEY,
      buffer: PAYLOAD,
      sidecar: {
        ownerId: '00000000-0000-4000-8000-000000000001',
        documentId: DOC_ID,
        purpose: DocumentPurpose.STUDY,
        mediaType: AllowedDocumentMediaType.PDF,
        extension: AllowedDocumentExtension.PDF,
        checksumSha256: 'b'.repeat(64),
        expiresAt: '2027-01-27T00:00:00.000Z',
      },
    });

    expect(existsSync(path.join(defaultDir, STORAGE_KEY))).toBe(true);
    expect(existsSync(path.join(overrideDir, STORAGE_KEY))).toBe(false);

    await adapter.delete(STORAGE_KEY);
    expect(existsSync(path.join(defaultDir, STORAGE_KEY))).toBe(false);
  });

  it('should write, read, and delete a markdown storage key when extension is .md', async () => {
    const configService = {
      get: (key: string) => (key === EnvKey.CHAT_DOCUMENT_STORAGE_DIR ? defaultDir : undefined),
    } as unknown as ConfigService;

    const adapter = new LocalDocumentStorageAdapter(configService);
    const mdKey = `${DOC_ID}.md`;
    const mdPayload = Buffer.from('# Study Notes\n\n$$\nE = mc^2\n$$\n', 'utf8');

    await adapter.write({
      storageKey: mdKey,
      buffer: mdPayload,
      sidecar: {
        ownerId: '00000000-0000-4000-8000-000000000001',
        documentId: DOC_ID,
        purpose: DocumentPurpose.STUDY,
        mediaType: AllowedDocumentMediaType.MARKDOWN,
        extension: AllowedDocumentExtension.MD,
        checksumSha256: 'c'.repeat(64),
        expiresAt: '2027-01-27T00:00:00.000Z',
      },
    });

    expect(existsSync(path.join(defaultDir, mdKey))).toBe(true);
    const readBack = await adapter.read(mdKey);
    expect(readBack).not.toBeNull();
    expect(readBack!.toString('utf8')).toBe(mdPayload.toString('utf8'));

    await adapter.delete(mdKey);
    expect(existsSync(path.join(defaultDir, mdKey))).toBe(false);
  });
});
