import {
  PayloadTooLargeException,
  UnprocessableEntityException,
  UnsupportedMediaTypeException,
} from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { vi } from 'vitest';
import { PrismaService } from './prisma.service.js';
import { SyncnotesService } from './syncnotes.service.js';
import { DEFAULT_MAX_FILE_SIZE_BYTES } from './import-validation.js';

describe('SyncnotesService', () => {
  let service: SyncnotesService;
  const originalServiceName = process.env.SYNCNOTES_SERVICE_NAME;
  const prismaMock = {
    owner: { findUnique: vi.fn() },
    source: { findFirst: vi.fn() },
    studyMaterial: { create: vi.fn() },
  };

  beforeEach(async () => {
    delete process.env.SYNCNOTES_SERVICE_NAME;
    vi.clearAllMocks();
    const moduleFixture: TestingModule = await Test.createTestingModule({
      providers: [
        SyncnotesService,
        { provide: PrismaService, useValue: prismaMock },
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
      ownerId: '00000000-0000-4000-8000-000000000001',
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
  });
});
