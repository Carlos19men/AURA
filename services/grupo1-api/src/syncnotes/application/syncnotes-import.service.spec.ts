import { Test, TestingModule } from '@nestjs/testing';
import {
  MaterialStatus,
  OperationStatus,
  OperationType,
} from '@prisma/client';
import { vi } from 'vitest';
import { MimeType } from '../../common/constants/http.constants.js';
import {
  SyncnotesExtension,
  SyncnotesOperationStatusValue,
} from '../syncnotes.constants.js';
import { SyncnotesImportWorker } from '../infrastructure/import-worker.service.js';
import { SyncnotesRepository } from '../infrastructure/persistence/syncnotes.repository.js';
import { PrismaService } from '../infrastructure/prisma.service.js';
import { MaterialAccessService } from './material-access.service.js';
import { MaterialAccessRepository } from '../infrastructure/persistence/material-access.repository.js';
import { SyncnotesImportService } from './syncnotes-import.service.js';

const OWNER_UUID = '00000000-0000-4000-8000-000000000001';
const MATERIAL_UUID = '00000000-0000-4000-8000-000000000010';
const OPERATION_UUID = '00000000-0000-4000-8000-000000000020';
const NEW_MATERIAL_UUID = '00000000-0000-4000-8000-000000000011';
const NEW_OPERATION_UUID = '00000000-0000-4000-8000-000000000021';
const DOCUMENT_ID = 'document-dedup-001';

const BASE_IMPORT_DTO = {
  documentId: DOCUMENT_ID,
  ownerId: OWNER_UUID,
  subjectId: 'subject-calculo-1',
  periodId: 'period-2026-1',
  purpose: 'study',
  fileName: 'apuntes.pdf',
  fileSize: 2048,
  mediaType: MimeType.APPLICATION_PDF,
  extension: SyncnotesExtension.PDF,
};

describe('SyncnotesImportService deduplication', () => {
  let service: SyncnotesImportService;
  const retentionUntil = new Date('2026-12-19T10:00:00.000Z');
  const createdAt = new Date('2026-12-12T10:00:00.000Z');

  const prismaMock = {
    owner: { findUnique: vi.fn() },
    source: { findFirst: vi.fn() },
    studyMaterial: {
      findFirst: vi.fn(),
      create: vi.fn(),
    },
    processingOperation: {
      findUnique: vi.fn(),
      updateMany: vi.fn(),
    },
  };

  const workerMock = {
    enqueue: vi.fn(),
  };

  beforeEach(async () => {
    vi.clearAllMocks();
    prismaMock.owner.findUnique.mockResolvedValue({
      id: OWNER_UUID,
      externalId: 'owner-ext-01',
      displayName: null,
    });
    prismaMock.source.findFirst.mockResolvedValue(null);

    const moduleFixture: TestingModule = await Test.createTestingModule({
      providers: [
        SyncnotesImportService,
        SyncnotesRepository,
        MaterialAccessRepository,
        MaterialAccessService,
        { provide: PrismaService, useValue: prismaMock },
        { provide: SyncnotesImportWorker, useValue: workerMock },
      ],
    }).compile();

    service = moduleFixture.get(SyncnotesImportService);
  });

  it('should return existing material and operation when owner already has active import', async () => {
    // Arrange
    prismaMock.studyMaterial.findFirst.mockResolvedValue({
      id: MATERIAL_UUID,
      operations: [
        {
          id: OPERATION_UUID,
          status: OperationStatus.SUCCEEDED,
          retentionUntil,
          createdAt,
        },
      ],
    });

    // Act
    const result = await service.importMaterial(BASE_IMPORT_DTO);

    // Assert
    expect(result).toEqual({
      operationId: OPERATION_UUID,
      status: SyncnotesOperationStatusValue.QUEUED,
      statusUrl: `/api/v1/syncnotes/operations/${OPERATION_UUID}`,
      materialId: MATERIAL_UUID,
      expiresAt: retentionUntil.toISOString(),
    });
    expect(prismaMock.studyMaterial.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          ownerId: OWNER_UUID,
          status: { not: MaterialStatus.REVOKED },
          sources: { some: { reference: DOCUMENT_ID } },
          operations: {
            some: {
              operationType: OperationType.INGEST,
              status: {
                in: [
                  OperationStatus.QUEUED,
                  OperationStatus.PROCESSING,
                  OperationStatus.SUCCEEDED,
                ],
              },
            },
          },
        }),
      }),
    );
    expect(prismaMock.studyMaterial.create).not.toHaveBeenCalled();
    expect(workerMock.enqueue).not.toHaveBeenCalled();
  });

  it('should create a new material when no active non-revoked import exists for owner', async () => {
    // Arrange
    prismaMock.studyMaterial.findFirst.mockResolvedValue(null);
    prismaMock.studyMaterial.create.mockResolvedValue({
      id: NEW_MATERIAL_UUID,
      operations: [
        {
          id: NEW_OPERATION_UUID,
          status: OperationStatus.QUEUED,
          retentionUntil,
        },
      ],
    });

    // Act
    const result = await service.importMaterial(BASE_IMPORT_DTO);

    // Assert
    expect(result).toEqual({
      operationId: NEW_OPERATION_UUID,
      status: SyncnotesOperationStatusValue.QUEUED,
      statusUrl: `/api/v1/syncnotes/operations/${NEW_OPERATION_UUID}`,
      materialId: NEW_MATERIAL_UUID,
      expiresAt: retentionUntil.toISOString(),
    });
    expect(prismaMock.studyMaterial.create).toHaveBeenCalledTimes(1);
    expect(workerMock.enqueue).toHaveBeenCalledWith(NEW_OPERATION_UUID);
  });
});
