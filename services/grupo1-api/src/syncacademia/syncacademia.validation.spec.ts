import { INestApplication, Logger } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { PrismaService } from '../prisma/prisma.service.js';
import {
  PdfDocumentKind,
  PdfValidationRejectionReason,
} from './domain/syncacademia.enums.js';
import {
  LocalDocumentStorageAdapter,
} from './infrastructure/adapters/local-document-storage.adapter.js';
import {
  ErrorCode,
  PDF_VALIDATION_REJECTED_EVENT,
  SCANNED_PDF_OCR_WARNING,
  SyncacademiaPdfEnv,
  UNVERIFIED_SOURCE_WARNING,
} from './syncacademia.constants.js';
import { SyncacademiaModule } from './syncacademia.module.js';

interface StoredRecord {
  id: string;
  ownerExternalId?: string | null;
  documentId?: string | null;
  periodId?: string | null;
  purpose?: string | null;
  declaredFormat?: string | null;
  idempotencyKey?: string | null;
  status?: 'QUEUED' | 'PROCESSING' | 'SUCCEEDED' | 'FAILED';
  source?: {
    id: string;
    documentId: string | null;
  };
  owner?: {
    id: string;
    externalId: string;
  };
  metadata?: unknown;
}

function createPrismaMock() {
  const sources: StoredRecord[] = [];
  const operations: StoredRecord[] = [];
  let seq = 1;

  return {
    academicPeriod: {
      findFirst: vi.fn(async () => ({
        id: '00000000-0000-4000-8000-000000000501',
        externalId: 'period-2026-1',
        name: '2026-1',
        status: 'ACTIVE',
      })),
    },
    importOperation: {
      findUnique: vi.fn(async ({ where }: { where: { idempotencyKey?: string } }) => {
        if (!where.idempotencyKey) {
          return null;
        }
        return (
          operations.find((op) => op.idempotencyKey === where.idempotencyKey) ??
          null
        );
      }),
    },
    $transaction: vi.fn(
      async <T>(callback: (tx: Record<string, unknown>) => Promise<T>) => {
        const tx = {
          academicOwner: {
            upsert: vi.fn(async () => ({
              id: `00000000-0000-4000-8000-${String(seq++).padStart(12, '0')}`,
              externalId: 'fixture-student-001',
              displayName: 'Student Fixture',
            })),
          },
          academicSource: {
            create: vi.fn(async ({ data }: { data: { metadata?: unknown } }) => {
              const created = {
                id: `00000000-0000-4000-8000-${String(seq++).padStart(12, '0')}`,
                metadata: data.metadata,
              };
              sources.push(created);
              return created;
            }),
          },
          importOperation: {
            create: vi.fn(
              async ({
                data,
              }: {
                data: {
                  purpose?: string | null;
                  declaredFormat?: string | null;
                  idempotencyKey?: string | null;
                  periodId?: string | null;
                  metadata?: unknown;
                };
              }) => {
                const created: StoredRecord = {
                  id: `00000000-0000-4000-8000-${String(seq++).padStart(12, '0')}`,
                  ownerExternalId: 'fixture-student-001',
                  documentId: 'doc-horario-escaneado-2026-01',
                  periodId: data.periodId ?? null,
                  purpose: data.purpose ?? null,
                  declaredFormat: data.declaredFormat ?? null,
                  idempotencyKey: data.idempotencyKey ?? null,
                  status: 'QUEUED',
                  source: {
                    id: sources[sources.length - 1]?.id ?? 'source-1',
                    documentId: 'doc-horario-escaneado-2026-01',
                  },
                  owner: {
                    id: 'owner-1',
                    externalId: 'fixture-student-001',
                  },
                  metadata: data.metadata,
                };
                operations.push(created);
                return created;
              },
            ),
          },
        };
        return callback(tx);
      },
    ),
    _state: { sources, operations },
  };
}

describe('SyncAcademia PDF & Period Validation (SA-05)', () => {
  let app: INestApplication<App>;
  let prismaMock: ReturnType<typeof createPrismaMock>;
  let storageAdapter: LocalDocumentStorageAdapter;

  beforeEach(async () => {
    delete process.env[SyncacademiaPdfEnv.MAX_SIZE_MIB];
    delete process.env[SyncacademiaPdfEnv.MAX_PAGES];
    delete process.env[SyncacademiaPdfEnv.MIN_PAGES];
    delete process.env[SyncacademiaPdfEnv.ALLOW_SCANNED_PDF];

    prismaMock = createPrismaMock();

    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [SyncacademiaModule],
    })
      .overrideProvider(PrismaService)
      .useValue(prismaMock)
      .compile();

    app = moduleFixture.createNestApplication();
    storageAdapter = moduleFixture.get(LocalDocumentStorageAdapter);
    storageAdapter.resetFixtures();
    await app.init();
  });

  afterEach(async () => {
    delete process.env[SyncacademiaPdfEnv.MAX_SIZE_MIB];
    delete process.env[SyncacademiaPdfEnv.MAX_PAGES];
    delete process.env[SyncacademiaPdfEnv.MIN_PAGES];
    delete process.env[SyncacademiaPdfEnv.ALLOW_SCANNED_PDF];
    vi.restoreAllMocks();
    await app.close();
  });

  it('should accept a valid digital PDF and mark source as non-certified', async () => {
    const response = await request(app.getHttpServer())
      .post('/api/v1/syncacademia/importaciones/horario')
      .set('Authorization', 'Bearer local-student-001')
      .set('X-Request-Id', 'req-sa05-digital')
      .send({
        documentId: 'doc-horario-2026-01',
        periodId: '2026-1',
        purpose: 'academic_schedule_import',
        declaredFormat: 'application/pdf',
      })
      .expect(202);

    expect(response.body.data.status).toBe('queued');
    expect(response.body.meta.warnings).toContain(UNVERIFIED_SOURCE_WARNING);
    expect(response.body.meta.warnings).not.toContain(SCANNED_PDF_OCR_WARNING);
    expect(prismaMock._state.operations[0]?.metadata).toMatchObject({
      pdfKind: PdfDocumentKind.DIGITAL,
      requiresOcr: false,
      certified: false,
      extractionStarted: false,
    });
  });

  it('should accept a valid scanned PDF and flag OCR requirement when enabled', async () => {
    const response = await request(app.getHttpServer())
      .post('/api/v1/syncacademia/importaciones/horario')
      .set('Authorization', 'Bearer local-student-001')
      .set('X-Request-Id', 'req-sa05-scanned')
      .send({
        documentId: 'doc-horario-escaneado-2026-01',
        periodId: '2026-1',
        purpose: 'academic_schedule_import',
        declaredFormat: 'application/pdf',
      })
      .expect(202);

    expect(response.body.data.status).toBe('queued');
    expect(response.body.meta.warnings).toContain(UNVERIFIED_SOURCE_WARNING);
    expect(response.body.meta.warnings).toContain(SCANNED_PDF_OCR_WARNING);
    expect(prismaMock._state.operations[0]?.metadata).toMatchObject({
      pdfKind: PdfDocumentKind.SCANNED,
      requiresOcr: true,
      certified: false,
      extractionStarted: false,
    });
  });

  it('should reject a scanned PDF when OCR ingestion is disabled', async () => {
    process.env[SyncacademiaPdfEnv.ALLOW_SCANNED_PDF] = 'false';

    const response = await request(app.getHttpServer())
      .post('/api/v1/syncacademia/importaciones/horario')
      .set('Authorization', 'Bearer local-student-001')
      .send({
        documentId: 'doc-horario-escaneado-2026-01',
        periodId: '2026-1',
        purpose: 'academic_schedule_import',
        declaredFormat: 'application/pdf',
      })
      .expect(422);

    expect(response.body).toMatchObject({
      status: 422,
      code: ErrorCode.INVALID_OR_INSUFFICIENT_INPUT,
    });
    expect(prismaMock.$transaction).not.toHaveBeenCalled();
  });

  it('should reject a corrupt PDF with 422 and never persist it', async () => {
    const response = await request(app.getHttpServer())
      .post('/api/v1/syncacademia/importaciones/horario')
      .set('Authorization', 'Bearer local-student-001')
      .send({
        documentId: 'doc-horario-corrupto',
        periodId: '2026-1',
        purpose: 'academic_schedule_import',
        declaredFormat: 'application/pdf',
      })
      .expect(422);

    expect(response.body).toMatchObject({
      status: 422,
      code: ErrorCode.INVALID_OR_INSUFFICIENT_INPUT,
    });
    expect(prismaMock.$transaction).not.toHaveBeenCalled();
  });

  it('should reject a password-protected PDF with 422 and never persist it', async () => {
    const response = await request(app.getHttpServer())
      .post('/api/v1/syncacademia/importaciones/horario')
      .set('Authorization', 'Bearer local-student-001')
      .send({
        documentId: 'doc-horario-protegido',
        periodId: '2026-1',
        purpose: 'academic_schedule_import',
        declaredFormat: 'application/pdf',
      })
      .expect(422);

    expect(response.body).toMatchObject({
      status: 422,
      code: ErrorCode.INVALID_OR_INSUFFICIENT_INPUT,
    });
    expect(prismaMock.$transaction).not.toHaveBeenCalled();
  });

  it('should reject a fake MIME PDF with 415 and log only the structured reason', async () => {
    const warnSpy = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);

    const response = await request(app.getHttpServer())
      .post('/api/v1/syncacademia/importaciones/horario')
      .set('Authorization', 'Bearer local-student-001')
      .set('X-Request-Id', 'req-sa05-fake-mime')
      .send({
        documentId: 'doc-horario-mime-falso',
        periodId: '2026-1',
        purpose: 'academic_schedule_import',
        declaredFormat: 'application/pdf',
      })
      .expect(415);

    expect(response.body).toMatchObject({
      status: 415,
      code: ErrorCode.UNSUPPORTED_FORMAT,
    });
    expect(prismaMock.$transaction).not.toHaveBeenCalled();
    expect(warnSpy).toHaveBeenCalledWith(
      JSON.stringify({
        event: PDF_VALIDATION_REJECTED_EVENT,
        requestId: 'req-sa05-fake-mime',
        status: 415,
        code: ErrorCode.UNSUPPORTED_FORMAT,
        reason: PdfValidationRejectionReason.FAKE_PDF_SIGNATURE,
      }),
    );
  });

  it('should enforce configurable max size limit from environment variables', async () => {
    process.env[SyncacademiaPdfEnv.MAX_SIZE_MIB] = '1';
    storageAdapter.registerDocument({
      documentId: 'doc-horario-2mib',
      ownerExternalId: 'fixture-student-001',
      allowedPurposes: ['academic_schedule_import'],
      periodId: '2026-1',
      mimeType: 'application/pdf',
      extension: '.pdf',
      fileName: 'horario-2mib.pdf',
      sizeBytes: 2 * 1024 * 1024,
      checksumSha256: 'synthetic-sha256-2mib',
      pageCount: 1,
      storageMode: 'local_double',
      uploadedAt: '2026-12-12T10:00:00.000Z',
    });

    const response = await request(app.getHttpServer())
      .post('/api/v1/syncacademia/importaciones/horario')
      .set('Authorization', 'Bearer local-student-001')
      .send({
        documentId: 'doc-horario-2mib',
        periodId: '2026-1',
        purpose: 'academic_schedule_import',
        declaredFormat: 'application/pdf',
      })
      .expect(413);

    expect(response.body).toMatchObject({
      status: 413,
      code: ErrorCode.FILE_TOO_LARGE,
    });
    expect(prismaMock.$transaction).not.toHaveBeenCalled();
  });

  it('should reject PDFs exceeding configured max page count without persisting', async () => {
    process.env[SyncacademiaPdfEnv.MAX_PAGES] = '5';

    const response = await request(app.getHttpServer())
      .post('/api/v1/syncacademia/importaciones/horario')
      .set('Authorization', 'Bearer local-student-001')
      .send({
        documentId: 'doc-horario-paginas-excedidas',
        periodId: '2026-1',
        purpose: 'academic_schedule_import',
        declaredFormat: 'application/pdf',
      })
      .expect(422);

    expect(response.body).toMatchObject({
      status: 422,
      code: ErrorCode.INVALID_OR_INSUFFICIENT_INPUT,
    });
    expect(prismaMock.$transaction).not.toHaveBeenCalled();
  });

  it('should reject requests with missing periodId with 400 and never persist', async () => {
    const response = await request(app.getHttpServer())
      .post('/api/v1/syncacademia/importaciones/horario')
      .set('Authorization', 'Bearer local-student-001')
      .send({
        documentId: 'doc-horario-2026-01',
        purpose: 'academic_schedule_import',
        declaredFormat: 'application/pdf',
      })
      .expect(400);

    expect(response.body).toMatchObject({
      status: 400,
      code: ErrorCode.BAD_REQUEST,
    });
    expect(prismaMock.$transaction).not.toHaveBeenCalled();
  });

  it('should reject unauthorized document owner with 403 and never persist', async () => {
    const response = await request(app.getHttpServer())
      .post('/api/v1/syncacademia/importaciones/horario')
      .set('Authorization', 'Bearer local-student-001')
      .send({
        documentId: 'doc-horario-ajeno-2026-01',
        periodId: '2026-1',
        purpose: 'academic_schedule_import',
        declaredFormat: 'application/pdf',
      })
      .expect(403);

    expect(response.body).toMatchObject({
      status: 403,
      code: ErrorCode.ACCESS_DENIED,
    });
    expect(prismaMock.$transaction).not.toHaveBeenCalled();
  });

  it('should reject mismatched extension and fileName with 415', async () => {
    storageAdapter.registerDocument({
      documentId: 'doc-horario-ext-invalida',
      ownerExternalId: 'fixture-student-001',
      allowedPurposes: ['academic_schedule_import'],
      periodId: '2026-1',
      mimeType: 'application/pdf',
      extension: '.pdf',
      fileName: 'captura-horario.png',
      sizeBytes: 4096,
      checksumSha256: 'synthetic-sha256-ext-invalid',
      pageCount: 1,
      storageMode: 'local_double',
      uploadedAt: '2026-12-12T10:00:00.000Z',
    });

    const response = await request(app.getHttpServer())
      .post('/api/v1/syncacademia/importaciones/horario')
      .set('Authorization', 'Bearer local-student-001')
      .send({
        documentId: 'doc-horario-ext-invalida',
        periodId: '2026-1',
        purpose: 'academic_schedule_import',
        declaredFormat: 'application/pdf',
      })
      .expect(415);

    expect(response.body).toMatchObject({
      status: 415,
      code: ErrorCode.UNSUPPORTED_FORMAT,
    });
    expect(prismaMock.$transaction).not.toHaveBeenCalled();
  });

  it('should reject documents missing required metadata with 422', async () => {
    storageAdapter.registerDocument({
      documentId: 'doc-horario-sin-checksum',
      ownerExternalId: 'fixture-student-001',
      allowedPurposes: ['academic_schedule_import'],
      periodId: '2026-1',
      mimeType: 'application/pdf',
      extension: '.pdf',
      fileName: 'horario-valido.pdf',
      sizeBytes: 4096,
      checksumSha256: '   ',
      pageCount: 1,
      storageMode: 'local_double',
      uploadedAt: '2026-12-12T10:00:00.000Z',
    });

    const response = await request(app.getHttpServer())
      .post('/api/v1/syncacademia/importaciones/horario')
      .set('Authorization', 'Bearer local-student-001')
      .send({
        documentId: 'doc-horario-sin-checksum',
        periodId: '2026-1',
        purpose: 'academic_schedule_import',
        declaredFormat: 'application/pdf',
      })
      .expect(422);

    expect(response.body).toMatchObject({
      status: 422,
      code: ErrorCode.INVALID_OR_INSUFFICIENT_INPUT,
    });
    expect(prismaMock.$transaction).not.toHaveBeenCalled();
  });

  it('should enforce env size limit on actual buffer even when descriptor size is smaller', async () => {
    process.env[SyncacademiaPdfEnv.MAX_SIZE_MIB] = '1';
    const oversizedBuffer = Buffer.alloc(1024 * 1024 + 64, 0x20);
    oversizedBuffer.write('%PDF-1.4\n', 0, 'latin1');

    storageAdapter.registerDocument(
      {
        documentId: 'doc-horario-buffer-excedido',
        ownerExternalId: 'fixture-student-001',
        allowedPurposes: ['academic_schedule_import'],
        periodId: '2026-1',
        mimeType: 'application/pdf',
        extension: '.pdf',
        fileName: 'horario-engañoso.pdf',
        sizeBytes: 1024,
        checksumSha256: 'synthetic-sha256-buffer-big',
        pageCount: 1,
        storageMode: 'local_double',
        uploadedAt: '2026-12-12T10:00:00.000Z',
      },
      oversizedBuffer,
    );

    const response = await request(app.getHttpServer())
      .post('/api/v1/syncacademia/importaciones/horario')
      .set('Authorization', 'Bearer local-student-001')
      .send({
        documentId: 'doc-horario-buffer-excedido',
        periodId: '2026-1',
        purpose: 'academic_schedule_import',
        declaredFormat: 'application/pdf',
      })
      .expect(413);

    expect(response.body).toMatchObject({
      status: 413,
      code: ErrorCode.FILE_TOO_LARGE,
    });
    expect(prismaMock.$transaction).not.toHaveBeenCalled();
  });

  it('should reject empty declared size and enforce fallback page count without content', async () => {
    process.env[SyncacademiaPdfEnv.MAX_PAGES] = '3';
    storageAdapter.registerDocument({
      documentId: 'doc-horario-tamano-cero',
      ownerExternalId: 'fixture-student-001',
      allowedPurposes: ['academic_schedule_import'],
      periodId: '2026-1',
      mimeType: 'application/pdf',
      extension: '.pdf',
      fileName: 'horario-vacio.pdf',
      sizeBytes: 0,
      checksumSha256: 'synthetic-sha256-empty-size',
      pageCount: 1,
      storageMode: 'local_double',
      uploadedAt: '2026-12-12T10:00:00.000Z',
    });

    await request(app.getHttpServer())
      .post('/api/v1/syncacademia/importaciones/horario')
      .set('Authorization', 'Bearer local-student-001')
      .send({
        documentId: 'doc-horario-tamano-cero',
        periodId: '2026-1',
        purpose: 'academic_schedule_import',
        declaredFormat: 'application/pdf',
      })
      .expect(422);

    storageAdapter.registerDocument({
      documentId: 'doc-horario-sin-binario-excedido',
      ownerExternalId: 'fixture-student-001',
      allowedPurposes: ['academic_schedule_import'],
      periodId: '2026-1',
      mimeType: 'application/pdf',
      extension: '.pdf',
      fileName: 'horario-sin-binario.pdf',
      sizeBytes: 4096,
      checksumSha256: 'synthetic-sha256-fallback-pages',
      pageCount: 5,
      storageMode: 'local_double',
      uploadedAt: '2026-12-12T10:00:00.000Z',
    });

    await request(app.getHttpServer())
      .post('/api/v1/syncacademia/importaciones/horario')
      .set('Authorization', 'Bearer local-student-001')
      .send({
        documentId: 'doc-horario-sin-binario-excedido',
        periodId: '2026-1',
        purpose: 'academic_schedule_import',
        declaredFormat: 'application/pdf',
      })
      .expect(422);

    expect(prismaMock.$transaction).not.toHaveBeenCalled();
  });

  it('should retain OCR warning when replaying an idempotent scanned PDF request', async () => {
    const first = await request(app.getHttpServer())
      .post('/api/v1/syncacademia/importaciones/horario')
      .set('Authorization', 'Bearer local-student-001')
      .set('Idempotency-Key', 'idem-sa05-scanned-001')
      .send({
        documentId: 'doc-horario-escaneado-2026-01',
        periodId: '2026-1',
        purpose: 'academic_schedule_import',
        declaredFormat: 'application/pdf',
      })
      .expect(202);

    const replay = await request(app.getHttpServer())
      .post('/api/v1/syncacademia/importaciones/horario')
      .set('Authorization', 'Bearer local-student-001')
      .set('Idempotency-Key', 'idem-sa05-scanned-001')
      .send({
        documentId: 'doc-horario-escaneado-2026-01',
        periodId: '2026-1',
        purpose: 'academic_schedule_import',
        declaredFormat: 'application/pdf',
      })
      .expect(202);

    expect(replay.body.data.operationId).toBe(first.body.data.operationId);
    expect(replay.body.meta.warnings).toContain(SCANNED_PDF_OCR_WARNING);
    expect(replay.body.meta.warnings).toContain(UNVERIFIED_SOURCE_WARNING);
    expect(prismaMock._state.operations).toHaveLength(1);
  });
});
