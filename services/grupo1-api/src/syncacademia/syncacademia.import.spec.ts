import { INestApplication } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { LocalDocumentStorageAdapter } from './infrastructure/adapters/local-document-storage.adapter.js';
import { SyncacademiaModule } from './syncacademia.module.js';

interface MockPeriodRecord {
  id: string;
  externalId: string;
  name: string;
  status: 'PLANNED' | 'ACTIVE' | 'CLOSED' | 'ARCHIVED';
}

interface MockOperationRecord {
  id: string;
  sourceId: string;
  ownerId: string;
  periodId: string;
  operationType: 'SCHEDULE_IMPORT';
  status: 'QUEUED' | 'PROCESSING' | 'SUCCEEDED' | 'FAILED';
  purpose: string | null;
  declaredFormat: string | null;
  idempotencyKey: string | null;
  requestId: string | null;
  metadata: unknown;
  source: {
    id: string;
    sourceType: 'PDF';
    documentId: string | null;
    uploadedBy: string | null;
    checksum: string | null;
    metadata: unknown;
  };
  owner: {
    id: string;
    externalId: string;
    displayName: string | null;
  };
}

function createPrismaMock() {
  const periods = new Map<string, MockPeriodRecord>([
    [
      '2026-1',
      {
        id: '00000000-0000-4000-8000-000000000501',
        externalId: 'period-2026-1',
        name: '2026-1',
        status: 'ACTIVE',
      },
    ],
    [
      '2025-2',
      {
        id: '00000000-0000-4000-8000-000000000502',
        externalId: 'period-2025-2',
        name: '2025-2',
        status: 'CLOSED',
      },
    ],
  ]);

  const owners = new Map<
    string,
    { id: string; externalId: string; displayName: string | null }
  >();
  const sources: MockOperationRecord['source'][] = [];
  const operations: MockOperationRecord[] = [];
  let seq = 1;

  const prismaMock = {
    academicPeriod: {
      findFirst: vi.fn(
        async ({ where }: { where: { OR: Array<Record<string, string>> } }) => {
          for (const clause of where.OR) {
            for (const period of periods.values()) {
              if (
                (clause.externalId && period.externalId === clause.externalId) ||
                (clause.name && period.name === clause.name) ||
                (clause.id && period.id === clause.id)
              ) {
                return period;
              }
            }
          }
          return null;
        },
      ),
    },
    importOperation: {
      findUnique: vi.fn(
        async ({ where }: { where: { idempotencyKey?: string } }) => {
          if (!where.idempotencyKey) {
            return null;
          }
          return (
            operations.find(
              (op) => op.idempotencyKey === where.idempotencyKey,
            ) ?? null
          );
        },
      ),
    },
    $transaction: vi.fn(
      async <T>(callback: (tx: Record<string, unknown>) => Promise<T>) => {
        const tx = {
          academicOwner: {
            upsert: vi.fn(
              async ({
                where,
                create,
              }: {
                where: { externalId: string };
                create: { externalId: string; displayName: string | null };
              }) => {
                const existing = owners.get(where.externalId);
                if (existing) {
                  return existing;
                }
                const created = {
                  id: `00000000-0000-4000-8000-${String(seq++).padStart(12, '0')}`,
                  externalId: create.externalId,
                  displayName: create.displayName,
                };
                owners.set(where.externalId, created);
                return created;
              },
            ),
          },
          academicSource: {
            create: vi.fn(
              async ({
                data,
              }: {
                data: Omit<MockOperationRecord['source'], 'id'>;
              }) => {
                const created = {
                  id: `00000000-0000-4000-8000-${String(seq++).padStart(12, '0')}`,
                  ...data,
                };
                sources.push(created);
                return created;
              },
            ),
          },
          importOperation: {
            create: vi.fn(
              async ({
                data,
              }: {
                data: {
                  sourceId: string;
                  ownerId: string;
                  periodId: string;
                  operationType: 'SCHEDULE_IMPORT';
                  status: 'QUEUED';
                  purpose: string | null;
                  declaredFormat: string | null;
                  idempotencyKey: string | null;
                  requestId: string | null;
                  metadata: unknown;
                };
              }) => {
                const source = sources.find((s) => s.id === data.sourceId)!;
                const owner = [...owners.values()].find(
                  (o) => o.id === data.ownerId,
                )!;
                const created: MockOperationRecord = {
                  id: `00000000-0000-4000-8000-${String(seq++).padStart(12, '0')}`,
                  ...data,
                  source,
                  owner,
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
    _state: { periods, owners, sources, operations },
  };

  return prismaMock;
}

describe('SyncAcademia Schedule Import Reception (SA-04)', () => {
  let app: INestApplication<App>;
  let prismaMock: ReturnType<typeof createPrismaMock>;
  let storageAdapter: LocalDocumentStorageAdapter;

  beforeEach(async () => {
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
    await app.close();
  });

  it('should accept an authorized PDF schedule reference and queue it without extracting when request is valid', async () => {
    const response = await request(app.getHttpServer())
      .post('/api/v1/syncacademia/importaciones/horario')
      .set('Authorization', 'Bearer local-student-001')
      .set('X-Request-Id', 'req-sa04-valid-001')
      .send({
        documentId: 'doc-horario-2026-01',
        periodId: '2026-1',
        purpose: 'academic_schedule_import',
        declaredFormat: 'application/pdf',
        metadata: { originalFileName: 'mi-horario-2026-1.pdf' },
      })
      .expect(202);

    expect(response.body.data).toMatchObject({
      status: 'queued',
    });
    expect(typeof response.body.data.operationId).toBe('string');
    expect(response.body.data.statusUrl).toBe(
      `/api/v1/syncacademia/operaciones/${response.body.data.operationId}`,
    );
    expect(response.body.meta).toMatchObject({
      requestId: 'req-sa04-valid-001',
      completeness: 'complete',
      missingFields: [],
    });
    expect(response.body.meta.warnings).toEqual([
      expect.stringContaining('local_double'),
      expect.stringContaining('UNVERIFIED_SOURCE'),
    ]);

    expect(prismaMock._state.sources).toHaveLength(1);
    expect(prismaMock._state.sources[0]).toMatchObject({
      sourceType: 'PDF',
      documentId: 'doc-horario-2026-01',
      uploadedBy: 'fixture-student-001',
      checksum: 'synthetic-sha256-doc-horario-2026-01',
      metadata: {
        origin: 'student_pdf_reference',
        storageMode: 'local_double',
        authMode: 'local_double',
        purpose: 'academic_schedule_import',
        declaredFormat: 'application/pdf',
        actualMimeType: 'application/pdf',
        fileName: 'horario-2026-1.pdf',
        sizeBytes: 124_580,
        pageCount: 2,
        declaredMetadata: { originalFileName: 'mi-horario-2026-1.pdf' },
      },
    });

    expect(prismaMock._state.operations).toHaveLength(1);
    expect(prismaMock._state.operations[0]).toMatchObject({
      operationType: 'SCHEDULE_IMPORT',
      status: 'QUEUED',
      purpose: 'academic_schedule_import',
      declaredFormat: 'application/pdf',
      requestId: 'req-sa04-valid-001',
      metadata: {
        storageMode: 'local_double',
        extractionStarted: false,
      },
    });
  });

  it('should reject with 401 without touching storage or DB when request is unauthenticated', async () => {
    const storageSpy = vi.spyOn(storageAdapter, 'getDocumentDescriptor');

    const response = await request(app.getHttpServer())
      .post('/api/v1/syncacademia/importaciones/horario')
      .send({
        documentId: 'doc-horario-2026-01',
        periodId: '2026-1',
        purpose: 'academic_schedule_import',
        declaredFormat: 'application/pdf',
      })
      .expect(401);

    expect(response.headers['content-type']).toContain(
      'application/problem+json',
    );
    expect(response.body).toMatchObject({
      status: 401,
      code: 'AUTHENTICATION_REQUIRED',
    });
    expect(storageSpy).not.toHaveBeenCalled();
    expect(prismaMock.$transaction).not.toHaveBeenCalled();
  });

  it('should reject with 403 when actor lacks syncacademia:write scope', async () => {
    const storageSpy = vi.spyOn(storageAdapter, 'getDocumentDescriptor');

    const response = await request(app.getHttpServer())
      .post('/api/v1/syncacademia/importaciones/horario')
      .set('Authorization', 'Bearer local-readonly-001')
      .send({
        documentId: 'doc-horario-2026-01',
        periodId: '2026-1',
        purpose: 'academic_schedule_import',
        declaredFormat: 'application/pdf',
      })
      .expect(403);

    expect(response.body).toMatchObject({
      status: 403,
      code: 'ACCESS_DENIED',
    });
    expect(storageSpy).not.toHaveBeenCalled();
    expect(prismaMock.$transaction).not.toHaveBeenCalled();
  });

  it('should reject with 403 and start no processing when document belongs to another user', async () => {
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
      code: 'ACCESS_DENIED',
    });
    expect(prismaMock.$transaction).not.toHaveBeenCalled();
    expect(prismaMock._state.operations).toHaveLength(0);
  });

  it('should reject with 403 when document is not authorized for academic_schedule_import', async () => {
    const response = await request(app.getHttpServer())
      .post('/api/v1/syncacademia/importaciones/horario')
      .set('Authorization', 'Bearer local-student-001')
      .send({
        documentId: 'doc-horario-finalidad-restringida',
        periodId: '2026-1',
        purpose: 'academic_schedule_import',
        declaredFormat: 'application/pdf',
      })
      .expect(403);

    expect(response.body).toMatchObject({
      status: 403,
      code: 'ACCESS_DENIED',
    });
    expect(prismaMock.$transaction).not.toHaveBeenCalled();
  });

  it('should reject with 404 when document reference does not exist', async () => {
    const response = await request(app.getHttpServer())
      .post('/api/v1/syncacademia/importaciones/horario')
      .set('Authorization', 'Bearer local-student-001')
      .send({
        documentId: 'doc-inexistente-999',
        periodId: '2026-1',
        purpose: 'academic_schedule_import',
        declaredFormat: 'application/pdf',
      })
      .expect(404);

    expect(response.body).toMatchObject({
      status: 404,
      code: 'RESOURCE_NOT_FOUND',
    });
    expect(prismaMock.$transaction).not.toHaveBeenCalled();
  });

  it('should reject with 404 when academic period does not exist', async () => {
    const response = await request(app.getHttpServer())
      .post('/api/v1/syncacademia/importaciones/horario')
      .set('Authorization', 'Bearer local-student-001')
      .send({
        documentId: 'doc-horario-2026-01',
        periodId: '2099-9',
        purpose: 'academic_schedule_import',
        declaredFormat: 'application/pdf',
      })
      .expect(404);

    expect(response.body).toMatchObject({
      status: 404,
      code: 'RESOURCE_NOT_FOUND',
    });
    expect(prismaMock.$transaction).not.toHaveBeenCalled();
  });

  it.each([
    'https://evil.example.com/schedule.pdf',
    'http://127.0.0.1:9000/schedule.pdf',
    'ftp://files.example.com/horario.pdf',
    'file:///etc/passwd',
    'data:application/pdf;base64,JVBERi0=',
    '../secret/horario.pdf',
  ])(
    'should reject with 400 before touching storage or DB when documentId is unsafe URL or path "%s"',
    async (unsafeReference) => {
      const storageSpy = vi.spyOn(storageAdapter, 'getDocumentDescriptor');

      const response = await request(app.getHttpServer())
        .post('/api/v1/syncacademia/importaciones/horario')
        .set('Authorization', 'Bearer local-student-001')
        .send({
          documentId: unsafeReference,
          periodId: '2026-1',
          purpose: 'academic_schedule_import',
          declaredFormat: 'application/pdf',
        })
        .expect(400);

      expect(response.body).toMatchObject({
        status: 400,
        code: 'BAD_REQUEST',
      });
      expect(storageSpy).not.toHaveBeenCalled();
      expect(prismaMock.$transaction).not.toHaveBeenCalled();
    },
  );

  it('should reject with 400 when request body contains model-chosen studentId', async () => {
    const storageSpy = vi.spyOn(storageAdapter, 'getDocumentDescriptor');

    const response = await request(app.getHttpServer())
      .post('/api/v1/syncacademia/importaciones/horario')
      .set('Authorization', 'Bearer local-student-001')
      .send({
        documentId: 'doc-horario-2026-01',
        periodId: '2026-1',
        purpose: 'academic_schedule_import',
        declaredFormat: 'application/pdf',
        studentId: 'fixture-student-002',
      })
      .expect(400);

    expect(response.body).toMatchObject({
      status: 400,
      code: 'BAD_REQUEST',
    });
    expect(storageSpy).not.toHaveBeenCalled();
    expect(prismaMock.$transaction).not.toHaveBeenCalled();
  });

  it('should reject with 422 when import purpose is invalid', async () => {
    const response = await request(app.getHttpServer())
      .post('/api/v1/syncacademia/importaciones/horario')
      .set('Authorization', 'Bearer local-student-001')
      .send({
        documentId: 'doc-horario-2026-01',
        periodId: '2026-1',
        purpose: 'grades_export',
        declaredFormat: 'application/pdf',
      })
      .expect(422);

    expect(response.body).toMatchObject({
      status: 422,
      code: 'INVALID_OR_INSUFFICIENT_INPUT',
    });
    expect(prismaMock.$transaction).not.toHaveBeenCalled();
  });

  it('should reject with 422 when academic period is closed or mismatches document period', async () => {
    storageAdapter.registerDocument({
      documentId: 'doc-horario-closed-period',
      ownerExternalId: 'fixture-student-001',
      allowedPurposes: ['academic_schedule_import'],
      periodId: '2025-2',
      mimeType: 'application/pdf',
      fileName: 'horario-2025-2.pdf',
      sizeBytes: 50_000,
      checksumSha256: 'synthetic-sha256-closed',
      storageMode: 'local_double',
      uploadedAt: '2026-12-12T10:00:00.000Z',
    });

    const closedResponse = await request(app.getHttpServer())
      .post('/api/v1/syncacademia/importaciones/horario')
      .set('Authorization', 'Bearer local-student-001')
      .send({
        documentId: 'doc-horario-closed-period',
        periodId: '2025-2',
        purpose: 'academic_schedule_import',
        declaredFormat: 'application/pdf',
      })
      .expect(422);

    expect(closedResponse.body).toMatchObject({
      status: 422,
      code: 'INVALID_OR_INSUFFICIENT_INPUT',
    });

    const mismatchResponse = await request(app.getHttpServer())
      .post('/api/v1/syncacademia/importaciones/horario')
      .set('Authorization', 'Bearer local-student-001')
      .send({
        documentId: 'doc-horario-closed-period',
        periodId: '2026-1',
        purpose: 'academic_schedule_import',
        declaredFormat: 'application/pdf',
      })
      .expect(422);

    expect(mismatchResponse.body).toMatchObject({
      status: 422,
      code: 'INVALID_OR_INSUFFICIENT_INPUT',
    });
    expect(prismaMock.$transaction).not.toHaveBeenCalled();
  });

  it('should reject with 415 when declared format or stored document is not PDF', async () => {
    const declaredResponse = await request(app.getHttpServer())
      .post('/api/v1/syncacademia/importaciones/horario')
      .set('Authorization', 'Bearer local-student-001')
      .send({
        documentId: 'doc-horario-2026-01',
        periodId: '2026-1',
        purpose: 'academic_schedule_import',
        declaredFormat:
          'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      })
      .expect(415);

    expect(declaredResponse.body).toMatchObject({
      status: 415,
      code: 'UNSUPPORTED_FORMAT',
    });

    const storedResponse = await request(app.getHttpServer())
      .post('/api/v1/syncacademia/importaciones/horario')
      .set('Authorization', 'Bearer local-student-001')
      .send({
        documentId: 'doc-horario-formato-invalido',
        periodId: '2026-1',
        purpose: 'academic_schedule_import',
        declaredFormat: 'application/pdf',
      })
      .expect(415);

    expect(storedResponse.body).toMatchObject({
      status: 415,
      code: 'UNSUPPORTED_FORMAT',
    });
    expect(prismaMock.$transaction).not.toHaveBeenCalled();
  });

  it('should reject with 413 when PDF document exceeds 20 MiB', async () => {
    const response = await request(app.getHttpServer())
      .post('/api/v1/syncacademia/importaciones/horario')
      .set('Authorization', 'Bearer local-student-001')
      .send({
        documentId: 'doc-horario-excede-tamano',
        periodId: '2026-1',
        purpose: 'academic_schedule_import',
        declaredFormat: 'application/pdf',
      })
      .expect(413);

    expect(response.body).toMatchObject({
      status: 413,
      code: 'FILE_TOO_LARGE',
    });
    expect(prismaMock.$transaction).not.toHaveBeenCalled();
  });

  it('should deduplicate identical replays and reject conflicts with 409 when optional Idempotency-Key is sent', async () => {
    const first = await request(app.getHttpServer())
      .post('/api/v1/syncacademia/importaciones/horario')
      .set('Authorization', 'Bearer local-student-001')
      .set('Idempotency-Key', 'idem-sa04-001')
      .send({
        documentId: 'doc-horario-2026-01',
        periodId: '2026-1',
        purpose: 'academic_schedule_import',
        declaredFormat: 'application/pdf',
      })
      .expect(202);

    const replay = await request(app.getHttpServer())
      .post('/api/v1/syncacademia/importaciones/horario')
      .set('Authorization', 'Bearer local-student-001')
      .set('Idempotency-Key', 'idem-sa04-001')
      .send({
        documentId: 'doc-horario-2026-01',
        periodId: '2026-1',
        purpose: 'academic_schedule_import',
        declaredFormat: 'application/pdf',
      })
      .expect(202);

    expect(replay.body.data.operationId).toBe(first.body.data.operationId);
    expect(prismaMock._state.operations).toHaveLength(1);

    storageAdapter.registerDocument({
      documentId: 'doc-horario-2026-02',
      ownerExternalId: 'fixture-student-001',
      allowedPurposes: ['academic_schedule_import'],
      periodId: '2026-1',
      mimeType: 'application/pdf',
      fileName: 'horario-2026-1-v2.pdf',
      sizeBytes: 64_000,
      checksumSha256: 'synthetic-sha256-v2',
      storageMode: 'local_double',
      uploadedAt: '2026-12-12T10:30:00.000Z',
    });

    const conflict = await request(app.getHttpServer())
      .post('/api/v1/syncacademia/importaciones/horario')
      .set('Authorization', 'Bearer local-student-001')
      .set('Idempotency-Key', 'idem-sa04-001')
      .send({
        documentId: 'doc-horario-2026-02',
        periodId: '2026-1',
        purpose: 'academic_schedule_import',
        declaredFormat: 'application/pdf',
      })
      .expect(409);

    expect(conflict.body).toMatchObject({
      status: 409,
      code: 'VERSION_OR_IDEMPOTENCY_CONFLICT',
    });
    expect(prismaMock._state.operations).toHaveLength(1);
  });
});
