import { randomUUID } from 'node:crypto';
import { INestApplication } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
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
import { ChatApiConfirmationVerifierAdapter } from '../common/confirmation/chat-api-confirmation-verifier.adapter.js';
import { AppModule } from '../app.module.js';
import { PrismaService } from './infrastructure/prisma.service.js';

interface E2eOwner {
  id: string;
  externalId: string;
  displayName: string | null;
}

interface E2eMaterial {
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

interface E2eSource {
  id: string;
  materialId: string;
  sourceType: SourceType;
  reference: string | null;
  label: string | null;
  metadata: Prisma.JsonValue | null;
  createdAt: Date;
}

interface E2eVersion {
  id: string;
  materialId: string;
  versionNumber: number;
  status: MaterialVersionStatus;
  checksum: string | null;
  createdAt: Date;
}

interface E2eBlock {
  id: string;
  versionId: string;
  ordinal: number;
  blockType: ContentBlockType;
  text: string;
  sourceLocator: Prisma.JsonValue;
  createdAt: Date;
}

interface E2ePermission {
  id: string;
  materialId: string;
  granteeId: string;
  audience: AudienceType;
  role: PermissionRole;
}

interface E2eOperation {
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

function createRetirementE2eStub() {
  const owners = new Map<string, E2eOwner>();
  const materials = new Map<string, E2eMaterial>();
  const sources = new Map<string, E2eSource>();
  const versions = new Map<string, E2eVersion>();
  const blocks = new Map<string, E2eBlock>();
  const permissions = new Map<string, E2ePermission>();
  const operations = new Map<string, E2eOperation>();
  let tick = 1;

  const ownerA: E2eOwner = {
    id: randomUUID(),
    externalId: 'e2e-retire-owner-a',
    displayName: 'Ana E2E',
  };
  const viewerB: E2eOwner = {
    id: randomUUID(),
    externalId: 'e2e-retire-viewer-b',
    displayName: 'Beto Viewer E2E',
  };
  const outsiderC: E2eOwner = {
    id: randomUUID(),
    externalId: 'e2e-retire-outsider-c',
    displayName: 'Carlos Outsider E2E',
  };
  owners.set(ownerA.id, ownerA);
  owners.set(viewerB.id, viewerB);
  owners.set(outsiderC.id, outsiderC);

  const now = new Date('2026-12-14T12:00:00.000Z');

  const matA: E2eMaterial = {
    id: randomUUID(),
    ownerId: ownerA.id,
    subjectId: 'subject-e2e-retire',
    periodId: 'period-2026-2',
    title: 'Guía E2E de Bases de Datos',
    visibility: MaterialVisibility.PRIVATE,
    status: MaterialStatus.ACTIVE,
    retentionUntil: null,
    createdAt: now,
    updatedAt: now,
  };
  const srcA: E2eSource = {
    id: randomUUID(),
    materialId: matA.id,
    sourceType: SourceType.EXTERNAL_REFERENCE,
    reference: 'doc-e2e-db-01',
    label: 'pdf',
    metadata: {
      purpose: 'study',
      fileName: 'bases-datos.pdf',
      fileSize: 32768,
      format: 'pdf',
      mediaType: 'application/pdf',
      extension: '.pdf',
    },
    createdAt: now,
  };
  const verA1: E2eVersion = {
    id: randomUUID(),
    materialId: matA.id,
    versionNumber: 1,
    status: MaterialVersionStatus.READY,
    checksum: 'e2e-chk-1',
    createdAt: now,
  };
  const verA2: E2eVersion = {
    id: randomUUID(),
    materialId: matA.id,
    versionNumber: 2,
    status: MaterialVersionStatus.READY,
    checksum: 'e2e-chk-2',
    createdAt: new Date(now.getTime() + 1000),
  };
  const blockA2: E2eBlock = {
    id: randomUUID(),
    versionId: verA2.id,
    ordinal: 0,
    blockType: ContentBlockType.TEXT,
    text: 'El aislamiento serializable evita anomalías de lectura fantasma en transacciones concurrentes.',
    sourceLocator: {
      normalized: true,
      schemaVersion: 1,
      format: 'pdf',
      page: 4,
      blockIndexOnPage: 1,
      localizer: 'page:4#block:1',
      kind: 'paragraph',
    },
    createdAt: new Date(now.getTime() + 1500),
  };
  const permB: E2ePermission = {
    id: randomUUID(),
    materialId: matA.id,
    granteeId: viewerB.id,
    audience: AudienceType.USER,
    role: PermissionRole.VIEWER,
  };
  const opA: E2eOperation = {
    id: randomUUID(),
    materialId: matA.id,
    versionId: verA2.id,
    operationType: OperationType.INGEST,
    status: OperationStatus.SUCCEEDED,
    idempotencyKey: null,
    errorCode: null,
    errorMessage: null,
    retentionUntil: new Date('2026-12-21T12:00:00.000Z'),
    createdAt: now,
    startedAt: now,
    completedAt: now,
  };

  materials.set(matA.id, matA);
  sources.set(srcA.id, srcA);
  versions.set(verA1.id, verA1);
  versions.set(verA2.id, verA2);
  blocks.set(blockA2.id, blockA2);
  permissions.set(permB.id, permB);
  operations.set(opA.id, opA);

  const matchWhere = (
    m: E2eMaterial,
    where?: Record<string, unknown>,
  ): boolean => {
    if (!where) return true;
    if (Array.isArray(where.AND)) {
      if (
        !where.AND.every((c) => matchWhere(m, c as Record<string, unknown>))
      ) {
        return false;
      }
    }
    if (Array.isArray(where.OR)) {
      if (!where.OR.some((c) => matchWhere(m, c as Record<string, unknown>))) {
        return false;
      }
    }
    if (typeof where.id === 'string' && m.id !== where.id) return false;
    if (typeof where.ownerId === 'string' && m.ownerId !== where.ownerId)
      return false;
    if (typeof where.subjectId === 'string' && m.subjectId !== where.subjectId)
      return false;
    if (typeof where.periodId === 'string' && m.periodId !== where.periodId)
      return false;
    if (typeof where.status === 'string' && m.status !== where.status)
      return false;
    if (
      typeof where.status === 'object' &&
      where.status !== null &&
      'not' in where.status &&
      m.status === (where.status as { not: string }).not
    ) {
      return false;
    }
    if (
      typeof where.permissions === 'object' &&
      where.permissions !== null &&
      'some' in where.permissions
    ) {
      const some = (where.permissions as { some: Record<string, unknown> })
        .some;
      const ok = [...permissions.values()].some(
        (p) =>
          p.materialId === m.id &&
          (some.granteeId === undefined || p.granteeId === some.granteeId) &&
          (some.audience === undefined || p.audience === some.audience) &&
          (some.role === undefined || p.role === some.role),
      );
      if (!ok) return false;
    }
    if (
      typeof where.versions === 'object' &&
      where.versions !== null &&
      'none' in where.versions
    ) {
      const gt = (
        where.versions as { none?: { versionNumber?: { gt?: number } } }
      ).none?.versionNumber?.gt;
      if (
        gt !== undefined &&
        [...versions.values()].some(
          (v) => v.materialId === m.id && v.versionNumber > gt,
        )
      ) {
        return false;
      }
    }
    return true;
  };

  const hydrate = (
    m: E2eMaterial,
    include?: Record<string, unknown>,
    select?: Record<string, unknown>,
  ) => {
    const owner = owners.get(m.ownerId) ?? null;
    const matVersions = [...versions.values()]
      .filter((v) => v.materialId === m.id)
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
      (s) => s.materialId === m.id,
    );
    const matPerms = [...permissions.values()].filter(
      (p) => p.materialId === m.id,
    );
    const matOps = [...operations.values()].filter(
      (o) => o.materialId === m.id,
    );

    const out: Record<string, unknown> = { ...m };
    if (include?.owner || select?.owner) out.owner = owner;
    if (include?.permissions) {
      const pWhere = (include.permissions as { where?: Record<string, unknown> })
        ?.where;
      out.permissions = pWhere
        ? matPerms.filter(
            (p) =>
              pWhere.granteeId === undefined ||
              p.granteeId === pWhere.granteeId,
          )
        : matPerms;
    }
    if (include?.versions || select?.versions) {
      const take = (
        (include?.versions ?? select?.versions) as { take?: number }
      )?.take;
      out.versions = take ? matVersions.slice(0, take) : matVersions;
    }
    if (include?.sources) {
      const take = (include.sources as { take?: number })?.take;
      out.sources = take ? matSources.slice(0, take) : matSources;
    }
    if (include?.operations) {
      const take = (include.operations as { take?: number })?.take;
      out.operations = take ? matOps.slice(0, take) : matOps;
    }
    return out;
  };

  const prismaStub = {
    $connect: async () => undefined,
    $disconnect: async () => undefined,
    owner: {
      findUnique: async (args: {
        where: { id?: string; externalId?: string };
      }) => {
        if (args.where.id) return owners.get(args.where.id) ?? null;
        if (args.where.externalId) {
          return (
            [...owners.values()].find(
              (o) => o.externalId === args.where.externalId,
            ) ?? null
          );
        }
        return null;
      },
    },
    studyMaterial: {
      findUnique: async (args: {
        where: { id: string };
        include?: Record<string, unknown>;
        select?: Record<string, unknown>;
      }) => {
        const m = materials.get(args.where.id);
        return m ? hydrate(m, args.include, args.select) : null;
      },
      findMany: async (args?: {
        where?: Record<string, unknown>;
        take?: number;
        include?: Record<string, unknown>;
      }) => {
        const list = [...materials.values()].filter((m) =>
          matchWhere(m, args?.where),
        );
        const sliced = args?.take ? list.slice(0, args.take) : list;
        return sliced.map((m) => hydrate(m, args?.include));
      },
      updateMany: async (args: {
        where: Record<string, unknown>;
        data: { status?: MaterialStatus };
      }) => {
        let count = 0;
        for (const m of materials.values()) {
          if (matchWhere(m, args.where)) {
            if (args.data.status !== undefined) {
              m.status = args.data.status;
            }
            tick += 1;
            m.updatedAt = new Date(now.getTime() + tick * 5000);
            count += 1;
          }
        }
        return { count };
      },
    },
    materialVersion: {
      findMany: async (args: { where: { materialId: string } }) => {
        return [...versions.values()]
          .filter((v) => v.materialId === args.where.materialId)
          .sort((a, b) => b.versionNumber - a.versionNumber)
          .map((v) => ({
            ...v,
            _count: {
              blocks: [...blocks.values()].filter((b) => b.versionId === v.id)
                .length,
            },
          }));
      },
      findFirst: async (args: {
        where: { materialId: string; status?: MaterialVersionStatus };
      }) => {
        return (
          [...versions.values()]
            .filter(
              (v) =>
                v.materialId === args.where.materialId &&
                (args.where.status === undefined ||
                  v.status === args.where.status),
            )
            .sort((a, b) => b.versionNumber - a.versionNumber)[0] ?? null
        );
      },
    },
    contentBlock: {
      findMany: async (args: { where: { versionId: string } }) => {
        return [...blocks.values()]
          .filter((b) => b.versionId === args.where.versionId)
          .sort((a, b) => a.ordinal - b.ordinal);
      },
    },
    source: {
      findMany: async (args: { where: { materialId: string } }) => {
        return [...sources.values()].filter(
          (s) => s.materialId === args.where.materialId,
        );
      },
    },
    materialPermission: {
      count: async (args: { where: { materialId: string } }) => {
        return [...permissions.values()].filter(
          (p) => p.materialId === args.where.materialId,
        ).length;
      },
    },
    processingOperation: {
      count: async (args: { where: { materialId: string } }) => {
        return [...operations.values()].filter(
          (o) => o.materialId === args.where.materialId,
        ).length;
      },
      findUnique: async (args: {
        where: { id?: string; idempotencyKey?: string };
        include?: Record<string, unknown>;
      }) => {
        const op = args.where.id
          ? (operations.get(args.where.id) ?? null)
          : args.where.idempotencyKey
            ? ([...operations.values()].find(
                (o) => o.idempotencyKey === args.where.idempotencyKey,
              ) ?? null)
            : null;
        if (!op) return null;
        if (args.include?.material) {
          const mat = materials.get(op.materialId);
          return {
            ...op,
            material: mat
              ? hydrate(
                  mat,
                  (args.include.material as { include?: Record<string, unknown> })
                    ?.include,
                )
              : null,
          };
        }
        return op;
      },
    },
  };

  return {
    prismaStub,
    ownerA,
    viewerB,
    outsiderC,
    matA,
    opA,
    materials,
    sources,
    versions,
    blocks,
  };
}

describe('DELETE /api/v1/syncnotes/materials/:materialId (e2e - SN-15)', () => {
  let app: INestApplication;
  let stub: ReturnType<typeof createRetirementE2eStub>;

  beforeEach(async () => {
    stub = createRetirementE2eStub();
    const moduleFixture = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(PrismaService)
      .useValue(stub.prismaStub)
      .overrideProvider(ChatApiConfirmationVerifierAdapter)
      .useValue({
        verifyConfirmation: vi.fn(async () => ({
          verified: true,
          mode: 'platform_auth' as const,
        })),
      })
      .compile();

    app = moduleFixture.createNestApplication();
    await app.init();
  });

  afterEach(async () => {
    await app.close();
  });

  it('should execute full logical retirement lifecycle with auth, confirmation, version conflict, idempotent retry, revocation, and purge policy when deleting material', async () => {
    const server = app.getHttpServer() as App;
    const { ownerA, viewerB, outsiderC, matA, opA } = stub;

    // 1. Pre-retirement access succeeds for ownerA and viewerB
    await request(server)
      .get(`/api/v1/syncnotes/materials/${matA.id}`)
      .set('x-owner-id', ownerA.id)
      .expect(200);
    await request(server)
      .post('/api/v1/syncnotes/consultas')
      .set('x-owner-id', viewerB.id)
      .send({
        question: '¿Qué evita el aislamiento serializable?',
        subjectId: 'subject-e2e-retire',
      })
      .expect(200)
      .expect((res) => {
        expect(res.body.data.answerStatus).toBe('answered');
        expect(res.body.data.citations).toHaveLength(1);
      });

    // 2. Cross-user & viewer & unauthenticated retirement denied
    await request(server)
      .delete(`/api/v1/syncnotes/materials/${matA.id}`)
      .query({ expectedVersion: 2 })
      .set('x-confirmation-id', 'e2e-confirm-unauth')
      .expect(401)
      .expect((res) => {
        expect(res.body.code).toBe('AUTHENTICATION_REQUIRED');
      });

    await request(server)
      .delete(`/api/v1/syncnotes/materials/${matA.id}`)
      .query({ expectedVersion: 2 })
      .set('x-owner-id', outsiderC.id)
      .set('x-confirmation-id', 'e2e-confirm-outsider')
      .set('x-syncnotes-scope', 'syncnotes:admin')
      .expect(403)
      .expect((res) => {
        expect(res.body.code).toBe('MATERIAL_NOT_AUTHORIZED');
      });

    await request(server)
      .delete(`/api/v1/syncnotes/materials/${matA.id}`)
      .query({ expectedVersion: 2 })
      .set('x-owner-id', viewerB.id)
      .set('x-confirmation-id', 'e2e-confirm-viewer')
      .expect(403)
      .expect((res) => {
        expect(res.body.code).toBe('MATERIAL_NOT_AUTHORIZED');
      });

    // 3. Missing confirmation -> 422; wrong expectedVersion -> 409
    await request(server)
      .delete(`/api/v1/syncnotes/materials/${matA.id}`)
      .query({ expectedVersion: 2 })
      .set('x-owner-id', ownerA.id)
      .expect(422)
      .expect((res) => {
        expect(res.body.code).toBe('CONFIRMATION_REQUIRED');
      });

    await request(server)
      .delete(`/api/v1/syncnotes/materials/${matA.id}`)
      .query({ expectedVersion: 1 })
      .set('x-owner-id', ownerA.id)
      .set('x-confirmation-id', 'e2e-confirm-stale')
      .expect(409)
      .expect((res) => {
        expect(res.body.code).toBe('VERSION_CONFLICT');
      });

    // 4. Owner retires with expectedVersion=2 and explicit confirmation
    const retireFirst = await request(server)
      .delete(`/api/v1/syncnotes/materials/${matA.id}`)
      .query({ expectedVersion: 2, confirm: true })
      .set('x-owner-id', ownerA.id)
      .set('x-confirmation-id', 'e2e-confirm-owner-01')
      .set('idempotency-key', 'e2e-idem-01')
      .expect(200);

    expect(retireFirst.body.data).toMatchObject({
      materialId: matA.id,
      status: 'REVOKED',
      state: 'revoked',
      previousStatus: 'ACTIVE',
      version: 2,
      alreadyRevoked: false,
      idempotentReplay: false,
      purgePolicy: {
        mode: 'logical_retirement_only',
        status: 'not_performed_pending_custody_policy',
        physicalPurgePerformed: false,
        externalOriginalsDeleted: false,
        retentionUntil: null,
      },
      affectedResources: {
        versionsBlocked: 2,
        contentBlocksBlocked: 1,
        viewerPermissionsBlocked: 1,
        operationsBlocked: 1,
        externalSourceDocumentIds: ['doc-e2e-db-01'],
      },
    });

    // External/internal records remain logically persisted (no physical purge)
    expect(stub.materials.get(matA.id)?.status).toBe(MaterialStatus.REVOKED);
    expect(stub.sources.size).toBe(1);
    expect(stub.versions.size).toBe(2);
    expect(stub.blocks.size).toBe(1);

    // 5. Repeated authorized retry is idempotent and does NOT restore access
    const retireRetry = await request(server)
      .delete(`/api/v1/syncnotes/materials/${matA.id}`)
      .query({ expectedVersion: 2 })
      .set('x-owner-id', ownerA.id)
      .set('x-confirmation-id', 'e2e-confirm-owner-01')
      .set('idempotency-key', 'e2e-idem-01')
      .expect(200);

    expect(retireRetry.body.data).toMatchObject({
      materialId: matA.id,
      status: 'REVOKED',
      state: 'revoked',
      previousStatus: 'REVOKED',
      version: 2,
      alreadyRevoked: true,
      idempotentReplay: true,
      retiredAt: retireFirst.body.data.retiredAt,
    });

    // 6. All list/detail/content/consultation/operation paths immediately deny access
    for (const actor of [ownerA, viewerB]) {
      await request(server)
        .get('/api/v1/syncnotes/materials')
        .set('x-owner-id', actor.id)
        .expect(200)
        .expect((res) => {
          expect(res.body.data.items).toEqual([]);
        });

      await request(server)
        .get(`/api/v1/syncnotes/materials/${matA.id}`)
        .set('x-owner-id', actor.id)
        .expect(403)
        .expect((res) => {
          expect(res.body.code).toBe('MATERIAL_REVOKED');
        });

      await request(server)
        .get(`/api/v1/syncnotes/materials/${matA.id}/content`)
        .set('x-owner-id', actor.id)
        .expect(403)
        .expect((res) => {
          expect(res.body.code).toBe('MATERIAL_REVOKED');
        });

      await request(server)
        .post('/api/v1/syncnotes/consultas')
        .set('x-owner-id', actor.id)
        .send({
          question: '¿Qué evita el aislamiento serializable?',
          materialId: matA.id,
        })
        .expect(403)
        .expect((res) => {
          expect(res.body.code).toBe('MATERIAL_REVOKED');
        });

      await request(server)
        .post('/api/v1/syncnotes/consultas')
        .set('x-owner-id', actor.id)
        .send({
          question: '¿Qué evita el aislamiento serializable?',
          subjectId: 'subject-e2e-retire',
        })
        .expect(200)
        .expect((res) => {
          expect(res.body.data.answerStatus).toBe('insufficient_evidence');
          expect(res.body.data.citations).toEqual([]);
        });

      await request(server)
        .get(`/api/v1/syncnotes/operations/${opA.id}`)
        .set('x-owner-id', actor.id)
        .expect(403)
        .expect((res) => {
          expect(res.body.code).toBe('MATERIAL_REVOKED');
        });
    }
  });

  it('should expose DELETE /materials/{materialId} with confirmation, conflict, and purge policy in Swagger when generating OpenAPI spec', () => {
    const swaggerConfig = new DocumentBuilder()
      .setTitle('Grupo 1 API')
      .setVersion('0.0.1')
      .build();
    const document = SwaggerModule.createDocument(app, swaggerConfig);
    const retireOp =
      document.paths['/api/v1/syncnotes/materials/{materialId}']?.delete;

    expect(retireOp).toBeDefined();
    expect(retireOp?.responses).toHaveProperty('200');
    expect(retireOp?.responses).toHaveProperty('401');
    expect(retireOp?.responses).toHaveProperty('403');
    expect(retireOp?.responses).toHaveProperty('404');
    expect(retireOp?.responses).toHaveProperty('409');
    expect(retireOp?.responses).toHaveProperty('422');
    expect(
      (retireOp as Record<string, unknown> | undefined)?.[
        'x-confirmation-policy'
      ],
    ).toBe('explicit');
    expect(document.components?.schemas?.RetireMaterialResponseDto).toBeDefined();
    expect(document.components?.schemas?.MaterialPurgePolicyDto).toBeDefined();
  });
});
