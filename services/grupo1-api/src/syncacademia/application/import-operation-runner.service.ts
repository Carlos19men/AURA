import {
  Inject,
  Injectable,
  Logger,
  type OnApplicationBootstrap,
  type OnModuleDestroy,
} from '@nestjs/common';
import {
  AcademicImportOperationStatus,
  AcademicImportOperationType,
} from '@prisma/client';
import {
  canTransitionOperationStatus,
  mapOutcomeToPrismaStatus,
} from '../domain/import-operation-state.js';
import {
  ImportExecutionOutcome,
  ImportJobChannel,
} from '../domain/syncacademia.enums.js';
import {
  IMPORT_EXECUTION_ERROR_CODE,
  IMPORT_EXECUTION_ERROR_DETAIL,
  INITIAL_SOURCE_VERSION,
  ImportJobLogEvent,
  ImportProgress,
} from '../syncacademia.constants.js';
import type { ScheduleAsyncImportParams } from './import-operation.types.js';
import { mergeWarnings } from './operation-status.mapper.js';
import {
  IMPORT_JOB_EXECUTOR_PORT,
  type ImportJobExecutorPort,
} from './ports/import-job-executor.port.js';
import {
  SCHEDULE_IMPORT_REPOSITORY_PORT,
  type ImportOperationDetailRecord,
  type ScheduleImportRepositoryPort,
} from './ports/schedule-import-repository.port.js';

/**
 * Coordinates deferred execution of queued SyncAcademia import operations
 * (PDF schedules and Canvas sync jobs) using Prisma persistence without
 * requiring an external message broker.
 */
@Injectable()
export class ImportOperationRunnerService
  implements OnApplicationBootstrap, OnModuleDestroy
{
  private readonly logger = new Logger(ImportOperationRunnerService.name);
  private readonly scheduledTimers = new Set<NodeJS.Immediate>();
  private readonly pendingJobs = new Set<Promise<void>>();
  private readonly activeOperationIds = new Set<string>();
  private destroyed = false;

  constructor(
    @Inject(SCHEDULE_IMPORT_REPOSITORY_PORT)
    private readonly repository: ScheduleImportRepositoryPort,
    @Inject(IMPORT_JOB_EXECUTOR_PORT)
    private readonly executor: ImportJobExecutorPort,
  ) {}

  async onApplicationBootstrap(): Promise<void> {
    await this.recoverInterruptedOperations();
  }

  onModuleDestroy(): void {
    this.destroyed = true;
    for (const timer of this.scheduledTimers) {
      clearImmediate(timer);
    }
    this.scheduledTimers.clear();
    this.activeOperationIds.clear();
  }

  /**
   * Recovers operations left in `QUEUED` or `PROCESSING` in PostgreSQL after
   * a service restart and re-schedules them without duplicating active work.
   */
  async recoverInterruptedOperations(): Promise<number> {
    if (
      this.destroyed ||
      typeof this.repository.findInterruptedImportOperations !== 'function'
    ) {
      return 0;
    }

    try {
      const pending = await this.repository.findInterruptedImportOperations();

      for (const operation of pending) {
        const params = this.buildRecoveryParams(operation);
        this.scheduleJob(params, {
          allowResumeProcessing:
            operation.status === AcademicImportOperationStatus.PROCESSING,
        });
      }

      if (pending.length > 0) {
        this.logger.log(
          JSON.stringify({
            event: ImportJobLogEvent.RECOVERED,
            count: pending.length,
          }),
        );
      }

      return pending.length;
    } catch (error) {
      this.logger.warn(
        `Failed to recover interrupted SyncAcademia operations on startup: ${
          error instanceof Error ? error.message : 'unknown error'
        }`,
      );
      return 0;
    }
  }

  /**
   * Schedules deferred execution after a 202 response so acceptance never
   * blocks on or asserts completion of the underlying import job.
   */
  scheduleJob(
    params: ScheduleAsyncImportParams,
    options?: { allowResumeProcessing?: boolean },
  ): void {
    if (this.destroyed || this.activeOperationIds.has(params.operationId)) {
      return;
    }

    this.activeOperationIds.add(params.operationId);
    this.logger.log(
      JSON.stringify({
        event: ImportJobLogEvent.SCHEDULED,
        operationId: params.operationId,
        channel: params.channel,
        correlationId: params.correlationId,
        requestId: params.requestId,
      }),
    );

    const timer = setImmediate(() => {
      this.scheduledTimers.delete(timer);
      if (this.destroyed) {
        this.activeOperationIds.delete(params.operationId);
        return;
      }

      const job = this.runSafely(params, options);
      this.pendingJobs.add(job);
      void job.finally(() => {
        this.pendingJobs.delete(job);
        this.activeOperationIds.delete(params.operationId);
      });
    });

    this.scheduledTimers.add(timer);
  }

  /**
   * Executes a single persisted operation through `processing` to a terminal
   * state (`succeeded`, `needs_input`, or `failed`), confirming data strictly
   * on `succeeded`.
   */
  async processOperation(
    params: ScheduleAsyncImportParams,
    options?: { allowResumeProcessing?: boolean },
  ): Promise<void> {
    const existing = await this.repository.findImportOperationById(
      params.operationId,
    );
    const isResumableProcessing =
      Boolean(options?.allowResumeProcessing) &&
      existing?.status === AcademicImportOperationStatus.PROCESSING;
    const canStart =
      Boolean(existing) &&
      (canTransitionOperationStatus(
        existing!.status,
        AcademicImportOperationStatus.PROCESSING,
      ) ||
        isResumableProcessing);
    if (!canStart) {
      return;
    }

    const existingWarnings = Array.isArray(existing?.metadata?.warnings)
      ? existing.metadata.warnings.filter(
          (item): item is string => typeof item === 'string',
        )
      : [];

    await this.repository.markOperationProcessing({
      operationId: params.operationId,
      startedAt: existing?.startedAt ?? new Date(),
      progress: ImportProgress.PROCESSING,
      metadataPatch: {
        channel: params.channel,
        correlationId: params.correlationId,
        sourceVersion: params.sourceVersion,
        confirmed: false,
        resultRefs: [],
        warnings: existingWarnings,
      },
    });

    this.logger.log(
      JSON.stringify({
        event: ImportJobLogEvent.STARTED,
        operationId: params.operationId,
        channel: params.channel,
        correlationId: params.correlationId,
      }),
    );

    try {
      await this.executeAndComplete(
        params,
        existingWarnings,
        existing?.ownerExternalId ?? null,
      );
    } catch {
      await this.markFailedSafely(params, existingWarnings);
    }
  }

  /** Awaits all queued timers and running jobs (used in deterministic tests). */
  async flushPendingJobs(): Promise<void> {
    if (this.scheduledTimers.size > 0) {
      await new Promise<void>((resolve) => {
        setImmediate(() => resolve());
      });
    }
    while (this.pendingJobs.size > 0) {
      await Promise.all(this.pendingJobs);
    }
  }

  private async executeAndComplete(
    params: ScheduleAsyncImportParams,
    existingWarnings: string[],
    persistedOwnerExternalId: string | null,
  ): Promise<void> {
    const result = await this.executor.execute({
      operationId: params.operationId,
      channel: params.channel,
      correlationId: params.correlationId,
      requestId: params.requestId,
      documentId: params.documentId,
      ownerExternalId: params.ownerExternalId ?? persistedOwnerExternalId,
      periodId: params.periodId,
      sourceVersion: params.sourceVersion,
      metadata: params.metadata ?? null,
    });

    const isSucceeded = result.outcome === ImportExecutionOutcome.SUCCEEDED;
    const isFailed = result.outcome === ImportExecutionOutcome.FAILED;
    const finalStatus = mapOutcomeToPrismaStatus(result.outcome);
    const errorCode = isFailed
      ? (result.errorCode ?? IMPORT_EXECUTION_ERROR_CODE)
      : (result.errorCode ?? null);

    await this.repository.completeOperation({
      operationId: params.operationId,
      status: finalStatus,
      completedAt: new Date(),
      errorCode: isSucceeded ? null : errorCode,
      errorMessage: isSucceeded ? null : (result.errorMessage ?? null),
      metadataPatch: {
        progress: ImportProgress.COMPLETED,
        channel: params.channel,
        correlationId: params.correlationId,
        sourceVersion: params.sourceVersion,
        confirmed: isSucceeded,
        resultRefs: isSucceeded ? result.resultRefs : [],
        warnings: mergeWarnings(existingWarnings, result.warnings),
        missingFields: result.missingFields,
        ...(result.draft ? { draft: result.draft } : {}),
        ...(result.draftSummary ? { draftSummary: result.draftSummary } : {}),
        extractionStarted: true,
      },
    });

    this.logger.log(
      JSON.stringify({
        event: ImportJobLogEvent.COMPLETED,
        operationId: params.operationId,
        channel: params.channel,
        correlationId: params.correlationId,
        status: result.outcome,
        confirmed: isSucceeded,
      }),
    );
  }

  private buildRecoveryParams(
    operation: ImportOperationDetailRecord,
  ): ScheduleAsyncImportParams {
    const metadataChannel = operation.metadata?.channel;
    const channel =
      metadataChannel === ImportJobChannel.PDF_SCHEDULE ||
      metadataChannel === ImportJobChannel.CANVAS_SYNC
        ? metadataChannel
        : operation.operationType ===
            AcademicImportOperationType.SCHEDULE_IMPORT
          ? ImportJobChannel.PDF_SCHEDULE
          : ImportJobChannel.CANVAS_SYNC;

    const metadataCorrelationId =
      typeof operation.metadata?.correlationId === 'string' &&
      operation.metadata.correlationId.trim().length > 0
        ? operation.metadata.correlationId
        : null;
    const sourceCorrelationId =
      typeof operation.sourceMetadata?.correlationId === 'string' &&
      operation.sourceMetadata.correlationId.trim().length > 0
        ? operation.sourceMetadata.correlationId
        : null;

    const rawSourceVersion = operation.metadata?.sourceVersion;
    const sourceVersion =
      typeof rawSourceVersion === 'number' &&
      Number.isInteger(rawSourceVersion) &&
      rawSourceVersion > 0
        ? rawSourceVersion
        : INITIAL_SOURCE_VERSION;

    return {
      operationId: operation.id,
      channel,
      correlationId:
        metadataCorrelationId ?? sourceCorrelationId ?? `corr-${operation.id}`,
      requestId: operation.requestId ?? `recovery-${operation.id}`,
      documentId: operation.sourceDocumentId,
      ownerExternalId: operation.ownerExternalId,
      periodId: operation.periodExternalId,
      sourceVersion,
      metadata: operation.metadata,
    };
  }

  private async runSafely(
    params: ScheduleAsyncImportParams,
    options?: { allowResumeProcessing?: boolean },
  ): Promise<void> {
    try {
      await this.processOperation(params, options);
    } catch {
      this.logger.warn(
        JSON.stringify({
          event: ImportJobLogEvent.FAILED,
          operationId: params.operationId,
          correlationId: params.correlationId,
          errorCode: IMPORT_EXECUTION_ERROR_CODE,
        }),
      );
    }
  }

  private async markFailedSafely(
    params: ScheduleAsyncImportParams,
    existingWarnings: string[],
  ): Promise<void> {
    await this.repository.completeOperation({
      operationId: params.operationId,
      status: AcademicImportOperationStatus.FAILED,
      completedAt: new Date(),
      errorCode: IMPORT_EXECUTION_ERROR_CODE,
      errorMessage: IMPORT_EXECUTION_ERROR_DETAIL,
      metadataPatch: {
        progress: ImportProgress.COMPLETED,
        channel: params.channel,
        correlationId: params.correlationId,
        sourceVersion: params.sourceVersion,
        confirmed: false,
        resultRefs: [],
        warnings: existingWarnings,
        extractionStarted: true,
      },
    });

    this.logger.warn(
      JSON.stringify({
        event: ImportJobLogEvent.FAILED,
        operationId: params.operationId,
        channel: params.channel,
        correlationId: params.correlationId,
        errorCode: IMPORT_EXECUTION_ERROR_CODE,
        confirmed: false,
      }),
    );
  }
}
