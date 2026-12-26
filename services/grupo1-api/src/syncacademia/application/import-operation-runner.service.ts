import {
  Inject,
  Injectable,
  Logger,
  type OnModuleDestroy,
} from '@nestjs/common';
import { AcademicImportOperationStatus } from '@prisma/client';
import {
  isTerminalOperationStatus,
  mapOutcomeToPrismaStatus,
} from '../domain/import-operation-state.js';
import { ImportExecutionOutcome } from '../domain/syncacademia.enums.js';
import {
  IMPORT_EXECUTION_ERROR_CODE,
  IMPORT_EXECUTION_ERROR_DETAIL,
  ImportJobLogEvent,
  ImportProgress,
} from '../syncacademia.constants.js';
import type { ScheduleAsyncImportParams } from './import-operation.types.js';
import {
  IMPORT_JOB_EXECUTOR_PORT,
  type ImportJobExecutorPort,
} from './ports/import-job-executor.port.js';
import {
  SCHEDULE_IMPORT_REPOSITORY_PORT,
  type ScheduleImportRepositoryPort,
} from './ports/schedule-import-repository.port.js';

/**
 * Coordinates deferred execution of queued SyncAcademia import operations
 * (PDF schedules and Canvas sync jobs) using Prisma persistence without
 * requiring an external message broker.
 */
@Injectable()
export class ImportOperationRunnerService implements OnModuleDestroy {
  private readonly logger = new Logger(ImportOperationRunnerService.name);
  private readonly scheduledTimers = new Set<NodeJS.Immediate>();
  private readonly pendingJobs = new Set<Promise<void>>();

  constructor(
    @Inject(SCHEDULE_IMPORT_REPOSITORY_PORT)
    private readonly repository: ScheduleImportRepositoryPort,
    @Inject(IMPORT_JOB_EXECUTOR_PORT)
    private readonly executor: ImportJobExecutorPort,
  ) {}

  onModuleDestroy(): void {
    for (const timer of this.scheduledTimers) {
      clearImmediate(timer);
    }
    this.scheduledTimers.clear();
  }

  /**
   * Schedules deferred execution after a 202 response so acceptance never
   * blocks on or asserts completion of the underlying import job.
   */
  scheduleJob(params: ScheduleAsyncImportParams): void {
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
      const job = this.runSafely(params);
      this.pendingJobs.add(job);
      void job.finally(() => {
        this.pendingJobs.delete(job);
      });
    });

    this.scheduledTimers.add(timer);
  }

  /**
   * Executes a single persisted operation through `processing` to a terminal
   * state (`succeeded`, `needs_input`, or `failed`), confirming data strictly
   * on `succeeded`.
   */
  async processOperation(params: ScheduleAsyncImportParams): Promise<void> {
    const existing = await this.repository.findImportOperationById(
      params.operationId,
    );
    if (!existing || isTerminalOperationStatus(existing.status)) {
      return;
    }

    await this.repository.markOperationProcessing({
      operationId: params.operationId,
      startedAt: new Date(),
      progress: ImportProgress.PROCESSING,
      metadataPatch: {
        channel: params.channel,
        correlationId: params.correlationId,
        sourceVersion: params.sourceVersion,
        confirmed: false,
        resultRefs: [],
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
      const result = await this.executor.execute({
        operationId: params.operationId,
        channel: params.channel,
        correlationId: params.correlationId,
        requestId: params.requestId,
        documentId: params.documentId,
        periodId: params.periodId,
        sourceVersion: params.sourceVersion,
        metadata: params.metadata ?? null,
      });

      const isSucceeded = result.outcome === ImportExecutionOutcome.SUCCEEDED;
      const finalStatus = mapOutcomeToPrismaStatus(result.outcome);

      await this.repository.completeOperation({
        operationId: params.operationId,
        status: finalStatus,
        completedAt: new Date(),
        errorCode: isSucceeded ? null : (result.errorCode ?? null),
        errorMessage: isSucceeded ? null : (result.errorMessage ?? null),
        metadataPatch: {
          progress: ImportProgress.COMPLETED,
          channel: params.channel,
          correlationId: params.correlationId,
          sourceVersion: params.sourceVersion,
          confirmed: isSucceeded,
          resultRefs: isSucceeded ? result.resultRefs : [],
          warnings: result.warnings,
          missingFields: result.missingFields,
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
    } catch {
      await this.markFailedSafely(params);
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

  private async runSafely(params: ScheduleAsyncImportParams): Promise<void> {
    try {
      await this.processOperation(params);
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
