import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, unlink, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  DEFAULT_CHAT_DOCUMENT_STORAGE_DIR,
  EnvKey,
} from '../../../common/constants/app.constants.js';
import { parseDocumentStorageDir } from '../../../config/env.validation.js';
import type { DocumentStoragePort } from '../../application/document-storage.port.js';
import type { DocumentSidecarMetadata } from '../../domain/documents.types.js';

export const SAFE_STORAGE_KEY_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(pdf|xlsx|md)$/i;
const STORAGE_DIR_MODE = 0o700;
const STORAGE_FILE_MODE = 0o600;

function isNotFoundError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { code?: unknown }).code === 'ENOENT'
  );
}

/**
 * Local filesystem adapter storing private document bytes and sidecar JSON metadata
 * under `CHAT_DOCUMENT_STORAGE_DIR` using UUID-derived names and atomic temp+rename writes.
 */
@Injectable()
export class LocalDocumentStorageAdapter implements DocumentStoragePort {
  constructor(private readonly configService: ConfigService) {}

  private getBaseDirectory(): string {
    const envOverride = process.env[EnvKey.CHAT_DOCUMENT_STORAGE_DIR];
    if (typeof envOverride === 'string' && envOverride.trim().length > 0) {
      return parseDocumentStorageDir(envOverride);
    }

    const configured = this.configService.get<string>(EnvKey.CHAT_DOCUMENT_STORAGE_DIR);
    if (configured && configured.trim().length > 0) {
      return parseDocumentStorageDir(configured);
    }
    return path.resolve(process.cwd(), DEFAULT_CHAT_DOCUMENT_STORAGE_DIR);
  }

  private resolveSafePaths(storageKey: string): {
    baseDir: string;
    documentId: string;
    dataPath: string;
    sidecarPath: string;
  } {
    if (!SAFE_STORAGE_KEY_PATTERN.test(storageKey)) {
      throw new Error('Invalid storage key format.');
    }

    const baseDir = this.getBaseDirectory();
    const documentId = storageKey.slice(0, storageKey.lastIndexOf('.')).toLowerCase();
    const normalizedKey = `${documentId}${storageKey.slice(storageKey.lastIndexOf('.')).toLowerCase()}`;
    const dataPath = path.resolve(baseDir, normalizedKey);
    const sidecarPath = path.resolve(baseDir, `${documentId}.meta.json`);
    const requiredPrefix = `${baseDir}${path.sep}`;

    if (!dataPath.startsWith(requiredPrefix) || !sidecarPath.startsWith(requiredPrefix)) {
      throw new Error('Resolved document path escapes storage directory.');
    }

    return { baseDir, documentId, dataPath, sidecarPath };
  }

  private async safeUnlink(filePath: string): Promise<void> {
    try {
      await unlink(filePath);
    } catch (error) {
      if (!isNotFoundError(error)) {
        throw error;
      }
    }
  }

  async write(input: {
    storageKey: string;
    buffer: Buffer;
    sidecar: DocumentSidecarMetadata;
  }): Promise<void> {
    const { baseDir, documentId, dataPath, sidecarPath } = this.resolveSafePaths(input.storageKey);
    await mkdir(baseDir, { recursive: true, mode: STORAGE_DIR_MODE });

    const tmpSuffix = randomUUID();
    const tmpDataPath = path.resolve(baseDir, `${documentId}.${tmpSuffix}.tmp`);
    const tmpSidecarPath = path.resolve(baseDir, `${documentId}.${tmpSuffix}.meta.tmp`);
    const sidecarJson = `${JSON.stringify(input.sidecar, null, 2)}\n`;

    try {
      await writeFile(tmpDataPath, input.buffer, { mode: STORAGE_FILE_MODE });
      await rename(tmpDataPath, dataPath);

      await writeFile(tmpSidecarPath, sidecarJson, { encoding: 'utf8', mode: STORAGE_FILE_MODE });
      await rename(tmpSidecarPath, sidecarPath);
    } catch (error) {
      await Promise.allSettled([
        this.safeUnlink(tmpDataPath),
        this.safeUnlink(tmpSidecarPath),
        this.safeUnlink(dataPath),
        this.safeUnlink(sidecarPath),
      ]);
      throw error;
    }
  }

  async read(storageKey: string): Promise<Buffer | null> {
    const { dataPath } = this.resolveSafePaths(storageKey);

    try {
      return await readFile(dataPath);
    } catch (error) {
      if (isNotFoundError(error)) {
        return null;
      }
      throw error;
    }
  }

  async delete(storageKey: string): Promise<void> {
    const { dataPath, sidecarPath } = this.resolveSafePaths(storageKey);
    await Promise.all([this.safeUnlink(dataPath), this.safeUnlink(sidecarPath)]);
  }
}
