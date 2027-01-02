import { describe, expect, it, vi } from 'vitest';
import type { DocumentSidecarMetadata } from '../../domain/documents.types.js';
import { S3DocumentStorageAdapter } from './s3-document-storage.adapter.js';

const KEY = '11111111-1111-4111-8111-111111111111.md';
const sidecar = {} as DocumentSidecarMetadata;

function makeAdapter(send: ReturnType<typeof vi.fn>): S3DocumentStorageAdapter {
  return new S3DocumentStorageAdapter({ send } as never, 'aura');
}

function named(name: string): Error {
  return Object.assign(new Error(name), { name });
}

describe('S3DocumentStorageAdapter', () => {
  it('should create the bucket and retry when it does not exist yet', async () => {
    const send = vi.fn().mockRejectedValueOnce(named('NoSuchBucket')).mockResolvedValue({});

    await makeAdapter(send).write({ storageKey: KEY, buffer: Buffer.from('a'), sidecar });

    const names = send.mock.calls.map(([command]) => command.constructor.name);
    expect(names).toEqual([
      'PutObjectCommand',
      'CreateBucketCommand',
      'PutObjectCommand',
      'PutObjectCommand',
    ]);
  });

  it('should return null when the object is missing', async () => {
    const send = vi.fn().mockRejectedValue(named('NoSuchKey'));

    await expect(makeAdapter(send).read(KEY)).resolves.toBeNull();
  });

  it('should reject keys that are not generated document names', async () => {
    const send = vi.fn();

    await expect(makeAdapter(send).read('../secret.md')).rejects.toThrow('storage key');
    expect(send).not.toHaveBeenCalled();
  });
});
