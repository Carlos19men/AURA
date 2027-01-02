import { randomUUID } from 'node:crypto';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import {
  AudienceType,
  ContentBlockType,
  MaterialStatus,
  MaterialVersionStatus,
  MaterialVisibility,
  OperationStatus,
  OperationType,
  PermissionRole,
  Prisma,
  SourceType,
} from '@prisma/client';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { vi } from 'vitest';
import { AppModule } from '../app.module.js';
import { SyncnotesChatClient } from './chat-client.service.js';
import {
  SyncnotesChatHttpError,
  SyncnotesChatHttpRequest,
  SyncnotesChatHttpResponse,
  SyncnotesChatHttpTransport,
} from './chat-contract.types.js';
import { SyncnotesImportWorker } from './infrastructure/import-worker.service.js';
import { SYNCNOTES_PDF_DOCUMENT_READER } from './domain/pdf-extraction.types.js';
import { PrismaService } from './infrastructure/prisma.service.js';
import {
  SN19_OWNER_A,
  SN19_OWNER_B,
  SN19_PERIOD_ID,
  SN19_SUBJECT_ID,
  buildSn19NegativePayloads,
  buildSn19PdfFixture,
  buildSn19XlsxFixture,
  createSn19DocumentReaders,
  type Sn19FixturesBundle,
} from './testing/sn19-fixtures.js';
import { SYNCNOTES_XLSX_DOCUMENT_READER } from './domain/xlsx-extraction.types.js';

interface OwnerRow {
  id: string;
  externalId: string;
  displayName: string | null;
}

interface MaterialRow {
  id: string;
  ownerId: string;
  subjectId: string;
  periodId: string;
  title: string;
  visibility: MaterialVisibility;
  status: MaterialStatus;
  retentionUntil: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

interface SourceRow {
  id: string;
  materialId: string;
  sourceType: SourceType;
  reference: string | null;
  label: string | null;
  metadata: Prisma.JsonValue | null;
  createdAt: Date;
}

interface VersionRow {
  id: string;
  materialId: string;
  versionNumber: number;
  status: MaterialVersionStatus;
  checksum: string | null;
  createdAt: Date;
}

interface BlockRow {
  id: string;
  versionId: string;
  ordinal: number;
  blockType: ContentBlockType;
  text: string;
  sourceLocator: Prisma.JsonValue;
  createdAt: Date;
}

interface OperationRow {
  id: string;
  materialId: string;
  versionId: string | null;
  operationType: OperationType;
  status: OperationStatus;
  idempotencyKey: string | null;
  errorCode: string | null;
  errorMessage: string | null;
  retentionUntil: Date | null;
  createdAt: Date;
  startedAt: Date | null;
  completedAt: Date | null;
}

interface PermissionRow {
  id: string;
  materialId: string;
  granteeId: string;
  audience: AudienceType;
  role: PermissionRole;
}

function createSupertestTransport(
  app: INestApplication,
): SyncnotesChatHttpTransport {
  return {
    async send(
      req: SyncnotesChatHttpRequest,
    ): Promise<SyncnotesChatHttpResponse> {
      const server = app.getHttpServer() as App;
      let agent: request.Test;

      switch (req.method) {
        case 'GET':
          agent = request(server).get(req.path);
          break;
        case 'POST':
          agent = request(server).post(req.path);
          break;
        case 'DELETE':
          agent = request(server).delete(req.path);
          break;
      }

      for (const [key, value] of Object.entries(req.headers)) {
        agent = agent.set(key, value);
      }

      if (req.body !== undefined) {
        agent = agent.send(req.body as Record<string, unknown>);
      }

      const res = await agent;
      const headers: Record<string, string> = {};
      for (const [key, value] of Object.entries(res.headers)) {
        headers[key.toLowerCase()] = Array.isArray(value)
          ? value.join(', ')
          : String(value);
      }

      return {
        status: res.status,
        headers,
        body: res.body as unknown,
      };
    },
  };
}

function createSn19PrismaStub() {
  const owners = new Map<string, OwnerRow>();
  const materials = new Map<string, MaterialRow>();
  const sources = new Map<string, SourceRow>();
  const versions = new Map<string, VersionRow>();
  const blocks = new Map<string, BlockRow>();
  const operations = new Map<string, OperationRow>();
  const permissions: PermissionRow[] = [];

  const ownerA: OwnerRow = {
    id: randomUUID(),
    externalId: SN19_OWNER_A.externalId,
    displayName: SN19_OWNER_A.displayName,
  };
  const ownerB: OwnerRow = {
    id: randomUUID(),
    externalId: SN19_OWNER_B.externalId,
    displayName: SN19_OWNER_B.displayName,
  };
  owners.set(ownerA.id, ownerA);
  owners.set(ownerB.id, ownerB);

  const buildVersionView = (version: VersionRow) => {
    const verBlocks = [...blocks.values()]
      .filter((b) => b.versionId === version.id)
      .sort((a, b) => a.ordinal - b.ordinal);
    const verOps = [...operations.values()]
      .filter((o) => o.versionId === version.id)
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
    return {
      ...version,
      blocks: verBlocks,
      operations: verOps,
      _count: {
        blocks: verBlocks.length,
      },
    };
  };

  const buildMaterialView = (material: MaterialRow) => {
    const owner = owners.get(material.ownerId)!;
    const matVersions = [...versions.values()]
      .filter((v) => v.materialId === material.id)
      .sort((a, b) => b.versionNumber - a.versionNumber)
      .map(buildVersionView);
    const matSources = [...sources.values()]
      .filter((s) => s.materialId === material.id)
      .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
    const matPermissions = permissions.filter(
      (p) => p.materialId === material.id,
    );
    const matOperations = [...operations.values()]
      .filter((o) => o.materialId === material.id)
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());

    return {
      ...material,
      owner,
      versions: matVersions,
      sources: matSources,
      permissions: matPermissions,
      operations: matOperations,
    };
  };

  const matchesUniqueKeyError = (idempotencyKey?: string | null) => {
    if (!idempotencyKey) return;
    for (const op of operations.values()) {
      if (op.idempotencyKey === idempotencyKey) {
        const err = new Error('Unique constraint failed on idempotency_key') as Error & {
          code: string;
          meta: { target: string[] };
        };
        err.code = 'P2002';
        err.meta = { target: ['idempotency_key'] };
        throw err;
      }
    }
  };

  const prismaStub = {
    $transaction: vi.fn(
      async <T>(fn: (tx: typeof prismaStub) => Promise<T>) => fn(prismaStub),
    ),
    owner: {
      findFirst: vi.fn(
        async (args?: {
          where?: {
            OR?: Array<{ id?: string; externalId?: string }>;
            id?: string;
            externalId?: string;
          };
        }) => {
          const all = [...owners.values()];
          const where = args?.where;
          if (!where) return null;
          if (where.OR) {
            for (const clause of where.OR) {
              const found = all.find(
                (o) =>
                  (clause.id !== undefined && o.id === clause.id) ||
                  (clause.externalId !== undefined &&
                    o.externalId === clause.externalId),
              );
              if (found) return found;
            }
            return null;
          }
          return (
            all.find(
              (o) =>
                (where.id !== undefined && o.id === where.id) ||
                (where.externalId !== undefined &&
                  o.externalId === where.externalId),
            ) ?? null
          );
        },
      ),
      findUnique: vi.fn(
        async (args: { where: { id?: string; externalId?: string } }) => {
          const all = [...owners.values()];
          return (
            all.find(
              (o) =>
                (args.where.id !== undefined && o.id === args.where.id) ||
                (args.where.externalId !== undefined &&
                  o.externalId === args.where.externalId),
            ) ?? null
          );
        },
      ),
    },
    source: {
      findFirst: vi.fn(async (args?: { where?: { reference?: string } }) => {
        const ref = args?.where?.reference;
        if (!ref) return null;
        const found = [...sources.values()].find((s) => s.reference === ref);
        if (!found) return null;
        const material = materials.get(found.materialId);
        return material ? { ...found, material } : null;
      }),
      findMany: vi.fn(
        async (args?: { where?: { materialId?: string } }) => {
          return [...sources.values()].filter(
            (s) =>
              args?.where?.materialId === undefined ||
              s.materialId === args.where.materialId,
          );
        },
      ),
    },
    studyMaterial: {
      create: vi.fn(
        async (args: {
          data: {
            ownerId: string;
            subjectId: string;
            periodId: string;
            title: string;
            visibility?: MaterialVisibility;
            status?: MaterialStatus;
            sources?: {
              create?: {
                sourceType: SourceType;
                reference?: string | null;
                label?: string | null;
                metadata?: Prisma.JsonValue | null;
              };
            };
            operations?: {
              create?: {
                operationType: OperationType;
                status: OperationStatus;
                idempotencyKey?: string | null;
                retentionUntil?: Date | null;
              };
            };
          };
        }) => {
          matchesUniqueKeyError(args.data.operations?.create?.idempotencyKey);

          const now = new Date();
          const row: MaterialRow = {
            id: randomUUID(),
            ownerId: args.data.ownerId,
            subjectId: args.data.subjectId,
            periodId: args.data.periodId,
            title: args.data.title,
            visibility: args.data.visibility ?? MaterialVisibility.PRIVATE,
            status: args.data.status ?? MaterialStatus.ACTIVE,
            retentionUntil: null,
            createdAt: now,
            updatedAt: now,
          };
          materials.set(row.id, row);

          if (args.data.sources?.create) {
            const src: SourceRow = {
              id: randomUUID(),
              materialId: row.id,
              sourceType: args.data.sources.create.sourceType,
              reference: args.data.sources.create.reference ?? null,
              label: args.data.sources.create.label ?? null,
              metadata: args.data.sources.create.metadata ?? null,
              createdAt: now,
            };
            sources.set(src.id, src);
          }

          const createdOps: OperationRow[] = [];
          if (args.data.operations?.create) {
            const op: OperationRow = {
              id: randomUUID(),
              materialId: row.id,
              versionId: null,
              operationType: args.data.operations.create.operationType,
              status: args.data.operations.create.status,
              idempotencyKey: args.data.operations.create.idempotencyKey ?? null,
              errorCode: null,
              errorMessage: null,
              retentionUntil: args.data.operations.create.retentionUntil ?? null,
              createdAt: now,
              startedAt: null,
              completedAt: null,
            };
            operations.set(op.id, op);
            createdOps.push(op);
          }

          return {
            ...row,
            operations: createdOps,
          };
        },
      ),
      findUnique: vi.fn(async (args: { where: { id: string } }) => {
        const mat = materials.get(args.where.id);
        return mat ? buildMaterialView(mat) : null;
      }),
      findMany: vi.fn(
        async (args?: {
          where?: Record<string, unknown>;
          orderBy?: Array<Record<string, 'asc' | 'desc'>>;
          take?: number;
        }) => {
          const matchesWhere = (
            mat: MaterialRow,
            where?: Record<string, unknown>,
          ): boolean => {
            if (!where) return true;
            for (const [key, value] of Object.entries(where)) {
              if (value === undefined) continue;
              if (key === 'AND' && Array.isArray(value)) {
                if (
                  !value.every((clause) =>
                    matchesWhere(mat, clause as Record<string, unknown>),
                  )
                ) {
                  return false;
                }
                continue;
              }
              if (key === 'OR' && Array.isArray(value)) {
                if (
                  !value.some((clause) =>
                    matchesWhere(mat, clause as Record<string, unknown>),
                  )
                ) {
                  return false;
                }
                continue;
              }
              if (key === 'permissions') {
                const some = (value as { some?: { granteeId?: string } }).some;
                if (
                  some?.granteeId &&
                  !permissions.some(
                    (p) =>
                      p.materialId === mat.id && p.granteeId === some.granteeId,
                  )
                ) {
                  return false;
                }
                continue;
              }
              const fieldVal = mat[key as keyof MaterialRow];
              if (
                typeof value === 'object' &&
                value !== null &&
                !(value instanceof Date)
              ) {
                const ops = value as {
                  lt?: Date | string;
                  gt?: Date | string;
                  equals?: Date | string;
                };
                const cmp = (a: unknown, b: unknown) => {
                  const av = a instanceof Date ? a.getTime() : String(a);
                  const bv = b instanceof Date ? b.getTime() : String(b);
                  return av < bv ? -1 : av > bv ? 1 : 0;
                };
                if (ops.lt !== undefined && !(cmp(fieldVal, ops.lt) < 0)) {
                  return false;
                }
                if (ops.gt !== undefined && !(cmp(fieldVal, ops.gt) > 0)) {
                  return false;
                }
                if (
                  ops.equals !== undefined &&
                  cmp(fieldVal, ops.equals) !== 0
                ) {
                  return false;
                }
                continue;
              }
              if (fieldVal instanceof Date && value instanceof Date) {
                if (fieldVal.getTime() !== value.getTime()) return false;
              } else if (fieldVal !== value) {
                return false;
              }
            }
            return true;
          };

          const filtered = [...materials.values()].filter((mat) =>
            matchesWhere(mat, args?.where),
          );

          if (Array.isArray(args?.orderBy)) {
            filtered.sort((a, b) => {
              for (const clause of args.orderBy!) {
                for (const [field, dir] of Object.entries(clause)) {
                  const av = a[field as keyof MaterialRow];
                  const bv = b[field as keyof MaterialRow];
                  const aCmp = av instanceof Date ? av.getTime() : String(av);
                  const bCmp = bv instanceof Date ? bv.getTime() : String(bv);
                  if (aCmp !== bCmp) {
                    const diff = aCmp < bCmp ? -1 : 1;
                    return dir === 'desc' ? -diff : diff;
                  }
                }
              }
              return 0;
            });
          }

          const sliced =
            typeof args?.take === 'number'
              ? filtered.slice(0, args.take)
              : filtered;
          return sliced.map(buildMaterialView);
        },
      ),
      updateMany: vi.fn(
        async (args: {
          where: { id?: string; status?: MaterialStatus };
          data: Partial<MaterialRow>;
        }) => {
          let count = 0;
          for (const mat of materials.values()) {
            if (args.where.id !== undefined && mat.id !== args.where.id) {
              continue;
            }
            if (
              args.where.status !== undefined &&
              mat.status !== args.where.status
            ) {
              continue;
            }
            Object.assign(mat, args.data, { updatedAt: new Date() });
            count += 1;
          }
          return { count };
        },
      ),
    },
    materialVersion: {
      create: vi.fn(
        async (args: {
          data: {
            materialId: string;
            versionNumber: number;
            status: MaterialVersionStatus;
            checksum?: string | null;
          };
        }) => {
          const row: VersionRow = {
            id: randomUUID(),
            materialId: args.data.materialId,
            versionNumber: args.data.versionNumber,
            status: args.data.status,
            checksum: args.data.checksum ?? null,
            createdAt: new Date(),
          };
          versions.set(row.id, row);
          return buildVersionView(row);
        },
      ),
      findUnique: vi.fn(async (args: { where: { id: string } }) => {
        const version = versions.get(args.where.id);
        return version ? buildVersionView(version) : null;
      }),
      findFirst: vi.fn(
        async (args?: {
          where?: {
            id?: string;
            materialId?: string;
            versionNumber?: number;
            status?: MaterialVersionStatus;
          };
          orderBy?: { versionNumber?: 'asc' | 'desc' };
        }) => {
          const where = args?.where;
          const matches = [...versions.values()].filter((v) => {
            if (where?.id !== undefined && v.id !== where.id) return false;
            if (
              where?.materialId !== undefined &&
              v.materialId !== where.materialId
            ) {
              return false;
            }
            if (
              where?.versionNumber !== undefined &&
              v.versionNumber !== where.versionNumber
            ) {
              return false;
            }
            if (where?.status !== undefined && v.status !== where.status) {
              return false;
            }
            return true;
          });
          if (args?.orderBy?.versionNumber === 'desc') {
            matches.sort((a, b) => b.versionNumber - a.versionNumber);
          } else if (args?.orderBy?.versionNumber === 'asc') {
            matches.sort((a, b) => a.versionNumber - b.versionNumber);
          }
          return matches[0] ? buildVersionView(matches[0]) : null;
        },
      ),
      findMany: vi.fn(async (args?: { where?: { materialId?: string } }) => {
        return [...versions.values()]
          .filter(
            (v) =>
              args?.where?.materialId === undefined ||
              v.materialId === args.where.materialId,
          )
          .sort((a, b) => b.versionNumber - a.versionNumber)
          .map(buildVersionView);
      }),
      update: vi.fn(
        async (args: {
          where: { id: string };
          data: {
            status?: MaterialVersionStatus;
            checksum?: string | null;
            blocks?: {
              create?: Array<{
                ordinal: number;
                blockType: ContentBlockType;
                text: string;
                sourceLocator: Prisma.InputJsonValue;
              }>;
            };
          };
        }) => {
          const version = versions.get(args.where.id);
          if (!version) {
            throw new Error(`Version not found: ${args.where.id}`);
          }
          if (args.data.status !== undefined) {
            version.status = args.data.status;
          }
          if (args.data.checksum !== undefined) {
            version.checksum = args.data.checksum;
          }
          if (args.data.blocks?.create) {
            const now = new Date();
            for (const blockInput of args.data.blocks.create) {
              const block: BlockRow = {
                id: randomUUID(),
                versionId: version.id,
                ordinal: blockInput.ordinal,
                blockType: blockInput.blockType,
                text: blockInput.text,
                sourceLocator: blockInput.sourceLocator as Prisma.JsonValue,
                createdAt: now,
              };
              blocks.set(block.id, block);
            }
          }
          return buildVersionView(version);
        },
      ),
      delete: vi.fn(async (args: { where: { id: string } }) => {
        const version = versions.get(args.where.id);
        if (version) {
          versions.delete(args.where.id);
        }
        return version ?? null;
      }),
    },
    contentBlock: {
      findMany: vi.fn(async (args?: { where?: { versionId?: string } }) => {
        return [...blocks.values()]
          .filter(
            (b) =>
              args?.where?.versionId === undefined ||
              b.versionId === args.where.versionId,
          )
          .sort((a, b) => a.ordinal - b.ordinal);
      }),
    },
    processingOperation: {
      create: vi.fn(
        async (args: {
          data: {
            materialId: string;
            versionId?: string | null;
            operationType: OperationType;
            status: OperationStatus;
            idempotencyKey?: string | null;
            retentionUntil?: Date | null;
            startedAt?: Date | null;
          };
        }) => {
          matchesUniqueKeyError(args.data.idempotencyKey);

          const row: OperationRow = {
            id: randomUUID(),
            materialId: args.data.materialId,
            versionId: args.data.versionId ?? null,
            operationType: args.data.operationType,
            status: args.data.status,
            idempotencyKey: args.data.idempotencyKey ?? null,
            errorCode: null,
            errorMessage: null,
            retentionUntil: args.data.retentionUntil ?? null,
            createdAt: new Date(),
            startedAt: args.data.startedAt ?? null,
            completedAt: null,
          };
          operations.set(row.id, row);
          return row;
        },
      ),
      findUnique: vi.fn(
        async (args: { where: { id?: string; idempotencyKey?: string } }) => {
          const op = [...operations.values()].find(
            (o) =>
              (args.where.id !== undefined && o.id === args.where.id) ||
              (args.where.idempotencyKey !== undefined &&
                o.idempotencyKey === args.where.idempotencyKey),
          );
          if (!op) return null;
          const mat = materials.get(op.materialId)!;
          return {
            ...op,
            material: buildMaterialView(mat),
          };
        },
      ),
      update: vi.fn(
        async (args: {
          where: { id: string };
          data: Partial<OperationRow>;
        }) => {
          const op = operations.get(args.where.id);
          if (!op) {
            throw new Error(`Operation not found: ${args.where.id}`);
          }
          Object.assign(op, args.data);
          return op;
        },
      ),
      updateMany: vi.fn(
        async (args: {
          where: {
            id?: string;
            status?: OperationStatus | { in: OperationStatus[] };
          };
          data: Partial<OperationRow>;
        }) => {
          let count = 0;
          for (const op of operations.values()) {
            if (args.where.id !== undefined && op.id !== args.where.id) {
              continue;
            }
            if (args.where.status !== undefined) {
              if (typeof args.where.status === 'string') {
                if (op.status !== args.where.status) continue;
              } else if (!args.where.status.in.includes(op.status)) {
                continue;
              }
            }
            Object.assign(op, args.data);
            count += 1;
          }
          return { count };
        },
      ),
      count: vi.fn(async () => operations.size),
    },
    materialPermission: {
      findUnique: vi.fn(
        async (args: {
          where: {
            materialId_granteeId?: { materialId: string; granteeId: string };
          };
        }) => {
          const key = args.where.materialId_granteeId;
          if (!key) return null;
          return (
            permissions.find(
              (p) =>
                p.materialId === key.materialId &&
                p.granteeId === key.granteeId,
            ) ?? null
          );
        },
      ),
      count: vi.fn(async () => permissions.length),
    },
  };

  return {
    prismaStub,
    ownerA,
    ownerB,
    materials,
    sources,
    versions,
    blocks,
    operations,
  };
}

describe('SyncNotes SN-19 integrated local journey (PDF + XLSX + negatives)', () => {
  let app: INestApplication;
  let server: App;
  let client: SyncnotesChatClient;
  let worker: SyncnotesImportWorker;
  let store: ReturnType<typeof createSn19PrismaStub>;
  let fixtures: Sn19FixturesBundle;

  beforeEach(async () => {
    store = createSn19PrismaStub();
    fixtures = {
      pdf: buildSn19PdfFixture(store.ownerA.externalId),
      xlsx: buildSn19XlsxFixture(store.ownerA.externalId),
    };
    const readers = createSn19DocumentReaders({
      authorizedOwnerId: store.ownerA.id,
      fixtures,
    });

    const moduleFixture = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(PrismaService)
      .useValue(store.prismaStub)
      .overrideProvider(SYNCNOTES_PDF_DOCUMENT_READER)
      .useValue(readers.pdfReader)
      .overrideProvider(SYNCNOTES_XLSX_DOCUMENT_READER)
      .useValue(readers.xlsxReader)
      .compile();

    app = moduleFixture.createNestApplication();
    await app.init();
    server = app.getHttpServer() as App;
    worker = moduleFixture.get(SyncnotesImportWorker);
    client = new SyncnotesChatClient(createSupertestTransport(app));
  });

  afterEach(async () => {
    await worker.waitForIdle();
    await app.close();
  });

  async function importAndWait(
    dto: Sn19FixturesBundle['pdf']['dto'],
    idempotencyKey: string,
  ) {
    const res = await request(server)
      .post('/api/v1/syncnotes/materials/import')
      .set('idempotency-key', idempotencyKey)
      .send(dto)
      .expect(202);

    const accepted = res.body.data as {
      operationId: string;
      materialId: string;
      status: string;
      statusUrl: string;
    };
    expect(accepted.status).toBe('queued');

    await worker.waitForOperation(accepted.operationId);

    const status = await client.getOperationStatus(accepted.operationId, {
      actorId: store.ownerA.externalId,
    });
    expect(status.status).toBe('succeeded');
    return accepted;
  }

  it('incorporates, processes, normalizes, lists as PRIVATE, serves content and answers with citations for PDF', async () => {
    const accepted = await importAndWait(fixtures.pdf.dto, 'sn19-pdf-idem-001');

    const listed = await client.listMaterialsFirstPage(
      { subjectId: SN19_SUBJECT_ID, periodId: SN19_PERIOD_ID },
      { actorId: store.ownerA.externalId },
    );
    expect(listed.items).toHaveLength(1);
    expect(listed.items[0]).toMatchObject({
      materialId: accepted.materialId,
      visibility: 'PRIVATE',
      status: 'ACTIVE',
      versionStatus: 'ready',
    });

    const contentRes = await request(server)
      .get(`/api/v1/syncnotes/materials/${accepted.materialId}/content`)
      .set('x-owner-id', store.ownerA.externalId)
      .expect(200);

    expect(contentRes.body.data.blocks.length).toBeGreaterThanOrEqual(2);
    expect(contentRes.body.data.blocks[0].sourceLocator).toMatchObject({
      format: 'pdf',
      page: 1,
    });
    expect(
      contentRes.body.data.blocks.some(
        (b: { sourceLocator?: { page?: number } }) =>
          b.sourceLocator?.page === 2,
      ),
    ).toBe(true);

    const answered = await client.consultNotes(
      {
        question: '¿Qué relaciona el teorema fundamental del cálculo?',
        subjectId: SN19_SUBJECT_ID,
      },
      { actorId: store.ownerA.externalId },
    );

    expect(answered.answerStatus).toBe('answered');
    expect(answered.citations.length).toBeGreaterThanOrEqual(1);
    expect(answered.citations[0]).toMatchObject({
      materialId: accepted.materialId,
      fragmentId: expect.any(String),
      versionNumber: expect.any(Number),
      locator: expect.stringContaining('page:1'),
      url: expect.stringContaining(
        `/api/v1/syncnotes/materials/${accepted.materialId}/content`,
      ),
    });
  });

  it('incorporates ratified .xlsx preserving sheet name, cell/range locators, and empty-cell hygiene', async () => {
    const accepted = await importAndWait(
      fixtures.xlsx.dto,
      'sn19-xlsx-idem-001',
    );

    const contentRes = await request(server)
      .get(`/api/v1/syncnotes/materials/${accepted.materialId}/content`)
      .set('x-owner-id', store.ownerA.externalId)
      .expect(200);

    const blocks = contentRes.body.data.blocks as Array<{
      text: string;
      sourceLocator: Record<string, unknown>;
    }>;
    expect(blocks.length).toBeGreaterThanOrEqual(3);

    const notasBlock = blocks.find(
      (b) =>
        b.sourceLocator.sheetName === 'Notas' &&
        b.text.includes('Lucia Mendoza'),
    );
    expect(notasBlock).toBeDefined();
    expect(notasBlock!.sourceLocator).toMatchObject({
      format: 'xlsx',
      sheetName: 'Notas',
      row: 2,
      range: expect.any(String),
      sheetRange: expect.stringContaining('Notas!'),
    });

    const ejerciciosBlock = blocks.find(
      (b) =>
        b.sourceLocator.sheetName === 'Ejercicios' &&
        b.text.includes('Limites laterales'),
    );
    expect(ejerciciosBlock).toBeDefined();

    // Empty row 4 in Notas must not produce fake content
    expect(
      blocks.some(
        (b) =>
          b.sourceLocator.sheetName === 'Notas' && b.sourceLocator.row === 4,
      ),
    ).toBe(false);

    const answered = await client.consultNotes(
      {
        question: '¿Qué nota obtuvo Lucia Mendoza en el parcial?',
        subjectId: SN19_SUBJECT_ID,
      },
      { actorId: store.ownerA.externalId },
    );

    expect(answered.answerStatus).toBe('answered');
    expect(answered.citations.length).toBeGreaterThanOrEqual(1);
    expect(answered.citations[0]).toMatchObject({
      materialId: accepted.materialId,
      fragmentId: expect.any(String),
      locator: expect.stringContaining('Notas'),
      sourceLocator: expect.objectContaining({
        format: 'xlsx',
        sheetName: 'Notas',
      }),
    });
  });

  it('rejects .xls legacy, out-of-limit, corrupt, protected, macro and URL inputs with clear Problem Details', async () => {
    const negatives = buildSn19NegativePayloads(store.ownerA.externalId);

    for (const neg of negatives) {
      const res = await request(server)
        .post('/api/v1/syncnotes/materials/import')
        .send(neg.payload)
        .expect(neg.expectedStatus);

      expect(res.headers['content-type']).toContain('application/problem+json');
      expect(res.body).toMatchObject({
        status: neg.expectedStatus,
        code: neg.expectedCode,
        detail: expect.any(String),
      });
    }

    expect(store.materials.size).toBe(0);
  });

  it('keeps imported materials private by default and denies access to another user', async () => {
    const accepted = await importAndWait(
      fixtures.pdf.dto,
      'sn19-privacy-idem-001',
    );

    const otherList = await client.listMaterialsFirstPage(
      { subjectId: SN19_SUBJECT_ID },
      { actorId: store.ownerB.externalId },
    );
    expect(otherList.items).toHaveLength(0);

    await request(server)
      .get(`/api/v1/syncnotes/materials/${accepted.materialId}`)
      .set('x-owner-id', store.ownerB.externalId)
      .expect(403);

    await request(server)
      .get(`/api/v1/syncnotes/materials/${accepted.materialId}/content`)
      .set('x-owner-id', store.ownerB.externalId)
      .expect(403);

    await expect(
      client.consultNotes(
        {
          question: '¿Qué relaciona el teorema fundamental del cálculo?',
          materialId: accepted.materialId,
        },
        { actorId: store.ownerB.externalId },
      ),
    ).rejects.toSatisfy((error: unknown) => {
      expect(error).toBeInstanceOf(SyncnotesChatHttpError);
      expect((error as SyncnotesChatHttpError).status).toBe(403);
      return true;
    });

    // General consultation by ownerB must not leak ownerA fragments
    const otherConsult = await client.consultNotes(
      {
        question: '¿Qué relaciona el teorema fundamental del cálculo?',
        subjectId: SN19_SUBJECT_ID,
      },
      { actorId: store.ownerB.externalId },
    );
    expect(otherConsult.answerStatus).toBe('insufficient_evidence');
    expect(otherConsult.citations).toEqual([]);
  });

  it('deduplicates retries with the same Idempotency-Key and rejects conflicting payloads (409)', async () => {
    const idemKey = 'sn19-retry-idem-001';
    const first = await importAndWait(fixtures.pdf.dto, idemKey);

    const replay = await request(server)
      .post('/api/v1/syncnotes/materials/import')
      .set('idempotency-key', idemKey)
      .send(fixtures.pdf.dto)
      .expect(202);

    expect(replay.body.data.operationId).toBe(first.operationId);
    expect(replay.body.data.materialId).toBe(first.materialId);
    expect(store.materials.size).toBe(1);
    const ingestOps = [...store.operations.values()].filter(
      (o) => o.operationType === 'INGEST',
    );
    expect(ingestOps).toHaveLength(1);

    const conflictRes = await request(server)
      .post('/api/v1/syncnotes/materials/import')
      .set('idempotency-key', idemKey)
      .send(
        buildSn19PdfFixture(store.ownerA.externalId, {
          title: 'Titulo diferente en misma clave',
        }).dto,
      )
      .expect(409);

    expect(conflictRes.body).toMatchObject({
      code: 'IDEMPOTENCY_KEY_CONFLICT',
    });
  });

  it('abstains with insufficient_evidence when a question has no support in authorized materials', async () => {
    await importAndWait(fixtures.pdf.dto, 'sn19-abstain-pdf-001');
    await importAndWait(fixtures.xlsx.dto, 'sn19-abstain-xlsx-001');

    const result = await client.consultNotes(
      {
        question: '¿Cuáles son las etapas de la fotosíntesis en cloroplastos?',
        subjectId: SN19_SUBJECT_ID,
      },
      { actorId: store.ownerA.externalId },
    );

    expect(result.answerStatus).toBe('insufficient_evidence');
    expect(result.citations).toEqual([]);
    expect(result.limitations.length).toBeGreaterThanOrEqual(1);
  });
});
