import { vi } from 'vitest';
import { PrismaService } from './prisma.service.js';
import {
  SyncnotesImportJobExecutor,
  SyncnotesImportWorker,
  SyncnotesProcessingError,
  calculateOperationRetentionUntil,
} from './import-worker.service.js';

const OPERATION_ID = '00000000-0000-4000-8000-000000000020';
const MATERIAL_ID = '00000000-0000-4000-8000-000000000010';
const OWNER_ID = '00000000-0000-4000-8000-000000000001';
const SOURCE_ID = '00000000-0000-4000-8000-000000000030';

function makePersistedOperation(overrides: Record<string, unknown> = {}) {
  return {
    id: OPERATION_ID,
    materialId: MATERIAL_ID,
    status: 'PROCESSING',
    material: {
      id: MATERIAL_ID,
      ownerId: OWNER_ID,
      subjectId: 'subject-calculo-1',
      periodId: 'period-2026-1',
      status: 'ACTIVE',
      sources: [
        {
          id: SOURCE_ID,
          reference: 'document-001',
          label: 'pdf',
          metadata: {
            purpose: 'study',
            fileName: 'apuntes.pdf',
            fileSize: 4096,
            format: 'pdf',
            mediaType: 'application/pdf',
            extension: '.pdf',
          },
        },
      ],
    },
    ...overrides,
  };
}

describe('SyncnotesImportWorker (SN-06)', () => {
  const originalRetentionDays = process.env.SYNCNOTES_OPERATION_RETENTION_DAYS;

  afterEach(() => {
    if (originalRetentionDays === undefined) {
      delete process.env.SYNCNOTES_OPERATION_RETENTION_DAYS;
    } else {
      process.env.SYNCNOTES_OPERATION_RETENTION_DAYS = originalRetentionDays;
    }
  });

  function createPrismaMock() {
    return {
      processingOperation: {
        updateMany: vi.fn(),
        findUnique: vi.fn(),
      },
    };
  }

  it('should transition queued to processing to succeeded asynchronously when enqueued', async () => {
    const prismaMock = createPrismaMock();
    prismaMock.processingOperation.updateMany
      .mockResolvedValueOnce({ count: 1 })
      .mockResolvedValueOnce({ count: 1 });
    prismaMock.processingOperation.findUnique.mockResolvedValue(
      makePersistedOperation(),
    );

    const worker = new SyncnotesImportWorker(
      prismaMock as unknown as PrismaService,
    );

    worker.enqueue(OPERATION_ID);

    // Must not execute synchronously inside enqueue()
    expect(prismaMock.processingOperation.updateMany).not.toHaveBeenCalled();

    await worker.waitForOperation(OPERATION_ID);

    expect(prismaMock.processingOperation.updateMany).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        where: { id: OPERATION_ID, status: 'QUEUED' },
        data: expect.objectContaining({
          status: 'PROCESSING',
          startedAt: expect.any(Date),
        }),
      }),
    );
    expect(prismaMock.processingOperation.updateMany).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        where: { id: OPERATION_ID, status: 'PROCESSING' },
        data: expect.objectContaining({
          status: 'SUCCEEDED',
          completedAt: expect.any(Date),
          errorCode: null,
          errorMessage: null,
        }),
      }),
    );

    await worker.onModuleDestroy();
  });

  it('should transition to failed and never succeeded when job executor throws', async () => {
    const prismaMock = createPrismaMock();
    prismaMock.processingOperation.updateMany.mockResolvedValue({ count: 1 });
    prismaMock.processingOperation.findUnique.mockResolvedValue(
      makePersistedOperation(),
    );
    const failingExecutor: SyncnotesImportJobExecutor = {
      execute: vi
        .fn()
        .mockRejectedValue(
          new SyncnotesProcessingError(
            'STORAGE_READ_FAILED',
            'Document reference could not be prepared',
          ),
        ),
    };

    const worker = new SyncnotesImportWorker(
      prismaMock as unknown as PrismaService,
      failingExecutor,
    );

    worker.enqueue(OPERATION_ID);
    await worker.waitForOperation(OPERATION_ID);

    const updateCalls = prismaMock.processingOperation.updateMany.mock.calls;
    expect(updateCalls).toHaveLength(2);
    expect(updateCalls[0]?.[0]?.data?.status).toBe('PROCESSING');
    expect(updateCalls[1]?.[0]).toMatchObject({
      where: {
        id: OPERATION_ID,
        status: { in: ['QUEUED', 'PROCESSING'] },
      },
      data: {
        status: 'FAILED',
        errorCode: 'STORAGE_READ_FAILED',
        errorMessage: 'Document reference could not be prepared',
      },
    });
    expect(
      updateCalls.some((call) => call[0]?.data?.status === 'SUCCEEDED'),
    ).toBe(false);

    await worker.onModuleDestroy();
  });

  it('should mark operation failed with MATERIAL_NOT_ACTIVE when material is revoked', async () => {
    const prismaMock = createPrismaMock();
    prismaMock.processingOperation.updateMany.mockResolvedValue({ count: 1 });
    prismaMock.processingOperation.findUnique.mockResolvedValue(
      makePersistedOperation({
        material: {
          ...makePersistedOperation().material,
          status: 'REVOKED',
        },
      }),
    );

    const worker = new SyncnotesImportWorker(
      prismaMock as unknown as PrismaService,
    );

    await worker.processOperation(OPERATION_ID);

    expect(prismaMock.processingOperation.updateMany).toHaveBeenLastCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          status: 'FAILED',
          errorCode: 'MATERIAL_NOT_ACTIVE',
        }),
      }),
    );

    await worker.onModuleDestroy();
  });

  it('should skip reprocessing when operation is already claimed or terminal', async () => {
    const prismaMock = createPrismaMock();
    prismaMock.processingOperation.updateMany.mockResolvedValue({ count: 0 });
    const executeMock = vi.fn();
    const executor: SyncnotesImportJobExecutor = { execute: executeMock };

    const worker = new SyncnotesImportWorker(
      prismaMock as unknown as PrismaService,
      executor,
    );

    await worker.processOperation(OPERATION_ID);

    expect(prismaMock.processingOperation.findUnique).not.toHaveBeenCalled();
    expect(executeMock).not.toHaveBeenCalled();

    await worker.onModuleDestroy();
  });

  it('should calculate retention expiration date when default or env days are used', () => {
    const base = new Date('2026-12-12T10:00:00.000Z');
    expect(calculateOperationRetentionUntil(base).toISOString()).toBe(
      '2026-12-19T10:00:00.000Z',
    );

    process.env.SYNCNOTES_OPERATION_RETENTION_DAYS = '3';
    expect(calculateOperationRetentionUntil(base).toISOString()).toBe(
      '2026-12-15T10:00:00.000Z',
    );
  });

  it('should cancel pending unstarted timers when module is destroyed', async () => {
    const prismaMock = createPrismaMock();
    const worker = new SyncnotesImportWorker(
      prismaMock as unknown as PrismaService,
    );

    worker.enqueue(OPERATION_ID);
    await worker.onModuleDestroy();

    expect(prismaMock.processingOperation.updateMany).not.toHaveBeenCalled();
  });
});
