import {
  Inject,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnApplicationShutdown,
} from '@nestjs/common';
import {
  DOCUMENT_STORAGE,
  DOCUMENTS_REPOSITORY,
  EXPIRED_DOCUMENTS_CLEANUP_BATCH,
  EXPIRED_DOCUMENTS_CLEANUP_INTERVAL_MS,
} from '../documents.constants.js';
import type { DocumentStoragePort } from './document-storage.port.js';
import type { DocumentsRepositoryPort } from './documents.repository.port.js';

/** Deletes the files and records of expired private documents at startup and every hour. */
@Injectable()
export class ExpiredDocumentsCleanupService
  implements OnApplicationBootstrap, OnApplicationShutdown
{
  private readonly logger = new Logger(ExpiredDocumentsCleanupService.name);
  private timer: NodeJS.Timeout | undefined;

  constructor(
    @Inject(DOCUMENTS_REPOSITORY)
    private readonly repository: DocumentsRepositoryPort,
    @Inject(DOCUMENT_STORAGE)
    private readonly storage: DocumentStoragePort,
  ) {}

  onApplicationBootstrap(): void {
    const run = (): void => {
      void this.deleteExpired().catch(() => {
        this.logger.warn('Expired documents could not be listed; the next run will retry.');
      });
    };
    run();
    this.timer = setInterval(run, EXPIRED_DOCUMENTS_CLEANUP_INTERVAL_MS);
    this.timer.unref();
  }

  onApplicationShutdown(): void {
    clearInterval(this.timer);
  }

  /** Deletes one batch and returns how many documents were removed. */
  async deleteExpired(now: Date = new Date()): Promise<number> {
    const expired = await this.repository.listExpired(now, EXPIRED_DOCUMENTS_CLEANUP_BATCH);
    let deleted = 0;
    for (const document of expired) {
      try {
        // The file goes first: if it fails, the record stays and the next run retries.
        await this.storage.delete(document.storageKey);
        await this.repository.deleteByIdAndOwner(document.id, document.ownerId);
        deleted += 1;
      } catch {
        this.logger.warn(`Expired document could not be deleted: documentId=${document.id}`);
      }
    }
    if (deleted > 0) {
      this.logger.log(`Expired documents deleted: count=${deleted}`);
    }
    return deleted;
  }
}
