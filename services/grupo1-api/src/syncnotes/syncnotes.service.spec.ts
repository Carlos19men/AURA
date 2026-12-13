import {
  ForbiddenException,
  NotFoundException,
  PayloadTooLargeException,
  UnprocessableEntityException,
  UnsupportedMediaTypeException,
} from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { vi } from 'vitest';
import { PrismaService } from './prisma.service.js';
import { SyncnotesService } from './syncnotes.service.js';
import { DEFAULT_MAX_FILE_SIZE_BYTES } from './import-validation.js';
import { SyncnotesImportWorker } from './import-worker.service.js';

const OWNER_UUID = '00000000-0000-4000-8000-000000000001';
const MATERIAL_UUID = '00000000-0000-4000-8000-000000000010';
const OPERATION_UUID = '00000000-0000-4000-8000-000000000020';

describe('SyncnotesService', () => {
  let service: SyncnotesService;
  const originalServiceName = process.env.SYNCNOTES_SERVICE_NAME;
  const prismaMock = {
    owner: { findUnique: vi.fn() },
    source: { findFirst: vi.fn() },
    studyMaterial: { create: vi.fn() },
    processingOperation: { findUnique: vi.fn() },
  };
  const workerMock = {
    enqueue: vi.fn(),
  };

  beforeEach(async () => {
    delete process.env.SYNCNOTES_SERVICE_NAME;
    vi.clearAllMocks();
    const moduleFixture: TestingModule = await Test.createTestingModule({
      providers: [
        SyncnotesService,
        { provide: PrismaService, useValue: prismaMock },
        { provide: SyncnotesImportWorker, useValue: workerMock },
      ],
    }).compile();

    service = moduleFixture.get(SyncnotesService);
  });

  afterEach(() => {
    if (originalServiceName === undefined) {
      delete process.env.SYNCNOTES_SERVICE_NAME;
    } else {
      process.env.SYNCNOTES_SERVICE_NAME = originalServiceName;
    }
  });

  it('returns the default operational health payload', () => {
    expect(service.getHealth()).toEqual({
      status: 'ok',
      service: 'g1.syncnotes',
      module: 'syncnotes',
    });
  });

  it('uses SYNCNOTES_SERVICE_NAME when configured', () => {
    process.env.SYNCNOTES_SERVICE_NAME = 'custom.syncnotes';

    expect(service.getHealth()).toEqual({
      status: 'ok',
      service: 'custom.syncnotes',
      module: 'syncnotes',
    });
  });

  it('blocks persistence before DB access when validation fails with 413, 415, or 422', async () => {
    const basePayload = {
      documentId: 'document-001',
      ownerId: OWNER_UUID,
      subjectId: 'subject-calculo-1',
      periodId: 'period-2026-1',
      purpose: 'study',
      fileName: 'apuntes.pdf',
      fileSize: 2048,
      mediaType: 'application/pdf',
      extension: '.pdf',
    };

    await expect(
      service.importMaterial({
        ...basePayload,
        fileSize: DEFAULT_MAX_FILE_SIZE_BYTES + 1,
      }),
    ).rejects.toBeInstanceOf(PayloadTooLargeException);

    await expect(
      service.importMaterial({
        ...basePayload,
        mediaType: 'application/vnd.ms-excel',
        extension: '.xls',
        fileName: 'apuntes.xls',
      }),
    ).rejects.toBeInstanceOf(UnsupportedMediaTypeException);

    await expect(
      service.importMaterial({
        ...basePayload,
        mediaType: 'application/pdf',
        extension: '.xlsx',
      }),
    ).rejects.toBeInstanceOf(UnprocessableEntityException);

    expect(prismaMock.owner.findUnique).not.toHaveBeenCalled();
    expect(prismaMock.source.findFirst).not.toHaveBeenCalled();
    expect(prismaMock.studyMaterial.create).not.toHaveBeenCalled();
    expect(workerMock.enqueue).not.toHaveBeenCalled();
  });

  it('registers queued operation, returns operationId/statusUrl/expiresAt, and enqueues async processing', async () => {
    const retentionUntil = new Date('2026-12-19T10:00:00.000Z');
    prismaMock.owner.findUnique.mockResolvedValue({
      id: OWNER_UUID,
      externalId: 'owner-ext-01',
    });
    prismaMock.source.findFirst.mockResolvedValue(null);
    prismaMock.studyMaterial.create.mockResolvedValue({
      id: MATERIAL_UUID,
      operations: [
        {
          id: OPERATION_UUID,
          status: 'QUEUED',
          retentionUntil,
        },
      ],
    });

    const result = await service.importMaterial({
      documentId: 'document-001',
      ownerId: OWNER_UUID,
      subjectId: 'subject-calculo-1',
      periodId: 'period-2026-1',
      purpose: 'study',
      fileName: 'apuntes.pdf',
      fileSize: 2048,
      mediaType: 'application/pdf',
      extension: '.pdf',
    });

    expect(result).toEqual({
      operationId: OPERATION_UUID,
      status: 'queued',
      statusUrl: `/api/v1/syncnotes/operations/${OPERATION_UUID}`,
      materialId: MATERIAL_UUID,
      expiresAt: retentionUntil.toISOString(),
    });
    expect(workerMock.enqueue).toHaveBeenCalledTimes(1);
    expect(workerMock.enqueue).toHaveBeenCalledWith(OPERATION_UUID);
  });

  describe('getOperationStatus (SN-06)', () => {
    const createdAt = new Date('2026-12-12T10:00:00.000Z');
    const startedAt = new Date('2026-12-12T10:00:01.000Z');
    const completedAt = new Date('2026-12-12T10:00:02.000Z');
    const retentionUntil = new Date('2026-12-19T10:00:00.000Z');

    const baseOperation = {
      id: OPERATION_UUID,
      materialId: MATERIAL_UUID,
      status: 'QUEUED' as const,
      errorCode: null as string | null,
      errorMessage: null as string | null,
      retentionUntil,
      createdAt,
      startedAt: null as Date | null,
      completedAt: null as Date | null,
      material: {
        id: MATERIAL_UUID,
        ownerId: OWNER_UUID,
        owner: { id: OWNER_UUID, externalId: 'owner-ext-01' },
      },
    };

    it('returns queued status without resultRefs or error', async () => {
      prismaMock.processingOperation.findUnique.mockResolvedValue(
        baseOperation,
      );

      const status = await service.getOperationStatus(OPERATION_UUID);

      expect(status).toEqual({
        operationId: OPERATION_UUID,
        status: 'queued',
        statusUrl: `/api/v1/syncnotes/operations/${OPERATION_UUID}`,
        materialId: MATERIAL_UUID,
        createdAt: createdAt.toISOString(),
        updatedAt: createdAt.toISOString(),
        startedAt: null,
        completedAt: null,
        expiresAt: retentionUntil.toISOString(),
        resultRefs: [],
        error: null,
      });
    });

    it('returns processing status with startedAt and empty resultRefs', async () => {
      prismaMock.processingOperation.findUnique.mockResolvedValue({
        ...baseOperation,
        status: 'PROCESSING',
        startedAt,
      });

      const status = await service.getOperationStatus(OPERATION_UUID);

      expect(status).toMatchObject({
        status: 'processing',
        startedAt: startedAt.toISOString(),
        updatedAt: startedAt.toISOString(),
        completedAt: null,
        resultRefs: [],
        error: null,
      });
    });

    it('returns succeeded status with material resultRefs and expiresAt', async () => {
      prismaMock.processingOperation.findUnique.mockResolvedValue({
        ...baseOperation,
        status: 'SUCCEEDED',
        startedAt,
        completedAt,
      });

      const status = await service.getOperationStatus(
        OPERATION_UUID,
        'owner-ext-01',
      );

      expect(status).toEqual({
        operationId: OPERATION_UUID,
        status: 'succeeded',
        statusUrl: `/api/v1/syncnotes/operations/${OPERATION_UUID}`,
        materialId: MATERIAL_UUID,
        createdAt: createdAt.toISOString(),
        updatedAt: completedAt.toISOString(),
        startedAt: startedAt.toISOString(),
        completedAt: completedAt.toISOString(),
        expiresAt: retentionUntil.toISOString(),
        resultRefs: [
          {
            kind: 'material',
            resourceId: MATERIAL_UUID,
            url: `/api/v1/syncnotes/materials/${MATERIAL_UUID}`,
          },
        ],
        error: null,
      });
    });

    it('returns failed status with structured error and empty resultRefs', async () => {
      prismaMock.processingOperation.findUnique.mockResolvedValue({
        ...baseOperation,
        status: 'FAILED',
        startedAt,
        completedAt,
        errorCode: 'INVALID_IMPORT_SOURCE',
        errorMessage: 'Persisted material source is missing',
      });

      const status = await service.getOperationStatus(OPERATION_UUID);

      expect(status).toMatchObject({
        status: 'failed',
        resultRefs: [],
        error: {
          code: 'INVALID_IMPORT_SOURCE',
          message: 'Persisted material source is missing',
        },
      });
    });

    it('never reports an operation with persisted error fields as succeeded', async () => {
      prismaMock.processingOperation.findUnique.mockResolvedValue({
        ...baseOperation,
        status: 'SUCCEEDED',
        startedAt,
        completedAt,
        errorCode: 'UNEXPECTED_FAILURE',
        errorMessage: 'Processing failed unexpectedly',
      });

      const status = await service.getOperationStatus(OPERATION_UUID);

      expect(status.status).toBe('failed');
      expect(status.resultRefs).toEqual([]);
      expect(status.error).toEqual({
        code: 'UNEXPECTED_FAILURE',
        message: 'Processing failed unexpectedly',
      });
    });

    it('throws 404 when operationId is not a valid UUID or does not exist', async () => {
      await expect(
        service.getOperationStatus('not-a-uuid'),
      ).rejects.toBeInstanceOf(NotFoundException);
      expect(prismaMock.processingOperation.findUnique).not.toHaveBeenCalled();

      prismaMock.processingOperation.findUnique.mockResolvedValue(null);
      await expect(
        service.getOperationStatus(OPERATION_UUID),
      ).rejects.toBeInstanceOf(NotFoundException);
    });

    it('throws 403 when requesterOwnerId does not match the material owner', async () => {
      prismaMock.processingOperation.findUnique.mockResolvedValue(
        baseOperation,
      );

      await expect(
        service.getOperationStatus(
          OPERATION_UUID,
          '00000000-0000-4000-8000-000000000999',
        ),
      ).rejects.toBeInstanceOf(ForbiddenException);
    });
  });
});
