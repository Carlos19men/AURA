import {
  ForbiddenException,
  NotFoundException,
  PayloadTooLargeException,
  UnauthorizedException,
  UnprocessableEntityException,
  UnsupportedMediaTypeException,
} from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { vi } from 'vitest';
import { PrismaService } from '../infrastructure/prisma.service.js';
import { SyncnotesService } from './syncnotes.service.js';
import { DEFAULT_MAX_FILE_SIZE_BYTES } from '../domain/import-validation.js';
import { SyncnotesImportWorker } from '../infrastructure/import-worker.service.js';
import { MaterialAccessService } from './material-access.service.js';
import { MaterialAccessRepository } from '../infrastructure/persistence/material-access.repository.js';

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
        MaterialAccessRepository,
        MaterialAccessService,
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

  it('should return the default operational health payload when SYNCNOTES_SERVICE_NAME is unset', () => {
    expect(service.getHealth()).toEqual({
      status: 'ok',
      service: 'g1.syncnotes',
      module: 'syncnotes',
    });
  });

  it('should return the configured service name when SYNCNOTES_SERVICE_NAME is set', () => {
    process.env.SYNCNOTES_SERVICE_NAME = 'custom.syncnotes';

    expect(service.getHealth()).toEqual({
      status: 'ok',
      service: 'custom.syncnotes',
      module: 'syncnotes',
    });
  });

  it('should block persistence before DB access when validation fails with 413, 415, or 422', async () => {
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

  it('should register queued operation, return operationId/statusUrl/expiresAt, and enqueue async processing when import payload is valid', async () => {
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

  describe('getOperationStatus (SN-06 / SN-10)', () => {
    const createdAt = new Date('2026-12-12T10:00:00.000Z');
    const startedAt = new Date('2026-12-12T10:00:01.000Z');
    const completedAt = new Date('2026-12-12T10:00:02.000Z');
    const retentionUntil = new Date('2026-12-19T10:00:00.000Z');
    const VIEWER_UUID = '00000000-0000-4000-8000-000000000002';
    const OTHER_UUID = '00000000-0000-4000-8000-000000000999';

    const baseOperation = {
      id: OPERATION_UUID,
      materialId: MATERIAL_UUID,
      versionId: null as string | null,
      operationType: 'INGEST' as const,
      status: 'QUEUED' as const,
      idempotencyKey: null as string | null,
      errorCode: null as string | null,
      errorMessage: null as string | null,
      retentionUntil,
      createdAt,
      startedAt: null as Date | null,
      completedAt: null as Date | null,
      material: {
        id: MATERIAL_UUID,
        ownerId: OWNER_UUID,
        subjectId: 'subject-calculo-1',
        periodId: 'period-2026-1',
        title: 'Apuntes privados',
        visibility: 'PRIVATE' as const,
        status: 'ACTIVE' as const,
        retentionUntil: null as Date | null,
        createdAt,
        updatedAt: createdAt,
        owner: {
          id: OWNER_UUID,
          externalId: 'owner-ext-01',
          displayName: null as string | null,
        },
        permissions: [] as Array<{
          id: string;
          granteeId: string;
          audience: 'USER';
          role: 'VIEWER';
        }>,
      },
    };

    beforeEach(() => {
      prismaMock.owner.findUnique.mockImplementation(
        async ({ where }: { where: { id?: string; externalId?: string } }) => {
          if (where.id === OWNER_UUID || where.externalId === 'owner-ext-01') {
            return {
              id: OWNER_UUID,
              externalId: 'owner-ext-01',
              displayName: null,
            };
          }
          if (
            where.id === VIEWER_UUID ||
            where.externalId === 'viewer-ext-01'
          ) {
            return {
              id: VIEWER_UUID,
              externalId: 'viewer-ext-01',
              displayName: null,
            };
          }
          if (where.id === OTHER_UUID || where.externalId === 'other-ext-01') {
            return {
              id: OTHER_UUID,
              externalId: 'other-ext-01',
              displayName: null,
            };
          }
          return null;
        },
      );
    });

    it('should return queued status without resultRefs or error when requester is the owner', async () => {
      prismaMock.processingOperation.findUnique.mockResolvedValue(
        baseOperation,
      );

      const status = await service.getOperationStatus(
        OPERATION_UUID,
        OWNER_UUID,
      );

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

    it('should return processing status with startedAt and empty resultRefs when operation is PROCESSING', async () => {
      prismaMock.processingOperation.findUnique.mockResolvedValue({
        ...baseOperation,
        status: 'PROCESSING',
        startedAt,
      });

      const status = await service.getOperationStatus(
        OPERATION_UUID,
        OWNER_UUID,
      );

      expect(status).toMatchObject({
        status: 'processing',
        startedAt: startedAt.toISOString(),
        updatedAt: startedAt.toISOString(),
        completedAt: null,
        resultRefs: [],
        error: null,
      });
    });

    it('should return succeeded status with material resultRefs and expiresAt when operation is SUCCEEDED', async () => {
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

    it('should return failed status with structured error and empty resultRefs when operation is FAILED', async () => {
      prismaMock.processingOperation.findUnique.mockResolvedValue({
        ...baseOperation,
        status: 'FAILED',
        startedAt,
        completedAt,
        errorCode: 'INVALID_IMPORT_SOURCE',
        errorMessage: 'Persisted material source is missing',
      });

      const status = await service.getOperationStatus(
        OPERATION_UUID,
        OWNER_UUID,
      );

      expect(status).toMatchObject({
        status: 'failed',
        resultRefs: [],
        error: {
          code: 'INVALID_IMPORT_SOURCE',
          message: 'Persisted material source is missing',
        },
      });
    });

    it('should never report an operation as succeeded when persisted error fields are present', async () => {
      prismaMock.processingOperation.findUnique.mockResolvedValue({
        ...baseOperation,
        status: 'SUCCEEDED',
        startedAt,
        completedAt,
        errorCode: 'UNEXPECTED_FAILURE',
        errorMessage: 'Processing failed unexpectedly',
      });

      const status = await service.getOperationStatus(
        OPERATION_UUID,
        OWNER_UUID,
      );

      expect(status.status).toBe('failed');
      expect(status.resultRefs).toEqual([]);
      expect(status.error).toEqual({
        code: 'UNEXPECTED_FAILURE',
        message: 'Processing failed unexpectedly',
      });
    });

    it('should allow an explicit VIEWER permission grantee to read operation status when material is ACTIVE', async () => {
      prismaMock.processingOperation.findUnique.mockResolvedValue({
        ...baseOperation,
        status: 'SUCCEEDED',
        startedAt,
        completedAt,
        material: {
          ...baseOperation.material,
          permissions: [
            {
              id: '00000000-0000-4000-8000-000000000301',
              granteeId: VIEWER_UUID,
              audience: 'USER',
              role: 'VIEWER',
            },
          ],
        },
      });

      const status = await service.getOperationStatus(
        OPERATION_UUID,
        'viewer-ext-01',
      );
      expect(status.status).toBe('succeeded');
    });

    it('should throw 401 when requester identity is missing or only a client scope is provided', async () => {
      await expect(
        service.getOperationStatus(OPERATION_UUID),
      ).rejects.toBeInstanceOf(UnauthorizedException);

      await expect(
        service.getOperationStatus(OPERATION_UUID, {
          scopes: ['syncnotes:read'],
        }),
      ).rejects.toBeInstanceOf(UnauthorizedException);

      expect(prismaMock.processingOperation.findUnique).not.toHaveBeenCalled();
    });

    it('should throw 404 when operationId is not a valid UUID or does not exist for an authenticated actor', async () => {
      await expect(
        service.getOperationStatus('not-a-uuid', OWNER_UUID),
      ).rejects.toBeInstanceOf(NotFoundException);
      expect(prismaMock.processingOperation.findUnique).not.toHaveBeenCalled();

      prismaMock.processingOperation.findUnique.mockResolvedValue(null);
      await expect(
        service.getOperationStatus(OPERATION_UUID, OWNER_UUID),
      ).rejects.toBeInstanceOf(NotFoundException);
    });

    it('should throw 403 when requester does not match owner or VIEWER permission even with client scopes', async () => {
      prismaMock.processingOperation.findUnique.mockResolvedValue(
        baseOperation,
      );

      await expect(
        service.getOperationStatus(OPERATION_UUID, {
          actorId: OTHER_UUID,
          scopes: ['syncnotes:read'],
        }),
      ).rejects.toBeInstanceOf(ForbiddenException);
    });

    it('should throw 403 when the operation material is ARCHIVED or REVOKED', async () => {
      prismaMock.processingOperation.findUnique.mockResolvedValue({
        ...baseOperation,
        material: {
          ...baseOperation.material,
          status: 'ARCHIVED',
        },
      });
      await expect(
        service.getOperationStatus(OPERATION_UUID, OWNER_UUID),
      ).rejects.toBeInstanceOf(ForbiddenException);

      prismaMock.processingOperation.findUnique.mockResolvedValue({
        ...baseOperation,
        material: {
          ...baseOperation.material,
          status: 'REVOKED',
        },
      });
      await expect(
        service.getOperationStatus(OPERATION_UUID, OWNER_UUID),
      ).rejects.toBeInstanceOf(ForbiddenException);
    });
  });
});
