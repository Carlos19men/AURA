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
  SyncnotesApprovedAgentOperationId,
  SyncnotesChatContractError,
  SyncnotesChatHttpError,
  SyncnotesChatHttpRequest,
  SyncnotesChatHttpResponse,
  SyncnotesChatHttpTransport,
} from './chat-contract.types.js';
import { SyncnotesImportWorker } from './infrastructure/import-worker.service.js';
import { PrismaService } from './infrastructure/prisma.service.js';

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
  metadata: Prisma.JsonValue;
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

function createSupertestTransport(app: INestApplication): SyncnotesChatHttpTransport {
  return {
    async send(req: SyncnotesChatHttpRequest): Promise<SyncnotesChatHttpResponse> {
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

function createChatE2ePrismaStub() {
  const owners = new Map<string, OwnerRow>();
  const materials = new Map<string, MaterialRow>();
  const sources = new Map<string, SourceRow>();
  const versions = new Map<string, VersionRow>();
  const blocks = new Map<string, BlockRow>();
  const operations = new Map<string, OperationRow>();
  const permissions: Array<{
    id: string;
    materialId: string;
    granteeId: string;
    audience: AudienceType;
    role: PermissionRole;
  }> = [];

  const ownerA: OwnerRow = {
    id: randomUUID(),
    externalId: 'chat-student-a',
    displayName: 'Ana Chat',
  };
  const ownerB: OwnerRow = {
    id: randomUUID(),
    externalId: 'chat-student-b',
    displayName: 'Beto Chat',
  };
  owners.set(ownerA.id, ownerA);
  owners.set(ownerB.id, ownerB);

  const seedMaterials = [
    {
      title: 'Apuntes de Cálculo I - Límites',
      documentId: 'doc-chat-01',
      createdAt: new Date('2026-12-10T10:00:00.000Z'),
      blockText:
        'El teorema fundamental del cálculo relaciona derivación e integración continua.',
      locator: 'page:1#block:1',
    },
    {
      title: 'Apuntes de Cálculo I - Derivadas',
      documentId: 'doc-chat-02',
      createdAt: new Date('2026-12-11T10:00:00.000Z'),
      blockText:
        'La derivada de una función mide la tasa de cambio instantánea respecto a su variable.',
      locator: 'page:2#block:1',
    },
    {
      title: 'Apuntes de Cálculo I - Integrales',
      documentId: 'doc-chat-03',
      createdAt: new Date('2026-12-12T10:00:00.000Z'),
      blockText:
        'La integral definida calcula el área bajo la curva entre dos límites reales.',
      locator: 'page:3#block:1',
    },
  ];

  const seededMaterialIds: string[] = [];

  for (const seed of seedMaterials) {
    const materialId = randomUUID();
    seededMaterialIds.push(materialId);
    materials.set(materialId, {
      id: materialId,
      ownerId: ownerA.id,
      subjectId: 'subject-calculo-1',
      periodId: 'period-2026-1',
      title: seed.title,
      visibility: MaterialVisibility.PRIVATE,
      status: MaterialStatus.ACTIVE,
      retentionUntil: null,
      createdAt: seed.createdAt,
      updatedAt: seed.createdAt,
    });

    const sourceId = randomUUID();
    sources.set(sourceId, {
      id: sourceId,
      materialId,
      sourceType: SourceType.EXTERNAL_REFERENCE,
      reference: seed.documentId,
      label: `${seed.documentId}.pdf`,
      metadata: {
        documentId: seed.documentId,
        fileName: `${seed.documentId}.pdf`,
        fileSize: 4096,
        purpose: 'study',
        format: 'pdf',
        mediaType: 'application/pdf',
        extension: '.pdf',
      },
      createdAt: seed.createdAt,
    });

    const versionId = randomUUID();
    versions.set(versionId, {
      id: versionId,
      materialId,
      versionNumber: 1,
      status: MaterialVersionStatus.READY,
      checksum: `sha256-${seed.documentId}`,
      createdAt: seed.createdAt,
    });

    const blockId = randomUUID();
    blocks.set(blockId, {
      id: blockId,
      versionId,
      ordinal: 0,
      blockType: ContentBlockType.TEXT,
      text: seed.blockText,
      sourceLocator: {
        normalized: true,
        schemaVersion: 1,
        format: 'pdf',
        page: 1,
        blockIndexOnPage: 1,
        localizer: seed.locator,
        locator: seed.locator,
        documentId: seed.documentId,
      },
      createdAt: seed.createdAt,
    });
  }

  const buildMaterialView = (material: MaterialRow) => {
    const owner = owners.get(material.ownerId)!;
    const matVersions = [...versions.values()]
      .filter((v) => v.materialId === material.id)
      .sort((a, b) => b.versionNumber - a.versionNumber)
      .map((v) => ({
        ...v,
        blocks: [...blocks.values()]
          .filter((b) => b.versionId === v.id)
          .sort((a, b) => a.ordinal - b.ordinal),
        _count: {
          blocks: [...blocks.values()].filter((b) => b.versionId === v.id)
            .length,
        },
      }));
    const matSources = [...sources.values()].filter(
      (s) => s.materialId === material.id,
    );
    const matPermissions = permissions.filter(
      (p) => p.materialId === material.id,
    );
    const matOperations = [...operations.values()].filter(
      (o) => o.materialId === material.id,
    );

    return {
      ...material,
      owner,
      versions: matVersions,
      sources: matSources,
      permissions: matPermissions,
      operations: matOperations,
    };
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
      findFirst: vi.fn(
        async (args?: { where?: { reference?: string } }) => {
          const ref = args?.where?.reference;
          if (!ref) return null;
          const found = [...sources.values()].find((s) => s.reference === ref);
          if (!found) return null;
          return {
            ...found,
            material: materials.get(found.materialId),
          };
        },
      ),
      create: vi.fn(
        async (args: {
          data: {
            materialId: string;
            sourceType: SourceType;
            reference?: string | null;
            label?: string | null;
            metadata?: Prisma.JsonValue;
          };
        }) => {
          const row: SourceRow = {
            id: randomUUID(),
            materialId: args.data.materialId,
            sourceType: args.data.sourceType,
            reference: args.data.reference ?? null,
            label: args.data.label ?? null,
            metadata: args.data.metadata ?? null,
            createdAt: new Date(),
          };
          sources.set(row.id, row);
          return row;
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
                metadata?: Prisma.JsonValue;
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
    },
    processingOperation: {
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
      create: vi.fn(
        async (args: {
          data: {
            materialId: string;
            operationType: OperationType;
            status: OperationStatus;
            idempotencyKey?: string | null;
            retentionUntil?: Date | null;
          };
        }) => {
          const row: OperationRow = {
            id: randomUUID(),
            materialId: args.data.materialId,
            versionId: null,
            operationType: args.data.operationType,
            status: args.data.status,
            idempotencyKey: args.data.idempotencyKey ?? null,
            errorCode: null,
            errorMessage: null,
            retentionUntil: args.data.retentionUntil ?? null,
            createdAt: new Date(),
            startedAt: null,
            completedAt: null,
          };
          operations.set(row.id, row);
          return row;
        },
      ),
    },
    materialPermission: {
      findUnique: vi.fn(async () => null),
    },
  };

  return {
    prismaStub,
    ownerA,
    ownerB,
    operations,
    seededMaterialIds,
  };
}

describe('SyncNotes Chat Integration Contract Flow (SN-18 e2e)', () => {
  let app: INestApplication;
  let client: SyncnotesChatClient;
  let fixture: ReturnType<typeof createChatE2ePrismaStub>;
  let workerEnqueueMock: ReturnType<typeof vi.fn>;

  beforeEach(async () => {
    fixture = createChatE2ePrismaStub();
    workerEnqueueMock = vi.fn((operationId: string) => {
      const op = fixture.operations.get(operationId);
      if (op) {
        op.status = OperationStatus.SUCCEEDED;
        op.startedAt = new Date();
        op.completedAt = new Date();
      }
    });

    const moduleFixture = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(PrismaService)
      .useValue(fixture.prismaStub)
      .overrideProvider(SyncnotesImportWorker)
      .useValue({ enqueue: workerEnqueueMock })
      .compile();

    app = moduleFixture.createNestApplication();
    await app.init();

    client = new SyncnotesChatClient(createSupertestTransport(app));
  });

  afterEach(async () => {
    await app.close();
  });

  it('exposes only approved catalog operations and rejects internal routes as chat tools', async () => {
    const tools = client.listApprovedTools();
    expect(tools.map((t) => t.operationId)).toEqual([
      'syncnotes_incorporar_material',
      'syncnotes_listar_materiales',
      'syncnotes_consultar_material',
      'syncnotes_consultar_apuntes',
      'syncnotes_retirar_material',
    ]);

    await expect(
      client.invokeApprovedOperation(
        'syncnotes_consultar_operacion' as unknown as SyncnotesApprovedAgentOperationId,
        {} as never,
        { actorId: fixture.ownerA.externalId },
      ),
    ).rejects.toSatisfy((error: unknown) => {
      expect(error).toBeInstanceOf(SyncnotesChatContractError);
      expect((error as SyncnotesChatContractError).code).toBe(
        'INTERNAL_ROUTE_NOT_EXPOSED',
      );
      return true;
    });

    await expect(
      client.invokeApprovedOperation(
        'syncnotes_consultar_contenido' as unknown as SyncnotesApprovedAgentOperationId,
        {} as never,
        { actorId: fixture.ownerA.externalId },
      ),
    ).rejects.toMatchObject({ code: 'INTERNAL_ROUTE_NOT_EXPOSED' });
  });

  it('starts an async import job (202) and tracks operation status to succeeded', async () => {
    const tracked = await client.startImportAndTrackOperation(
      {
        documentId: 'doc-chat-new-import-01',
        subjectId: 'subject-calculo-1',
        periodId: 'period-2026-1',
        purpose: 'study',
        fileName: 'resumen-integrales.pdf',
        fileSize: 8192,
        mediaType: 'application/pdf',
        extension: '.pdf',
      },
      {
        actorId: fixture.ownerA.externalId,
        idempotencyKey: 'chat-idem-import-001',
        scopes: ['syncnotes:write', 'syncnotes:read'],
      },
      { maxAttempts: 5, pollIntervalMs: 0 },
    );

    expect(tracked.accepted.status).toBe('queued');
    expect(tracked.accepted.statusUrl).toBe(
      `/api/v1/syncnotes/operations/${tracked.accepted.operationId}`,
    );
    expect(tracked.finalStatus.operationId).toBe(tracked.accepted.operationId);
    expect(tracked.finalStatus.status).toBe('succeeded');
    expect(tracked.finalStatus.resultRefs).toHaveLength(1);
    expect(tracked.finalStatus.resultRefs[0].resourceId).toBe(
      tracked.accepted.materialId,
    );

    // Cross-user operation status access remains denied (403)
    await expect(
      client.getOperationStatus(tracked.accepted.operationId, {
        actorId: fixture.ownerB.externalId,
      }),
    ).rejects.toSatisfy((error: unknown) => {
      expect(error).toBeInstanceOf(SyncnotesChatHttpError);
      expect((error as SyncnotesChatHttpError).status).toBe(403);
      return true;
    });
  });

  it('consumes first page of materials and continues via nextCursor without duplicates', async () => {
    const firstPage = await client.listMaterialsFirstPage(
      {
        subjectId: 'subject-calculo-1',
        periodId: 'period-2026-1',
        limit: 2,
      },
      { actorId: fixture.ownerA.externalId },
    );

    expect(firstPage.items).toHaveLength(2);
    expect(firstPage.hasMore).toBe(true);
    expect(firstPage.nextCursor).toEqual(expect.any(String));

    const secondPage = await client.listMaterialsNextPage(
      firstPage,
      {
        subjectId: 'subject-calculo-1',
        periodId: 'period-2026-1',
        limit: 2,
      },
      { actorId: fixture.ownerA.externalId },
    );

    expect(secondPage.items).toHaveLength(1);
    expect(secondPage.hasMore).toBe(false);
    expect(secondPage.nextCursor).toBeNull();

    const collected = await client.collectMaterialsPages(
      {
        subjectId: 'subject-calculo-1',
        periodId: 'period-2026-1',
        limit: 2,
      },
      { actorId: fixture.ownerA.externalId },
    );

    expect(collected.pages).toHaveLength(2);
    expect(collected.items).toHaveLength(3);
    expect(new Set(collected.items.map((i) => i.materialId)).size).toBe(3);

    // Another user sees zero private materials from ownerA
    const otherUserPage = await client.listMaterialsFirstPage(
      { subjectId: 'subject-calculo-1', limit: 2 },
      { actorId: fixture.ownerB.externalId },
    );
    expect(otherUserPage.items).toHaveLength(0);
    expect(otherUserPage.hasMore).toBe(false);
  });

  it('preserves citations for answered queries and explicit insufficient_evidence without inventing sources', async () => {
    const answered = await client.consultNotes(
      {
        question: '¿Qué relaciona el teorema fundamental del cálculo?',
        subjectId: 'subject-calculo-1',
      },
      { actorId: fixture.ownerA.externalId },
    );

    expect(answered.answerStatus).toBe('answered');
    expect(answered.citations.length).toBeGreaterThanOrEqual(1);
    expect(answered.citations[0]).toMatchObject({
      materialId: expect.any(String),
      fragmentId: expect.any(String),
      sourceVersion: 1,
      locator: expect.any(String),
    });

    const insufficient = await client.consultNotes(
      {
        question: '¿Cuáles son las fases de la mitosis celular en biología?',
        subjectId: 'subject-calculo-1',
      },
      { actorId: fixture.ownerA.externalId },
    );

    expect(insufficient.answerStatus).toBe('insufficient_evidence');
    expect(insufficient.citations).toEqual([]);
    expect(insufficient.limitations.length).toBeGreaterThanOrEqual(1);
  });
});
