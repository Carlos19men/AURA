import http from 'node:http';
import { randomUUID } from 'node:crypto';
import { Test } from '@nestjs/testing';
import {
  MaterialStatus,
  OperationStatus,
  OperationType,
  Prisma,
} from '@prisma/client';
import request from 'supertest';
import { PrismaService } from './infrastructure/prisma.service.js';
import { SyncnotesModule } from './syncnotes.module.js';
import {
  SYNCNOTES_IMPORT_JOB_EXECUTOR,
  SyncnotesImportJobContext,
  SyncnotesImportJobExecutor,
  SyncnotesImportWorker,
  SyncnotesProcessingError,
  defaultExecuteImportJob,
} from './infrastructure/import-worker.service.js';

interface StoredOwner {
  id: string;
  externalId: string;
}

interface StoredSource {
  id: string;
  materialId: string;
  sourceType: 'UPLOAD' | 'EXTERNAL_REFERENCE';
  reference: string | null;
  label: string | null;
  metadata: Prisma.JsonValue | null;
  createdAt: Date;
}

interface StoredMaterial {
  id: string;
  ownerId: string;
  subjectId: string;
  periodId: string;
  title: string;
  visibility: 'PRIVATE' | 'SHARED';
  status: MaterialStatus;
  retentionUntil: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

interface StoredPermission {
  id: string;
  materialId: string;
  granteeId: string;
  audience: 'USER';
  role: 'VIEWER';
}

interface StoredOperation {
  id: string;
  materialId: string;
  operationType: OperationType;
  status: OperationStatus;
  errorCode: string | null;
  errorMessage: string | null;
  retentionUntil: Date | null;
  createdAt: Date;
  startedAt: Date | null;
  completedAt: Date | null;
}

function createInMemoryPrismaDouble() {
  const owners = new Map<string, StoredOwner>();
  const materials = new Map<string, StoredMaterial>();
  const sources = new Map<string, StoredSource>();
  const operations = new Map<string, StoredOperation>();
  const permissions = new Map<string, StoredPermission>();

  const seedOwner = (externalId = `owner-${randomUUID()}`): StoredOwner => {
    const owner: StoredOwner = { id: randomUUID(), externalId };
    owners.set(owner.id, owner);
    return owner;
  };

  const prisma = {
    owner: {
      findUnique: async ({
        where,
      }: {
        where: { id?: string; externalId?: string };
      }) => {
        if (where.id) {
          return owners.get(where.id) ?? null;
        }
        if (where.externalId) {
          for (const owner of owners.values()) {
            if (owner.externalId === where.externalId) {
              return owner;
            }
          }
        }
        return null;
      },
    },
    source: {
      findFirst: async ({ where }: { where: { reference?: string } }) => {
        for (const source of sources.values()) {
          if (source.reference === where.reference) {
            const material = materials.get(source.materialId);
            return material
              ? { ...source, material: { ownerId: material.ownerId } }
              : null;
          }
        }
        return null;
      },
    },
    studyMaterial: {
      create: async ({
        data,
      }: {
        data: {
          ownerId: string;
          subjectId: string;
          periodId: string;
          title: string;
          visibility: 'PRIVATE' | 'SHARED';
          sources: {
            create: {
              sourceType: 'UPLOAD' | 'EXTERNAL_REFERENCE';
              reference?: string | null;
              label?: string | null;
              metadata?: Prisma.JsonValue | null;
            };
          };
          operations: {
            create: {
              operationType: OperationType;
              status: OperationStatus;
              retentionUntil?: Date | null;
            };
          };
        };
      }) => {
        const materialId = randomUUID();
        const now = new Date();
        const material: StoredMaterial = {
          id: materialId,
          ownerId: data.ownerId,
          subjectId: data.subjectId,
          periodId: data.periodId,
          title: data.title,
          visibility: data.visibility,
          status: 'ACTIVE',
          retentionUntil: null,
          createdAt: now,
          updatedAt: now,
        };
        materials.set(materialId, material);

        const source: StoredSource = {
          id: randomUUID(),
          materialId,
          sourceType: data.sources.create.sourceType,
          reference: data.sources.create.reference ?? null,
          label: data.sources.create.label ?? null,
          metadata: data.sources.create.metadata ?? null,
          createdAt: new Date(),
        };
        sources.set(source.id, source);

        const operation: StoredOperation = {
          id: randomUUID(),
          materialId,
          operationType: data.operations.create.operationType,
          status: data.operations.create.status,
          errorCode: null,
          errorMessage: null,
          retentionUntil: data.operations.create.retentionUntil ?? null,
          createdAt: new Date(),
          startedAt: null,
          completedAt: null,
        };
        operations.set(operation.id, operation);

        return {
          ...material,
          operations: [{ ...operation }],
        };
      },
    },
    processingOperation: {
      updateMany: async ({
        where,
        data,
      }: {
        where: {
          id: string;
          status?: OperationStatus | { in: OperationStatus[] };
        };
        data: Partial<StoredOperation>;
      }) => {
        const op = operations.get(where.id);
        if (!op) {
          return { count: 0 };
        }
        if (typeof where.status === 'string' && op.status !== where.status) {
          return { count: 0 };
        }
        if (
          typeof where.status === 'object' &&
          where.status !== null &&
          !where.status.in.includes(op.status)
        ) {
          return { count: 0 };
        }

        Object.assign(op, data);
        return { count: 1 };
      },
      findUnique: async ({ where }: { where: { id: string } }) => {
        const op = operations.get(where.id);
        if (!op) {
          return null;
        }
        const material = materials.get(op.materialId);
        if (!material) {
          return null;
        }
        const owner = owners.get(material.ownerId)!;
        const materialSources = [...sources.values()]
          .filter((source) => source.materialId === material.id)
          .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());

        const materialPermissions = [...permissions.values()].filter(
          (permission) => permission.materialId === material.id,
        );

        return {
          ...op,
          material: {
            ...material,
            owner: { ...owner, displayName: null },
            sources: materialSources.map((source) => ({ ...source })),
            permissions: materialPermissions.map((permission) => ({
              ...permission,
            })),
          },
        };
      },
    },
  };

  return { prisma, seedOwner, operations, materials };
}

function createDeferred<T = void>() {
  let resolve!: (value: T | PromiseLike<T>) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function makeImportPayload(ownerId: string, documentId = `doc-${randomUUID()}`) {
  return {
    documentId,
    ownerId,
    subjectId: 'subject-calculo-1',
    periodId: 'period-2026-1',
    purpose: 'study',
    fileName: 'apuntes-sn06.pdf',
    fileSize: 4096,
    mediaType: 'application/pdf',
    extension: '.pdf',
    metadata: { title: 'Apuntes SN-06' },
  };
}

describe('SyncNotes async import HTTP workflow (SN-06)', () => {
  it('should return 202 with statusUrl and transition queued -> processing -> succeeded when import runs asynchronously', async () => {
    const store = createInMemoryPrismaDouble();
    const owner = store.seedOwner('owner-async-success');
    const started = createDeferred<void>();
    const release = createDeferred<void>();

    const controlledExecutor: SyncnotesImportJobExecutor = {
      execute: async (context: SyncnotesImportJobContext) => {
        started.resolve();
        await release.promise;
        await defaultExecuteImportJob(context);
      },
    };

    const moduleFixture = await Test.createTestingModule({
      imports: [SyncnotesModule],
    })
      .overrideProvider(PrismaService)
      .useValue(store.prisma)
      .overrideProvider(SYNCNOTES_IMPORT_JOB_EXECUTOR)
      .useValue(controlledExecutor)
      .compile();

    const app = moduleFixture.createNestApplication();
    await app.init();
    const worker = moduleFixture.get(SyncnotesImportWorker);

    try {
      const accepted = await request(app.getHttpServer())
        .post('/api/v1/syncnotes/materials/import')
        .send(makeImportPayload(owner.id))
        .expect(202);

      expect(accepted.body.data).toMatchObject({
        status: 'queued',
        statusUrl: `/api/v1/syncnotes/operations/${accepted.body.data.operationId}`,
      });
      expect(accepted.body.data.operationId).toEqual(expect.any(String));
      expect(accepted.body.data.materialId).toEqual(expect.any(String));
      expect(accepted.body.data.expiresAt).toEqual(expect.any(String));

      // Wait until the worker enters PROCESSING outside the HTTP request
      await started.promise;

      const processingResponse = await request(app.getHttpServer())
        .get(accepted.body.data.statusUrl)
        .set('x-owner-id', owner.id)
        .expect(200);

      expect(processingResponse.body.data).toMatchObject({
        operationId: accepted.body.data.operationId,
        status: 'processing',
        statusUrl: accepted.body.data.statusUrl,
        materialId: accepted.body.data.materialId,
        completedAt: null,
        resultRefs: [],
        error: null,
      });
      expect(processingResponse.body.data.startedAt).toEqual(expect.any(String));
      expect(processingResponse.body.data.expiresAt).toBe(accepted.body.data.expiresAt);

      release.resolve();
      await worker.waitForOperation(accepted.body.data.operationId);

      const succeededResponse = await request(app.getHttpServer())
        .get(accepted.body.data.statusUrl)
        .set('x-owner-id', owner.id)
        .expect(200);

      expect(succeededResponse.body.data).toMatchObject({
        operationId: accepted.body.data.operationId,
        status: 'succeeded',
        statusUrl: accepted.body.data.statusUrl,
        materialId: accepted.body.data.materialId,
        expiresAt: accepted.body.data.expiresAt,
        resultRefs: [
          {
            kind: 'material',
            resourceId: accepted.body.data.materialId,
            url: `/api/v1/syncnotes/materials/${accepted.body.data.materialId}`,
          },
        ],
        error: null,
      });
      expect(succeededResponse.body.data.completedAt).toEqual(expect.any(String));
    } finally {
      release.resolve();
      await app.close();
    }
  });

  it('should report queued state and enforce 401/403/404 errors when checking operation status', async () => {
    const store = createInMemoryPrismaDouble();
    const owner = store.seedOwner('owner-queued');
    const otherOwner = store.seedOwner('owner-other');

    const created = await store.prisma.studyMaterial.create({
      data: {
        ownerId: owner.id,
        subjectId: 'subject-calculo-1',
        periodId: 'period-2026-1',
        title: 'Queued material',
        visibility: 'PRIVATE',
        sources: {
          create: {
            sourceType: 'EXTERNAL_REFERENCE',
            reference: 'doc-queued-01',
            label: 'pdf',
            metadata: {
              purpose: 'study',
              fileName: 'queued.pdf',
              fileSize: 2048,
              format: 'pdf',
            },
          },
        },
        operations: {
          create: {
            operationType: 'INGEST',
            status: 'QUEUED',
            retentionUntil: new Date('2026-12-19T10:00:00.000Z'),
          },
        },
      },
    });
    const operationId = created.operations[0]!.id;

    const moduleFixture = await Test.createTestingModule({
      imports: [SyncnotesModule],
    })
      .overrideProvider(PrismaService)
      .useValue(store.prisma)
      .compile();

    const app = moduleFixture.createNestApplication();
    await app.init();

    try {
      const queuedResponse = await request(app.getHttpServer())
        .get(`/api/v1/syncnotes/operations/${operationId}`)
        .query({ ownerId: owner.externalId })
        .expect(200);

      expect(queuedResponse.body.data).toMatchObject({
        operationId,
        status: 'queued',
        startedAt: null,
        completedAt: null,
        resultRefs: [],
        error: null,
        expiresAt: '2026-12-19T10:00:00.000Z',
      });

      await request(app.getHttpServer())
        .get(`/api/v1/syncnotes/operations/${operationId}`)
        .query({ ownerId: otherOwner.id })
        .expect(403)
        .expect((res) => {
          expect(res.body.code).toBe('OPERATION_NOT_AUTHORIZED');
        });

      await request(app.getHttpServer())
        .get(`/api/v1/syncnotes/operations/${operationId}`)
        .set('x-owner-id', otherOwner.externalId)
        .expect(403)
        .expect((res) => {
          expect(res.body.code).toBe('OPERATION_NOT_AUTHORIZED');
        });

      await request(app.getHttpServer())
        .get(`/api/v1/syncnotes/operations/${operationId}`)
        .query({ ownerId: owner.id })
        .set('x-owner-id', otherOwner.id)
        .expect(403)
        .expect((res) => {
          expect(res.body.code).toBe('OPERATION_NOT_AUTHORIZED');
        });

      await request(app.getHttpServer())
        .get(`/api/v1/syncnotes/operations/${operationId}`)
        .expect(401)
        .expect((res) => {
          expect(res.body.code).toBe('AUTHENTICATION_REQUIRED');
        });

      await request(app.getHttpServer())
        .get(`/api/v1/syncnotes/operations/${operationId}`)
        .set('x-syncnotes-scope', 'syncnotes:read')
        .expect(401)
        .expect((res) => {
          expect(res.body.code).toBe('AUTHENTICATION_REQUIRED');
        });

      await request(app.getHttpServer())
        .get('/api/v1/syncnotes/operations/nonexistent-id')
        .set('x-owner-id', owner.id)
        .expect(404)
        .expect((res) => {
          expect(res.body.code).toBe('OPERATION_NOT_FOUND');
        });

      await request(app.getHttpServer())
        .get(`/api/v1/syncnotes/operations/${randomUUID()}`)
        .set('x-owner-id', owner.id)
        .expect(404)
        .expect((res) => {
          expect(res.body.code).toBe('OPERATION_NOT_FOUND');
        });
    } finally {
      await app.close();
    }
  });

  it('should transition to failed and never report succeeded when executor throws', async () => {
    const store = createInMemoryPrismaDouble();
    const owner = store.seedOwner('owner-async-fail');

    const failingExecutor: SyncnotesImportJobExecutor = {
      execute: async () => {
        throw new SyncnotesProcessingError(
          'INGEST_PIPELINE_FAILED',
          'Simulated async import error',
        );
      },
    };

    const moduleFixture = await Test.createTestingModule({
      imports: [SyncnotesModule],
    })
      .overrideProvider(PrismaService)
      .useValue(store.prisma)
      .overrideProvider(SYNCNOTES_IMPORT_JOB_EXECUTOR)
      .useValue(failingExecutor)
      .compile();

    const app = moduleFixture.createNestApplication();
    await app.init();
    const worker = moduleFixture.get(SyncnotesImportWorker);

    try {
      const accepted = await request(app.getHttpServer())
        .post('/api/v1/syncnotes/materials/import')
        .send(makeImportPayload(owner.id))
        .expect(202);

      await worker.waitForOperation(accepted.body.data.operationId);

      const failedResponse = await request(app.getHttpServer())
        .get(accepted.body.data.statusUrl)
        .set('x-owner-id', owner.id)
        .expect(200);

      expect(failedResponse.body.data).toMatchObject({
        operationId: accepted.body.data.operationId,
        status: 'failed',
        resultRefs: [],
        error: {
          code: 'INGEST_PIPELINE_FAILED',
          message: 'Simulated async import error',
        },
      });
      expect(failedResponse.body.data.status).not.toBe('succeeded');
      expect(failedResponse.body.data.completedAt).toEqual(expect.any(String));
    } finally {
      await app.close();
    }
  });

  it('should recover operation state on a new connection when original client disconnects', async () => {
    const store = createInMemoryPrismaDouble();
    const owner = store.seedOwner('owner-disconnect');
    const started = createDeferred<void>();
    const release = createDeferred<void>();

    const controlledExecutor: SyncnotesImportJobExecutor = {
      execute: async (context) => {
        started.resolve();
        await release.promise;
        await defaultExecuteImportJob(context);
      },
    };

    const moduleFixture = await Test.createTestingModule({
      imports: [SyncnotesModule],
    })
      .overrideProvider(PrismaService)
      .useValue(store.prisma)
      .overrideProvider(SYNCNOTES_IMPORT_JOB_EXECUTOR)
      .useValue(controlledExecutor)
      .compile();

    const app = moduleFixture.createNestApplication();
    await app.listen(0);
    const worker = moduleFixture.get(SyncnotesImportWorker);

    try {
      const address = app.getHttpServer().address();
      if (!address || typeof address === 'string') {
        throw new Error('Expected TCP address for ephemeral test server');
      }

      const payload = JSON.stringify(makeImportPayload(owner.id));
      const initialAgent = new http.Agent({ keepAlive: true });

      const accepted = await new Promise<{
        statusCode: number;
        body: {
          operationId: string;
          statusUrl: string;
          materialId: string;
          status: string;
        };
      }>((resolve, reject) => {
        const req = http.request(
          {
            hostname: '127.0.0.1',
            port: address.port,
            path: '/api/v1/syncnotes/materials/import',
            method: 'POST',
            agent: initialAgent,
            headers: {
              'content-type': 'application/json',
              'content-length': Buffer.byteLength(payload),
            },
          },
          (res) => {
            let raw = '';
            res.setEncoding('utf8');
            res.on('data', (chunk) => {
              raw += chunk;
            });
            res.on('end', () => {
              resolve({
                statusCode: res.statusCode ?? 0,
                body: JSON.parse(raw),
              });
            });
          },
        );
        req.on('error', reject);
        req.write(payload);
        req.end();
      });

      expect(accepted.statusCode).toBe(202);
      expect(accepted.body.data.status).toBe('queued');

      // Disconnect the original client while background work is still running
      await started.promise;
      initialAgent.destroy();

      // Background worker completes independently of the disconnected request
      release.resolve();
      await worker.waitForOperation(accepted.body.data.operationId);

      // Reconnect with a completely new HTTP request and recover final state
      const recovered = await request(app.getHttpServer())
        .get(accepted.body.data.statusUrl)
        .set('x-owner-id', owner.id)
        .expect(200);

      expect(recovered.body.data).toMatchObject({
        operationId: accepted.body.data.operationId,
        status: 'succeeded',
        resultRefs: [
          {
            kind: 'material',
            resourceId: accepted.body.data.materialId,
            url: `/api/v1/syncnotes/materials/${accepted.body.data.materialId}`,
          },
        ],
        error: null,
      });
    } finally {
      release.resolve();
      await app.close();
    }
  });
});

const databaseSuite = process.env.DATABASE_URL ? describe : describe.skip;

databaseSuite('SyncNotes async operations PostgreSQL integration (SN-06)', () => {
  it('should persist succeeded state and recover it from a fresh app instance when client disconnects', async () => {
    const moduleA = await Test.createTestingModule({
      imports: [SyncnotesModule],
    })
      .overrideProvider(SYNCNOTES_IMPORT_JOB_EXECUTOR)
      .useValue({ execute: defaultExecuteImportJob })
      .compile();
    const appA = moduleA.createNestApplication();
    await appA.init();

    const prismaA = moduleA.get(PrismaService);
    const workerA = moduleA.get(SyncnotesImportWorker);

    let operationId: string;
    let statusUrl: string;
    let materialId: string;
    let expiresAt: string;
    let ownerId: string;

    try {
      const owner = await prismaA.owner.create({
        data: { externalId: `sn06-recovery-${randomUUID()}` },
      });
      ownerId = owner.id;

      const accepted = await request(appA.getHttpServer())
        .post('/api/v1/syncnotes/materials/import')
        .send(makeImportPayload(owner.id))
        .expect(202);

      operationId = accepted.body.data.operationId;
      statusUrl = accepted.body.data.statusUrl;
      materialId = accepted.body.data.materialId;
      expiresAt = accepted.body.data.expiresAt;

      await workerA.waitForOperation(operationId);
    } finally {
      await appA.close();
    }

    // Boot a brand-new NestJS app instance to verify state recovery from PostgreSQL
    const moduleB = await Test.createTestingModule({
      imports: [SyncnotesModule],
    }).compile();
    const appB = moduleB.createNestApplication();
    await appB.init();

    try {
      const recovered = await request(appB.getHttpServer())
        .get(statusUrl)
        .query({ ownerId })
        .expect(200);

      expect(recovered.body.data).toMatchObject({
        operationId,
        status: 'succeeded',
        statusUrl,
        materialId,
        expiresAt,
        resultRefs: [
          {
            kind: 'material',
            resourceId: materialId,
            url: `/api/v1/syncnotes/materials/${materialId}`,
          },
        ],
        error: null,
      });
      expect(recovered.body.data.startedAt).toEqual(expect.any(String));
      expect(recovered.body.data.completedAt).toEqual(expect.any(String));
    } finally {
      await appB.close();
    }
    },
    15_000,
  );

  it('should persist failed state in PostgreSQL and never report succeeded when executor fails', async () => {
    const failingExecutor: SyncnotesImportJobExecutor = {
      execute: async () => {
        throw new SyncnotesProcessingError(
          'PERSISTED_FAILURE',
          'Database-backed failure test',
        );
      },
    };

    const moduleFixture = await Test.createTestingModule({
      imports: [SyncnotesModule],
    })
      .overrideProvider(SYNCNOTES_IMPORT_JOB_EXECUTOR)
      .useValue(failingExecutor)
      .compile();

    const app = moduleFixture.createNestApplication();
    await app.init();
    const prisma = moduleFixture.get(PrismaService);
    const worker = moduleFixture.get(SyncnotesImportWorker);

    try {
      const owner = await prisma.owner.create({
        data: { externalId: `sn06-failure-${randomUUID()}` },
      });

      const accepted = await request(app.getHttpServer())
        .post('/api/v1/syncnotes/materials/import')
        .send(makeImportPayload(owner.id))
        .expect(202);

      await worker.waitForOperation(accepted.body.data.operationId);

      const statusResponse = await request(app.getHttpServer())
        .get(accepted.body.data.statusUrl)
        .set('x-owner-id', owner.id)
        .expect(200);

      expect(statusResponse.body.data).toMatchObject({
        operationId: accepted.body.data.operationId,
        status: 'failed',
        resultRefs: [],
        error: {
          code: 'PERSISTED_FAILURE',
          message: 'Database-backed failure test',
        },
      });

      const persisted = await prisma.processingOperation.findUnique({
        where: { id: accepted.body.data.operationId },
      });
      expect(persisted?.status).toBe('FAILED');
      expect(persisted?.errorCode).toBe('PERSISTED_FAILURE');
      expect(persisted?.errorMessage).toBe('Database-backed failure test');
      expect(persisted?.completedAt).toBeInstanceOf(Date);
    } finally {
      await app.close();
    }
    },
    15_000,
  );
});
