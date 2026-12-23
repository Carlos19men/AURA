import {
  Inject,
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
  Optional,
} from '@nestjs/common';
import { MaterialVersionStatus, OperationStatus } from '@prisma/client';
import { PrismaService } from './prisma.service.js';
import {
  SYNCNOTES_CLOCK,
  SYSTEM_SYNCNOTES_CLOCK,
  getCleanupBatchSize,
  getCleanupIntervalMs,
  getSyncnotesRuntimeConfig,
  type SyncnotesClock,
} from './syncnotes.config.js';
import { rethrowSyncnotesDependencyError } from '../presentation/syncnotes-problem-details.js';

export interface SyncnotesCleanupOptions {
  now?: Date;
  dryRun?: boolean;
  batchSize?: number;
}

export interface SyncnotesCleanupReport {
  executedAt: string;
  dryRun: boolean;
  batchSize: number;
  expiredOperationsDeleted: number;
  expiredFailedOperationsDeleted: number;
  expiredSucceededOperationsDeleted: number;
  expiredFailedVersionsDeleted: number;
  expiredIdempotencyKeysReleased: number;
  expiredInMemoryIdempotencyKeysPurged: number;
  activeMaterialsDeleted: 0;
  externalOriginalsDeleted: false;
  policy: {
    idempotencyWindowMs: number;
    operationRetentionMs: number;
    failedOperationRetentionMs: number;
  };
}

export type SyncnotesInMemoryPruner = (now: Date, dryRun: boolean) => number;

@Injectable()
export class SyncnotesRetentionCleanupService
  implements OnModuleInit, OnModuleDestroy
{
  private readonly logger = new Logger(SyncnotesRetentionCleanupService.name);
  private readonly clock: SyncnotesClock;
  private readonly inMemoryPruners = new Set<SyncnotesInMemoryPruner>();
  private cleanupTimer: NodeJS.Timeout | null = null;
  private runningScheduledCleanup = false;

  constructor(
    private readonly prisma: PrismaService,
    @Optional()
    @Inject(SYNCNOTES_CLOCK)
    clock?: SyncnotesClock,
  ) {
    this.clock = clock ?? SYSTEM_SYNCNOTES_CLOCK;
  }

  registerInMemoryPruner(pruner: SyncnotesInMemoryPruner): () => void {
    this.inMemoryPruners.add(pruner);
    return () => {
      this.inMemoryPruners.delete(pruner);
    };
  }

  onModuleInit(): void {
    const intervalMs = getCleanupIntervalMs();
    if (intervalMs <= 0) {
      return;
    }

    this.cleanupTimer = setInterval(() => {
      if (this.runningScheduledCleanup) {
        return;
      }
      this.runningScheduledCleanup = true;
      void this.runCleanup()
        .catch((error: unknown) => {
          this.logger.error(
            `Scheduled SyncNotes retention cleanup failed: ${
              error instanceof Error ? error.message : 'unknown error'
            }`,
          );
        })
        .finally(() => {
          this.runningScheduledCleanup = false;
        });
    }, intervalMs);
    this.cleanupTimer.unref?.();
  }

  onModuleDestroy(): void {
    if (this.cleanupTimer !== null) {
      clearInterval(this.cleanupTimer);
      this.cleanupTimer = null;
    }
  }

  /**
   * Safely cleans up expired temporary/failed operation artifacts and expired
   * idempotency keys using the injected clock and current environment retention
   * configuration.
   *
   * Safety invariants:
   * - Never deletes `StudyMaterial` records (active, archived, or revoked).
   * - Never deletes `Source` records or external original documents.
   * - Never deletes `READY` or `PROCESSING` `MaterialVersion` records.
   * - Never deletes `QUEUED` or `PROCESSING` `ProcessingOperation` records.
   */
  async runCleanup(
    options?: SyncnotesCleanupOptions,
  ): Promise<SyncnotesCleanupReport> {
    const now = options?.now ?? this.clock.now();
    const dryRun = Boolean(options?.dryRun);
    const config = getSyncnotesRuntimeConfig();
    const batchSize =
      typeof options?.batchSize === 'number' &&
      Number.isInteger(options.batchSize) &&
      options.batchSize > 0
        ? options.batchSize
        : getCleanupBatchSize();

    const idempotencyCutoff = new Date(
      now.getTime() - config.idempotencyWindowMs,
    );
    const failedCutoff = new Date(
      now.getTime() - config.failedOperationRetentionMs,
    );
    const operationCutoff = new Date(
      now.getTime() - config.operationRetentionMs,
    );

    let expiredFailedOperationsDeleted = 0;
    let expiredSucceededOperationsDeleted = 0;
    let expiredOperationsDeleted = 0;
    let expiredIdempotencyKeysReleased = 0;
    let expiredFailedVersionsDeleted = 0;
    let expiredInMemoryIdempotencyKeysPurged = 0;

    try {
      // 1. Delete expired terminal ProcessingOperation rows (never QUEUED/PROCESSING).
      if (typeof this.prisma.processingOperation?.findMany === 'function') {
        const expiredOperations =
          await this.prisma.processingOperation.findMany({
            where: {
              status: {
                in: [OperationStatus.FAILED, OperationStatus.SUCCEEDED],
              },
              OR: [
                { retentionUntil: { lte: now } },
                {
                  retentionUntil: null,
                  status: OperationStatus.FAILED,
                  completedAt: { lte: failedCutoff },
                },
                {
                  retentionUntil: null,
                  status: OperationStatus.FAILED,
                  completedAt: null,
                  createdAt: { lte: failedCutoff },
                },
                {
                  retentionUntil: null,
                  status: OperationStatus.SUCCEEDED,
                  completedAt: { lte: operationCutoff },
                },
                {
                  retentionUntil: null,
                  status: OperationStatus.SUCCEEDED,
                  completedAt: null,
                  createdAt: { lte: operationCutoff },
                },
              ],
            },
            orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
            take: batchSize,
            select: {
              id: true,
              status: true,
            },
          });

        if (expiredOperations.length > 0) {
          const failedIds = expiredOperations
            .filter((op) => op.status === OperationStatus.FAILED)
            .map((op) => op.id);
          const succeededIds = expiredOperations
            .filter((op) => op.status === OperationStatus.SUCCEEDED)
            .map((op) => op.id);

          if (dryRun) {
            expiredFailedOperationsDeleted = failedIds.length;
            expiredSucceededOperationsDeleted = succeededIds.length;
            expiredOperationsDeleted = expiredOperations.length;
          } else if (
            typeof this.prisma.processingOperation?.deleteMany === 'function'
          ) {
            if (failedIds.length > 0) {
              const deletedFailed =
                await this.prisma.processingOperation.deleteMany({
                  where: {
                    id: { in: failedIds },
                    status: OperationStatus.FAILED,
                  },
                });
              expiredFailedOperationsDeleted = deletedFailed.count;
            }
            if (succeededIds.length > 0) {
              const deletedSucceeded =
                await this.prisma.processingOperation.deleteMany({
                  where: {
                    id: { in: succeededIds },
                    status: OperationStatus.SUCCEEDED,
                  },
                });
              expiredSucceededOperationsDeleted = deletedSucceeded.count;
            }
            expiredOperationsDeleted =
              expiredFailedOperationsDeleted +
              expiredSucceededOperationsDeleted;
          }
        }

        // 2. Release expired Idempotency-Key values on retained terminal operations
        //    so the configurable 24h idempotency window expires without deleting
        //    7-day operation status history.
        const opsWithExpiredKeys =
          await this.prisma.processingOperation.findMany({
            where: {
              idempotencyKey: { not: null },
              status: {
                in: [OperationStatus.FAILED, OperationStatus.SUCCEEDED],
              },
              createdAt: { lte: idempotencyCutoff },
            },
            orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
            take: batchSize,
            select: { id: true },
          });

        if (opsWithExpiredKeys.length > 0) {
          if (dryRun) {
            expiredIdempotencyKeysReleased = opsWithExpiredKeys.length;
          } else if (
            typeof this.prisma.processingOperation?.updateMany === 'function'
          ) {
            const released = await this.prisma.processingOperation.updateMany({
              where: {
                id: { in: opsWithExpiredKeys.map((op) => op.id) },
                status: {
                  in: [OperationStatus.FAILED, OperationStatus.SUCCEEDED],
                },
                idempotencyKey: { not: null },
              },
              data: {
                idempotencyKey: null,
              },
            });
            expiredIdempotencyKeysReleased = released.count;
          }
        }
      }

      // 3. Delete expired temporary FAILED MaterialVersion artifacts only.
      //    Never touches READY/PROCESSING versions, StudyMaterial, or Source.
      if (typeof this.prisma.materialVersion?.findMany === 'function') {
        const expiredFailedVersions =
          await this.prisma.materialVersion.findMany({
            where: {
              status: MaterialVersionStatus.FAILED,
              createdAt: { lte: failedCutoff },
              operations: {
                none: {
                  OR: [
                    {
                      status: {
                        in: [
                          OperationStatus.QUEUED,
                          OperationStatus.PROCESSING,
                        ],
                      },
                    },
                    { retentionUntil: { gt: now } },
                  ],
                },
              },
            },
            orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
            take: batchSize,
            select: { id: true },
          });

        if (expiredFailedVersions.length > 0) {
          if (dryRun) {
            expiredFailedVersionsDeleted = expiredFailedVersions.length;
          } else if (
            typeof this.prisma.materialVersion?.deleteMany === 'function'
          ) {
            const deletedVersions =
              await this.prisma.materialVersion.deleteMany({
                where: {
                  id: { in: expiredFailedVersions.map((v) => v.id) },
                  status: MaterialVersionStatus.FAILED,
                },
              });
            expiredFailedVersionsDeleted = deletedVersions.count;
          }
        }
      }
    } catch (error) {
      rethrowSyncnotesDependencyError(
        error,
        'SyncNotes persistence dependency is temporarily unavailable during retention cleanup',
      );
    }

    // 4. Purge expired in-memory idempotency records (e.g., retirement keys).
    for (const pruner of this.inMemoryPruners) {
      expiredInMemoryIdempotencyKeysPurged += pruner(now, dryRun);
    }

    return {
      executedAt: now.toISOString(),
      dryRun,
      batchSize,
      expiredOperationsDeleted,
      expiredFailedOperationsDeleted,
      expiredSucceededOperationsDeleted,
      expiredFailedVersionsDeleted,
      expiredIdempotencyKeysReleased,
      expiredInMemoryIdempotencyKeysPurged,
      activeMaterialsDeleted: 0,
      externalOriginalsDeleted: false,
      policy: {
        idempotencyWindowMs: config.idempotencyWindowMs,
        operationRetentionMs: config.operationRetentionMs,
        failedOperationRetentionMs: config.failedOperationRetentionMs,
      },
    };
  }
}
