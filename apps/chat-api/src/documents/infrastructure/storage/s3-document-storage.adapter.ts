import {
  CreateBucketCommand,
  DeleteObjectCommand,
  GetObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import type { DocumentStoragePort } from '../../application/document-storage.port.js';
import type { DocumentSidecarMetadata } from '../../domain/documents.types.js';
import { SAFE_STORAGE_KEY_PATTERN } from './local-document-storage.adapter.js';

const NO_SUCH_BUCKET = 'NoSuchBucket';
const NO_SUCH_KEY = 'NoSuchKey';

/**
 * Object storage adapter for any S3-compatible service (AWS S3, Cloud Storage
 * interoperability, SeaweedFS). Lets several chat-api instances share documents.
 */
export class S3DocumentStorageAdapter implements DocumentStoragePort {
  constructor(
    private readonly client: Pick<S3Client, 'send'>,
    private readonly bucket: string,
  ) {}

  async write(input: {
    storageKey: string;
    buffer: Buffer;
    sidecar: DocumentSidecarMetadata;
  }): Promise<void> {
    await this.put(this.safeKey(input.storageKey), input.buffer);
    await this.put(this.sidecarKey(input.storageKey), JSON.stringify(input.sidecar));
  }

  async read(storageKey: string): Promise<Buffer | null> {
    const command = new GetObjectCommand({ Bucket: this.bucket, Key: this.safeKey(storageKey) });
    try {
      const result = await this.client.send(command);
      const bytes = await result.Body?.transformToByteArray();
      return bytes ? Buffer.from(bytes) : null;
    } catch (error) {
      if (error instanceof Error && error.name === NO_SUCH_KEY) {
        return null;
      }
      throw error;
    }
  }

  async delete(storageKey: string): Promise<void> {
    for (const Key of [this.safeKey(storageKey), this.sidecarKey(storageKey)]) {
      await this.client.send(new DeleteObjectCommand({ Bucket: this.bucket, Key }));
    }
  }

  private async put(Key: string, Body: Buffer | string): Promise<void> {
    const command = new PutObjectCommand({ Bucket: this.bucket, Key, Body });
    try {
      await this.client.send(command);
    } catch (error) {
      if (!(error instanceof Error) || error.name !== NO_SUCH_BUCKET) {
        throw error;
      }
      await this.client.send(new CreateBucketCommand({ Bucket: this.bucket }));
      await this.client.send(command);
    }
  }

  private safeKey(storageKey: string): string {
    if (!SAFE_STORAGE_KEY_PATTERN.test(storageKey)) {
      throw new Error('Invalid storage key format.');
    }
    return storageKey.toLowerCase();
  }

  private sidecarKey(storageKey: string): string {
    const key = this.safeKey(storageKey);
    return `${key.slice(0, key.lastIndexOf('.'))}.meta.json`;
  }
}
