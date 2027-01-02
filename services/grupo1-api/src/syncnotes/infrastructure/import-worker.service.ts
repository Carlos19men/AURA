import {
  Inject,
  Injectable,
  Logger,
  OnApplicationBootstrap,
  OnModuleDestroy,
  Optional,
} from '@nestjs/common';
import {
  MaterialStatus,
  MaterialVersionStatus,
  OperationStatus,
  OperationType,
  Prisma,
} from '@prisma/client';
import { PrismaService } from './prisma.service.js';
import {
  SyncnotesErrorCode,
  SyncnotesErrorMessage,
} from '../syncnotes.constants.js';
import { SYNCNOTES_IMPORT_PURPOSES } from '../presentation/dto/import-material.dto.js';
import {
  DEFAULT_OPERATION_RETENTION_DAYS,
  SYNCNOTES_CLOCK,
  SYSTEM_SYNCNOTES_CLOCK,
  calculateFailedOperationRetentionUntil,
  calculateOperationRetentionUntilFromConfig,
  getMaxConcurrentOperations,
  getProcessingTimeoutMs,
  type SyncnotesClock,
} from './syncnotes.config.js';
import { resolveMaterialConcurrencyVersion } from '../domain/material-retirement.utils.js';
import {
  SyncnotesDomainEventPublisherService,
  safePublishSyncnotesEvent,
} from './domain-event-publisher.service.js';
import {
  SYNCNOTES_DOMAIN_EVENT_PUBLISHER,
  type SyncnotesDomainEventPublisher,
} from '../domain/domain-events.types.js';
import { resolveSyncnotesCorrelationId } from '../domain/domain-events.utils.js';

export const SYNCNOTES_IMPORT_JOB_EXECUTOR = Symbol(
  'SYNCNOTES_IMPORT_JOB_EXECUTOR',
);

export { DEFAULT_OPERATION_RETENTION_DAYS };
const MAX_ERROR_MESSAGE_LENGTH = 500;

export function buildOperationStatusUrl(operationId: string): string {
  return `/api/v1/syncnotes/operations/${operationId}`;
}

export function buildMaterialUrl(materialId: string): string {
  return `/api/v1/syncnotes/materials/${materialId}`;
}

export function calculateOperationRetentionUntil(now = new Date()): Date {
  return calculateOperationRetentionUntilFromConfig(now);
}

export class SyncnotesProcessingError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = 'SyncnotesProcessingError';
    this.code = code;
  }
}

export interface SyncnotesImportJobContext {
  operationId: string;
  materialId: string;
  ownerId: string;
  subjectId: string;
  periodId: string;
  materialStatus: MaterialStatus;
  source: {
    id: string;
    reference: string | null;
    label: string | null;
    metadata: Prisma.JsonValue | null;
  };
}

export interface SyncnotesImportJobExecutor {
  execute(context: SyncnotesImportJobContext): Promise<void>;
}

export async function defaultExecuteImportJob(
  context: SyncnotesImportJobContext,
): Promise<void> {
  if (context.materialStatus !== 'ACTIVE') {
    throw new SyncnotesProcessingError(
      'MATERIAL_NOT_ACTIVE',
      'Material is not active for import processing',
    );
  }

  const reference = context.source.reference?.trim();
  if (!reference) {
    throw new SyncnotesProcessingError(
      'INVALID_IMPORT_SOURCE',
      'Persisted material source reference is missing',
    );
  }

  if (!isPlainObject(context.source.metadata)) {
    throw new SyncnotesProcessingError(
      'INVALID_IMPORT_METADATA',
      'Persisted import metadata is missing or invalid',
    );
  }

  const { format, fileName, fileSize, purpose } = context.source.metadata;
  if (format !== 'pdf' && format !== 'xlsx' && format !== 'md') {
    throw new SyncnotesProcessingError(
      'INVALID_IMPORT_METADATA',
      'Persisted import format must be pdf, xlsx, or md',
    );
  }

  if (typeof fileName !== 'string' || fileName.trim().length === 0) {
    throw new SyncnotesProcessingError(
      'INVALID_IMPORT_METADATA',
      'Persisted import fileName is missing',
    );
  }

  if (
    typeof fileSize !== 'number' ||
    !Number.isInteger(fileSize) ||
    fileSize <= 0
  ) {
    throw new SyncnotesProcessingError(
      'INVALID_IMPORT_METADATA',
      'Persisted import fileSize is invalid',
    );
  }

  if (
    typeof purpose !== 'string' ||
    !SYNCNOTES_IMPORT_PURPOSES.includes(purpose as never)
  ) {
    throw new SyncnotesProcessingError(
      'INVALID_IMPORT_METADATA',
      'Persisted import purpose is invalid',
    );
  }
}

@Injectable()
export class SyncnotesImportWorker
  implements OnApplicationBootstrap, OnModuleDestroy
{
  private readonly logger = new Logger(SyncnotesImportWorker.name);
  private readonly executor: SyncnotesImportJobExecutor;
  private readonly clock: SyncnotesClock;
  private readonly eventPublisher: SyncnotesDomainEventPublisher;
  private readonly pendingTimers = new Map<string, NodeJS.Timeout>();
  private readonly pendingQueue: string[] = [];
  private readonly pendingResolvers = new Map<string, () => void>();
  private readonly scheduledPromises = new Map<string, Promise<void>>();
  private readonly inFlight = new Map<string, Promise<void>>();
  private readonly operationCorrelationIds = new Map<string, string>();
  private destroyed = false;

  constructor(
    private readonly prisma: PrismaService,
    @Optional()
    @Inject(SYNCNOTES_IMPORT_JOB_EXECUTOR)
    executor?: SyncnotesImportJobExecutor,
    @Optional()
    @Inject(SYNCNOTES_CLOCK)
    clock?: SyncnotesClock,
    @Optional()
    @Inject(SYNCNOTES_DOMAIN_EVENT_PUBLISHER)
    eventPublisher?: SyncnotesDomainEventPublisher,
  ) {
    this.executor = executor ?? { execute: defaultExecuteImportJob };
    this.clock = clock ?? SYSTEM_SYNCNOTES_CLOCK;
    this.eventPublisher =
      eventPublisher ??
      new SyncnotesDomainEventPublisherService(undefined, this.clock);
  }

  async onApplicationBootstrap(): Promise<void> {
    await this.recoverInterruptedOperations();
  }

  /**
   * Recovers operations left in QUEUED or PROCESSING across a restart.
   * Orphan EXTRACT/NORMALIZE operations are settled first, so a resumed INGEST
   * never deduplicates against an interrupted attempt. INGEST operations are then
   * reset (if needed) and re-enqueued.
   */
  async recoverInterruptedOperations(): Promise<number> {
    if (
      this.destroyed ||
      typeof this.prisma.processingOperation?.findMany !== 'function'
    ) {
      return 0;
    }

    try {
      const pending = await this.prisma.processingOperation.findMany({
        where: {
          status: { in: ['QUEUED', 'PROCESSING'] },
        },
        orderBy: { createdAt: 'asc' },
        select: {
          id: true,
          materialId: true,
          versionId: true,
          operationType: true,
          status: true,
          version: { select: { status: true } },
        },
      });

      const ingestOperations = pending.filter(
        (op) => op.operationType === OperationType.INGEST,
      );
      const orphanOperations = pending.filter(
        (op) => op.operationType !== OperationType.INGEST,
      );

      for (const op of orphanOperations) {
        await this.settleOrphanOperation({
          operationId: op.id,
          versionId: op.versionId,
          versionStatus: op.version?.status ?? null,
        });
      }

      for (const op of ingestOperations) {
        if (op.status === 'PROCESSING') {
          if (typeof this.prisma.materialVersion?.updateMany === 'function') {
            await this.prisma.materialVersion.updateMany({
              where: { materialId: op.materialId, status: 'PROCESSING' },
              data: { status: 'FAILED' },
            });
          }

          const reset = await this.prisma.processingOperation.updateMany({
            where: { id: op.id, status: 'PROCESSING' },
            data: { status: 'QUEUED' },
          });
          if (reset.count > 0) {
            this.enqueue(op.id);
          }
          continue;
        }

        this.enqueue(op.id);
      }

      if (pending.length > 0) {
        this.logger.log(
          `Recovered ${pending.length} interrupted SyncNotes processing operation(s) on startup`,
        );
      }

      return pending.length;
    } catch (error) {
      this.logger.warn(
        `Failed to recover interrupted SyncNotes operations on startup: ${
          error instanceof Error ? error.message : 'unknown error'
        }`,
      );
      return 0;
    }
  }

  /**
   * Settles an EXTRACT/NORMALIZE operation whose process died. Blocks and the READY
   * status are written atomically, so a READY version means the work was completed.
   */
  private async settleOrphanOperation(params: {
    operationId: string;
    versionId: string | null;
    versionStatus: MaterialVersionStatus | null;
  }): Promise<void> {
    const { operationId, versionId, versionStatus } = params;

    if (versionStatus === MaterialVersionStatus.READY) {
      await this.prisma.processingOperation.updateMany({
        where: {
          id: operationId,
          status: { in: [OperationStatus.QUEUED, OperationStatus.PROCESSING] },
        },
        data: {
          status: OperationStatus.SUCCEEDED,
          completedAt: this.clock.now(),
          errorCode: null,
          errorMessage: null,
        },
      });
      return;
    }

    await this.markFailed(
      operationId,
      SyncnotesErrorCode.IMPORT_INTERRUPTED_BY_RESTART,
      SyncnotesErrorMessage.IMPORT_INTERRUPTED_BY_RESTART,
      { clearIdempotencyKey: true },
    );
    if (
      versionId !== null &&
      typeof this.prisma.materialVersion?.updateMany === 'function'
    ) {
      await this.prisma.materialVersion.updateMany({
        where: { id: versionId, status: MaterialVersionStatus.PROCESSING },
        data: { status: MaterialVersionStatus.FAILED },
      });
    }
  }

  enqueue(
    operationId: string,
    options?: {
      correlationId?: string;
    },
  ): void {
    if (this.destroyed || this.scheduledPromises.has(operationId)) {
      return;
    }

    if (options?.correlationId !== undefined) {
      this.operationCorrelationIds.set(
        operationId,
        resolveSyncnotesCorrelationId(
          options.correlationId,
          `corr-${operationId}`,
        ),
      );
    }

    let resolveScheduled: (() => void) | undefined;
    const trackedPromise = new Promise<void>((resolve) => {
      resolveScheduled = resolve;
    });

    this.scheduledPromises.set(operationId, trackedPromise);
    if (resolveScheduled) {
      this.pendingResolvers.set(operationId, resolveScheduled);
    }

    const timer = setTimeout(() => {
      this.pendingTimers.delete(operationId);
      if (this.destroyed) {
        this.finishScheduled(operationId);
        return;
      }

      this.pendingQueue.push(operationId);
      this.drainQueue();
    }, 0);

    timer.unref?.();
    this.pendingTimers.set(operationId, timer);
  }

  private drainQueue(): void {
    if (this.destroyed) {
      while (this.pendingQueue.length > 0) {
        const droppedId = this.pendingQueue.shift();
        if (droppedId) {
          this.finishScheduled(droppedId);
        }
      }
      return;
    }

    const maxConcurrent = getMaxConcurrentOperations();
    while (
      this.inFlight.size < maxConcurrent &&
      this.pendingQueue.length > 0
    ) {
      const nextOperationId = this.pendingQueue.shift();
      if (!nextOperationId) {
        continue;
      }

      const execution = this.processOperation(nextOperationId).finally(() => {
        this.inFlight.delete(nextOperationId);
        this.finishScheduled(nextOperationId);
        this.drainQueue();
      });
      this.inFlight.set(nextOperationId, execution);
    }
  }

  async processOperation(
    operationId: string,
    options?: {
      correlationId?: string;
    },
  ): Promise<void> {
    const correlationId = resolveSyncnotesCorrelationId(
      options?.correlationId ?? this.operationCorrelationIds.get(operationId),
      `corr-${operationId}`,
    );
    this.operationCorrelationIds.delete(operationId);

    let claimedCount = 0;
    try {
      const claimed = await this.prisma.processingOperation.updateMany({
        where: {
          id: operationId,
          status: 'QUEUED',
        },
        data: {
          status: 'PROCESSING',
          startedAt: this.clock.now(),
        },
      });
      claimedCount = claimed.count;
    } catch (claimError) {
      const { code, message } = extractProcessingError(claimError);
      this.logger.error(
        `Failed to claim operation ${operationId}: ${message}`,
      );
      await this.markFailed(operationId, code, message);
      return;
    }

    if (claimedCount === 0) {
      return;
    }

    let indexedEventInput: {
      materialId: string;
      ownerId: string;
      operationId: string;
      resourceVersion: number;
      occurredAt: Date;
    } | null = null;

    try {
      const operation = await this.prisma.processingOperation.findUnique({
        where: { id: operationId },
        include: {
          material: {
            include: {
              sources: {
                orderBy: { createdAt: 'asc' },
                take: 1,
              },
              versions: {
                orderBy: { versionNumber: 'desc' },
                take: 1,
                select: { versionNumber: true },
              },
            },
          },
        },
      });

      if (!operation || !operation.material) {
        throw new SyncnotesProcessingError(
          'MATERIAL_NOT_FOUND',
          'Associated study material was not found',
        );
      }

      const source = operation.material.sources[0];
      if (!source) {
        throw new SyncnotesProcessingError(
          'INVALID_IMPORT_SOURCE',
          'Persisted material source is missing',
        );
      }

      const timeoutMs = getProcessingTimeoutMs();
      await runWithProcessingDeadline(
        () =>
          this.executor.execute({
            operationId: operation.id,
            materialId: operation.material.id,
            ownerId: operation.material.ownerId,
            subjectId: operation.material.subjectId,
            periodId: operation.material.periodId,
            materialStatus: operation.material.status,
            source: {
              id: source.id,
              reference: source.reference,
              label: source.label,
              metadata: source.metadata,
            },
          }),
        timeoutMs,
      );

      const completedAt = this.clock.now();
      const succeeded = await this.prisma.processingOperation.updateMany({
        where: {
          id: operationId,
          status: 'PROCESSING',
        },
        data: {
          status: 'SUCCEEDED',
          completedAt,
          errorCode: null,
          errorMessage: null,
        },
      });

      if (succeeded.count > 0) {
        const materialWithOptionalVersions = operation.material as typeof operation.material & {
          versions?: Array<{ versionNumber: number }>;
        };
        const resourceVersion = resolveMaterialConcurrencyVersion(
          materialWithOptionalVersions.versions ?? [],
        );
        indexedEventInput = {
          materialId: operation.material.id,
          ownerId: operation.material.ownerId,
          operationId: operation.id,
          resourceVersion,
          occurredAt: completedAt,
        };
      }
    } catch (error) {
      const { code, message } = extractProcessingError(error);
      await this.markFailed(operationId, code, message);
      return;
    }

    if (indexedEventInput !== null) {
      await safePublishSyncnotesEvent(
        () =>
          this.eventPublisher.publishMaterialIndexed({
            materialId: indexedEventInput.materialId,
            resourceVersion: indexedEventInput.resourceVersion,
            ownerId: indexedEventInput.ownerId,
            operationId: indexedEventInput.operationId,
            correlationId,
            occurredAt: indexedEventInput.occurredAt,
          }),
        this.logger,
        `import completion for operation ${operationId}`,
      );
    }
  }

  async waitForOperation(operationId: string): Promise<void> {
    const pending =
      this.scheduledPromises.get(operationId) ?? this.inFlight.get(operationId);
    if (pending) {
      await pending;
    }
  }

  async waitForIdle(): Promise<void> {
    while (
      this.scheduledPromises.size > 0 ||
      this.inFlight.size > 0 ||
      this.pendingQueue.length > 0
    ) {
      await Promise.allSettled([
        ...this.scheduledPromises.values(),
        ...this.inFlight.values(),
      ]);
    }
  }

  async onModuleDestroy(): Promise<void> {
    this.destroyed = true;

    for (const [operationId, timer] of this.pendingTimers.entries()) {
      clearTimeout(timer);
      this.pendingTimers.delete(operationId);
      this.finishScheduled(operationId);
    }

    while (this.pendingQueue.length > 0) {
      const queuedId = this.pendingQueue.shift();
      if (queuedId) {
        this.finishScheduled(queuedId);
      }
    }

    if (this.inFlight.size > 0) {
      await Promise.allSettled(this.inFlight.values());
    }
  }

  private finishScheduled(operationId: string): void {
    const resolve = this.pendingResolvers.get(operationId);
    this.pendingResolvers.delete(operationId);
    this.scheduledPromises.delete(operationId);
    this.operationCorrelationIds.delete(operationId);
    resolve?.();
  }

  private async markFailed(
    operationId: string,
    errorCode: string,
    errorMessage: string,
    options?: { clearIdempotencyKey?: boolean },
  ): Promise<void> {
    try {
      const now = this.clock.now();
      await this.prisma.processingOperation.updateMany({
        where: {
          id: operationId,
          status: { in: ['QUEUED', 'PROCESSING'] },
        },
        data: {
          status: 'FAILED',
          completedAt: now,
          retentionUntil: calculateFailedOperationRetentionUntil(now),
          errorCode,
          errorMessage,
          ...(options?.clearIdempotencyKey ? { idempotencyKey: null } : {}),
        },
      });
    } catch (persistError) {
      this.logger.error(
        `Failed to persist FAILED status for operation ${operationId}: ${
          persistError instanceof Error ? persistError.message : 'unknown error'
        }`,
      );
    }
  }
}

async function runWithProcessingDeadline(
  task: () => Promise<void>,
  timeoutMs: number,
): Promise<void> {
  let timeoutHandle: NodeJS.Timeout | undefined;
  const timeoutPromise = new Promise<never>((_resolve, reject) => {
    timeoutHandle = setTimeout(() => {
      reject(
        new SyncnotesProcessingError(
          'PROCESSING_DEADLINE_EXCEEDED',
          `Import processing exceeded the configured timeout of ${timeoutMs} ms`,
        ),
      );
    }, timeoutMs);
    timeoutHandle.unref?.();
  });

  try {
    await Promise.race([task(), timeoutPromise]);
  } finally {
    if (timeoutHandle !== undefined) {
      clearTimeout(timeoutHandle);
    }
  }
}

function extractProcessingError(error: unknown): {
  code: string;
  message: string;
} {
  if (error instanceof SyncnotesProcessingError) {
    return {
      code: error.code,
      message: sanitizeErrorMessage(error.message),
    };
  }

  if (error instanceof Error && error.message.trim().length > 0) {
    return {
      code: 'IMPORT_PROCESSING_FAILED',
      message: sanitizeErrorMessage(error.message),
    };
  }

  return {
    code: 'IMPORT_PROCESSING_FAILED',
    message: 'Asynchronous import processing failed',
  };
}

function sanitizeErrorMessage(message: string): string {
  const normalized = message.trim();
  if (normalized.length === 0) {
    return 'Asynchronous import processing failed';
  }
  return normalized.slice(0, MAX_ERROR_MESSAGE_LENGTH);
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
