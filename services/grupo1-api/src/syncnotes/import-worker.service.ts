import {
  Inject,
  Injectable,
  Logger,
  OnModuleDestroy,
  Optional,
} from '@nestjs/common';
import { MaterialStatus, Prisma } from '@prisma/client';
import { PrismaService } from './prisma.service.js';
import { SYNCNOTES_IMPORT_PURPOSES } from './dto/import-material.dto.js';

export const SYNCNOTES_IMPORT_JOB_EXECUTOR = Symbol(
  'SYNCNOTES_IMPORT_JOB_EXECUTOR',
);

export const DEFAULT_OPERATION_RETENTION_DAYS = 7;
const MILLISECONDS_PER_DAY = 24 * 60 * 60 * 1000;
const MAX_ERROR_MESSAGE_LENGTH = 500;

export function buildOperationStatusUrl(operationId: string): string {
  return `/api/v1/syncnotes/operations/${operationId}`;
}

export function buildMaterialUrl(materialId: string): string {
  return `/api/v1/syncnotes/materials/${materialId}`;
}

export function calculateOperationRetentionUntil(now = new Date()): Date {
  const days = parsePositiveIntEnv(
    'SYNCNOTES_OPERATION_RETENTION_DAYS',
    DEFAULT_OPERATION_RETENTION_DAYS,
  );
  return new Date(now.getTime() + days * MILLISECONDS_PER_DAY);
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
  if (format !== 'pdf' && format !== 'xlsx') {
    throw new SyncnotesProcessingError(
      'INVALID_IMPORT_METADATA',
      'Persisted import format must be pdf or xlsx',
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
export class SyncnotesImportWorker implements OnModuleDestroy {
  private readonly logger = new Logger(SyncnotesImportWorker.name);
  private readonly executor: SyncnotesImportJobExecutor;
  private readonly pendingTimers = new Map<string, NodeJS.Timeout>();
  private readonly pendingResolvers = new Map<string, () => void>();
  private readonly scheduledPromises = new Map<string, Promise<void>>();
  private readonly inFlight = new Map<string, Promise<void>>();
  private destroyed = false;

  constructor(
    private readonly prisma: PrismaService,
    @Optional()
    @Inject(SYNCNOTES_IMPORT_JOB_EXECUTOR)
    executor?: SyncnotesImportJobExecutor,
  ) {
    this.executor = executor ?? { execute: defaultExecuteImportJob };
  }

  enqueue(operationId: string): void {
    if (this.destroyed || this.scheduledPromises.has(operationId)) {
      return;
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

      const execution = this.processOperation(operationId).finally(() => {
        this.inFlight.delete(operationId);
        this.finishScheduled(operationId);
      });
      this.inFlight.set(operationId, execution);
    }, 0);

    timer.unref?.();
    this.pendingTimers.set(operationId, timer);
  }

  async processOperation(operationId: string): Promise<void> {
    let claimedCount = 0;
    try {
      const claimed = await this.prisma.processingOperation.updateMany({
        where: {
          id: operationId,
          status: 'QUEUED',
        },
        data: {
          status: 'PROCESSING',
          startedAt: new Date(),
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

      await this.executor.execute({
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
      });

      await this.prisma.processingOperation.updateMany({
        where: {
          id: operationId,
          status: 'PROCESSING',
        },
        data: {
          status: 'SUCCEEDED',
          completedAt: new Date(),
          errorCode: null,
          errorMessage: null,
        },
      });
    } catch (error) {
      const { code, message } = extractProcessingError(error);
      await this.markFailed(operationId, code, message);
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
    while (this.scheduledPromises.size > 0 || this.inFlight.size > 0) {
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

    if (this.inFlight.size > 0) {
      await Promise.allSettled(this.inFlight.values());
    }
  }

  private finishScheduled(operationId: string): void {
    const resolve = this.pendingResolvers.get(operationId);
    this.pendingResolvers.delete(operationId);
    this.scheduledPromises.delete(operationId);
    resolve?.();
  }

  private async markFailed(
    operationId: string,
    errorCode: string,
    errorMessage: string,
  ): Promise<void> {
    try {
      await this.prisma.processingOperation.updateMany({
        where: {
          id: operationId,
          status: { in: ['QUEUED', 'PROCESSING'] },
        },
        data: {
          status: 'FAILED',
          completedAt: new Date(),
          errorCode,
          errorMessage,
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

function parsePositiveIntEnv(name: string, fallback: number): number {
  const raw = process.env[name];
  if (raw === undefined || raw.trim() === '') {
    return fallback;
  }
  const trimmed = raw.trim();
  if (!/^\d+$/.test(trimmed)) {
    return fallback;
  }
  const parsed = Number(trimmed);
  if (!Number.isSafeInteger(parsed) || parsed <= 0) {
    return fallback;
  }
  return parsed;
}
