import {
  AcademicImportOperationStatus,
  AcademicImportOperationType,
  AcademicSourceType,
} from '@prisma/client';
import { describe, expect, it, vi } from 'vitest';
import {
  ImportExecutionOutcome,
  ImportJobChannel,
} from '../domain/syncacademia.enums.js';
import { ImportOperationRunnerService } from './import-operation-runner.service.js';
import type {
  ExecuteImportJobInput,
  ImportJobExecutorPort,
} from './ports/import-job-executor.port.js';
import type {
  ImportOperationDetailRecord,
  ScheduleImportRepositoryPort,
} from './ports/schedule-import-repository.port.js';

function makeOperation(
  id: string,
  status: AcademicImportOperationStatus,
  overrides: Partial<ImportOperationDetailRecord> = {},
): ImportOperationDetailRecord {
  return {
    id,
    status,
    operationType: AcademicImportOperationType.SCHEDULE_IMPORT,
    purpose: 'academic_schedule_import',
    declaredFormat: 'application/pdf',
    requestId: `req-${id}`,
    ownerExternalId: 'fixture-student-001',
    periodExternalId: '2026-1',
    periodName: '2026-1',
    periodStartsAt: new Date('2026-01-15T00:00:00.000Z'),
    periodEndsAt: new Date('2026-05-30T00:00:00.000Z'),
    sourceType: AcademicSourceType.PDF,
    sourceDocumentId: 'doc-horario-2026-01',
    sourceMetadata: { correlationId: `corr-src-${id}` },
    metadata: {
      channel: ImportJobChannel.PDF_SCHEDULE,
      correlationId: `corr-${id}`,
      sourceVersion: 1,
      warnings: ['existing-warning'],
    },
    errorCode: null,
    errorMessage: null,
    createdAt: new Date('2026-12-30T10:00:00.000Z'),
    startedAt:
      status === AcademicImportOperationStatus.PROCESSING
        ? new Date('2026-12-30T10:01:00.000Z')
        : null,
    completedAt: null,
    ...overrides,
  };
}

describe('ImportOperationRunnerService recovery (SA-21)', () => {
  it('resumes QUEUED and PROCESSING operations on bootstrap without altering terminal ones', async () => {
    const queuedId = '00000000-0000-4000-8000-000000001001';
    const processingId = '00000000-0000-4000-8000-000000001002';
    const succeededId = '00000000-0000-4000-8000-000000001003';
    const originalStartedAt = new Date('2026-12-30T09:55:00.000Z');

    const records = new Map<string, ImportOperationDetailRecord>([
      [queuedId, makeOperation(queuedId, AcademicImportOperationStatus.QUEUED)],
      [
        processingId,
        makeOperation(processingId, AcademicImportOperationStatus.PROCESSING, {
          startedAt: originalStartedAt,
        }),
      ],
      [
        succeededId,
        makeOperation(succeededId, AcademicImportOperationStatus.SUCCEEDED, {
          completedAt: new Date('2026-12-30T09:59:00.000Z'),
        }),
      ],
    ]);

    const repository: ScheduleImportRepositoryPort = {
      findAcademicPeriodByIdentifier: vi.fn(),
      findImportOperationByIdempotencyKey: vi.fn(),
      findImportOperationById: vi.fn(async (id) => records.get(id) ?? null),
      findInterruptedImportOperations: vi.fn(async () =>
        [...records.values()].filter(
          (op) =>
            op.status === AcademicImportOperationStatus.QUEUED ||
            op.status === AcademicImportOperationStatus.PROCESSING,
        ),
      ),
      createQueuedScheduleImport: vi.fn(),
      markOperationProcessing: vi.fn(async (input) => {
        const current = records.get(input.operationId)!;
        const updated: ImportOperationDetailRecord = {
          ...current,
          status: AcademicImportOperationStatus.PROCESSING,
          startedAt: input.startedAt,
          metadata: { ...current.metadata, ...input.metadataPatch },
        };
        records.set(input.operationId, updated);
        return updated;
      }),
      updateOperationProgress: vi.fn(),
      completeOperation: vi.fn(async (input) => {
        const current = records.get(input.operationId)!;
        const updated: ImportOperationDetailRecord = {
          ...current,
          status: input.status,
          completedAt: input.completedAt,
          errorCode: input.errorCode ?? null,
          errorMessage: input.errorMessage ?? null,
          metadata: { ...current.metadata, ...input.metadataPatch },
        };
        records.set(input.operationId, updated);
        return updated;
      }),
    };

    const executed: ExecuteImportJobInput[] = [];
    const executor: ImportJobExecutorPort = {
      execute: vi.fn(async (input) => {
        executed.push(input);
        return {
          outcome: ImportExecutionOutcome.NEEDS_INPUT,
          resultRefs: [],
          warnings: [],
          missingFields: [],
        };
      }),
    };

    const runner = new ImportOperationRunnerService(repository, executor);
    await runner.onApplicationBootstrap();
    await runner.flushPendingJobs();

    expect(executed.map((item) => item.operationId)).toEqual([
      queuedId,
      processingId,
    ]);
    expect(records.get(queuedId)?.status).toBe(
      AcademicImportOperationStatus.NEEDS_INPUT,
    );
    expect(records.get(processingId)?.status).toBe(
      AcademicImportOperationStatus.NEEDS_INPUT,
    );
    expect(records.get(processingId)?.startedAt).toEqual(originalStartedAt);
    expect(records.get(succeededId)?.status).toBe(
      AcademicImportOperationStatus.SUCCEEDED,
    );

    runner.onModuleDestroy();
  });

  it('does not schedule the same interrupted operation twice concurrently', async () => {
    const opId = '00000000-0000-4000-8000-000000001010';
    const op = makeOperation(opId, AcademicImportOperationStatus.QUEUED);

    const repository: ScheduleImportRepositoryPort = {
      findAcademicPeriodByIdentifier: vi.fn(),
      findImportOperationByIdempotencyKey: vi.fn(),
      findImportOperationById: vi.fn(async () => op),
      findInterruptedImportOperations: vi.fn(async () => [op]),
      createQueuedScheduleImport: vi.fn(),
      markOperationProcessing: vi.fn(async () => op),
      updateOperationProgress: vi.fn(),
      completeOperation: vi.fn(async () => op),
    };

    const executeMock = vi.fn(async () => ({
      outcome: ImportExecutionOutcome.NEEDS_INPUT,
      resultRefs: [],
      warnings: [],
      missingFields: [],
    }));
    const executor: ImportJobExecutorPort = { execute: executeMock };

    const runner = new ImportOperationRunnerService(repository, executor);
    await runner.recoverInterruptedOperations();
    await runner.recoverInterruptedOperations();
    await runner.flushPendingJobs();

    expect(executeMock).toHaveBeenCalledTimes(1);
    runner.onModuleDestroy();
  });

  it('returns 0 without throwing when recovery query fails', async () => {
    const repository: ScheduleImportRepositoryPort = {
      findAcademicPeriodByIdentifier: vi.fn(),
      findImportOperationByIdempotencyKey: vi.fn(),
      findImportOperationById: vi.fn(),
      findInterruptedImportOperations: vi
        .fn()
        .mockRejectedValue(new Error('DB unreachable')),
      createQueuedScheduleImport: vi.fn(),
      markOperationProcessing: vi.fn(),
      updateOperationProgress: vi.fn(),
      completeOperation: vi.fn(),
    };
    const executor: ImportJobExecutorPort = { execute: vi.fn() };

    const runner = new ImportOperationRunnerService(repository, executor);
    await expect(runner.recoverInterruptedOperations()).resolves.toBe(0);
    runner.onModuleDestroy();
  });
});
