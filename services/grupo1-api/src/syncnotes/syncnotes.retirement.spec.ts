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
import { SyncnotesImportWorker } from './infrastructure/import-worker.service.js';
import { MaterialAccessService } from './application/material-access.service.js';
import { MaterialAccessRepository } from './infrastructure/persistence/material-access.repository.js';
import { PrismaService } from './infrastructure/prisma.service.js';
import { ChatApiConfirmationVerifierAdapter } from '../common/confirmation/chat-api-confirmation-verifier.adapter.js';
import { SyncnotesModule } from './syncnotes.module.js';
import { SyncnotesService } from './application/syncnotes.service.js';

interface StoredOwner {
  id: string;
  externalId: string;
  displayName: string | null;
}

interface StoredMaterial {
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

interface StoredSource {
  id: string;
  materialId: string;
  sourceType: SourceType;
  reference: string | null;
  label: string | null;
  metadata: Prisma.JsonValue | null;
  createdAt: Date;
}

interface StoredVersion {
  id: string;
  materialId: string;
  versionNumber: number;
  status: MaterialVersionStatus;
  checksum: string | null;
  createdAt: Date;
}

interface StoredBlock {
  id: string;
  versionId: string;
  ordinal: number;
  blockType: ContentBlockType;
  text: string;
  sourceLocator: Prisma.JsonValue;
  createdAt: Date;
}

interface StoredPermission {
  id: string;
  materialId: string;
  granteeId: string;
  audience: AudienceType;
  role: PermissionRole;
  createdAt: Date;
}

interface StoredOperation {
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

function createInMemoryRetirementStore() {
  const owners = new Map<string, StoredOwner>();
  const materials = new Map<string, StoredMaterial>();
  const sources = new Map<string, StoredSource>();
  const versions = new Map<string, StoredVersion>();
  const blocks = new Map<string, StoredBlock>();
  const permissions = new Map<string, StoredPermission>();
  const operations = new Map<string, StoredOperation>();
  let beforeUpdateManyHook: (() => void) | null = null;
  let clockOffsetMs = 1000;

  const seedOwner = (
    externalId: string,
    displayName: string | null = externalId,
  ): StoredOwner => {
    const owner: StoredOwner = {
      id: randomUUID(),
      externalId,
      displayName,
    };
    owners.set(owner.id, owner);
    return owner;
  };

  const seedMaterial = (params: {
    ownerId: string;
    subjectId?: string;
    periodId?: string;
    title?: string;
    visibility?: MaterialVisibility;
    status?: MaterialStatus;
    retentionUntil?: Date | null;
    createdAt?: Date;
    updatedAt?: Date;
  }): StoredMaterial => {
    const createdAt = params.createdAt ?? new Date('2026-12-14T10:00:00.000Z');
    const material: StoredMaterial = {
      id: randomUUID(),
      ownerId: params.ownerId,
      subjectId: params.subjectId ?? 'subject-calculo-1',
      periodId: params.periodId ?? 'period-2026-1',
      title: params.title ?? 'Apuntes de Cálculo I',
      visibility: params.visibility ?? MaterialVisibility.PRIVATE,
      status: params.status ?? MaterialStatus.ACTIVE,
      retentionUntil: params.retentionUntil ?? null,
      createdAt,
      updatedAt: params.updatedAt ?? createdAt,
    };
    materials.set(material.id, material);
    return material;
  };

  const seedSource = (params: {
    materialId: string;
    reference?: string | null;
    label?: string | null;
    sourceType?: SourceType;
    metadata?: Prisma.JsonValue | null;
  }): StoredSource => {
    const source: StoredSource = {
      id: randomUUID(),
      materialId: params.materialId,
      sourceType: params.sourceType ?? SourceType.EXTERNAL_REFERENCE,
      reference: params.reference ?? 'doc-retire-001',
      label: params.label ?? 'pdf',
      metadata: params.metadata ?? {
        purpose: 'study',
        fileName: 'apuntes-calculo-1.pdf',
        fileSize: 20480,
        format: 'pdf',
        mediaType: 'application/pdf',
        extension: '.pdf',
      },
      createdAt: new Date('2026-12-14T10:00:00.000Z'),
    };
    sources.set(source.id, source);
    return source;
  };

  const seedVersion = (params: {
    materialId: string;
    versionNumber: number;
    status?: MaterialVersionStatus;
    checksum?: string | null;
  }): StoredVersion => {
    const version: StoredVersion = {
      id: randomUUID(),
      materialId: params.materialId,
      versionNumber: params.versionNumber,
      status: params.status ?? MaterialVersionStatus.READY,
      checksum: params.checksum ?? `chk-v${params.versionNumber}`,
      createdAt: new Date(
        new Date('2026-12-14T10:01:00.000Z').getTime() +
          params.versionNumber * 1000,
      ),
    };
    versions.set(version.id, version);
    return version;
  };

  const seedBlock = (params: {
    versionId: string;
    ordinal?: number;
    blockType?: ContentBlockType;
    text: string;
    sourceLocator?: Prisma.JsonValue;
  }): StoredBlock => {
    const block: StoredBlock = {
      id: randomUUID(),
      versionId: params.versionId,
      ordinal: params.ordinal ?? 0,
      blockType: params.blockType ?? ContentBlockType.TEXT,
      text: params.text,
      sourceLocator: params.sourceLocator ?? {
        normalized: true,
        schemaVersion: 1,
        format: 'pdf',
        page: 1,
        blockIndexOnPage: 1,
        localizer: 'page:1#block:1',
        kind: 'paragraph',
      },
      createdAt: new Date('2026-12-14T10:02:00.000Z'),
    };
    blocks.set(block.id, block);
    return block;
  };

  const grantViewer = (
    materialId: string,
    granteeId: string,
  ): StoredPermission => {
    const perm: StoredPermission = {
      id: randomUUID(),
      materialId,
      granteeId,
      audience: AudienceType.USER,
      role: PermissionRole.VIEWER,
      createdAt: new Date('2026-12-14T10:03:00.000Z'),
    };
    permissions.set(perm.id, perm);
    return perm;
  };

  const seedOperation = (params: {
    materialId: string;
    versionId?: string | null;
    operationType?: OperationType;
    status?: OperationStatus;
    idempotencyKey?: string | null;
  }): StoredOperation => {
    const op: StoredOperation = {
      id: randomUUID(),
      materialId: params.materialId,
      versionId: params.versionId ?? null,
      operationType: params.operationType ?? OperationType.INGEST,
      status: params.status ?? OperationStatus.SUCCEEDED,
      idempotencyKey: params.idempotencyKey ?? null,
      errorCode: null,
      errorMessage: null,
      retentionUntil: new Date('2026-12-21T10:00:00.000Z'),
      createdAt: new Date('2026-12-14T10:00:00.000Z'),
      startedAt: new Date('2026-12-14T10:00:01.000Z'),
      completedAt: new Date('2026-12-14T10:00:02.000Z'),
    };
    operations.set(op.id, op);
    return op;
  };

  const matchMaterialWhere = (
    material: StoredMaterial,
    where?: Record<string, unknown>,
  ): boolean => {
    if (!where) {
      return true;
    }

    if (Array.isArray(where.AND)) {
      if (
        !where.AND.every((clause) =>
          matchMaterialWhere(material, clause as Record<string, unknown>),
        )
      ) {
        return false;
      }
    }

    if (Array.isArray(where.OR)) {
      if (
        !where.OR.some((clause) =>
          matchMaterialWhere(material, clause as Record<string, unknown>),
        )
      ) {
        return false;
      }
    }

    if (typeof where.id === 'string' && material.id !== where.id) {
      return false;
    }
    if (
      typeof where.ownerId === 'string' &&
      material.ownerId !== where.ownerId
    ) {
      return false;
    }
    if (
      typeof where.subjectId === 'string' &&
      material.subjectId !== where.subjectId
    ) {
      return false;
    }
    if (
      typeof where.periodId === 'string' &&
      material.periodId !== where.periodId
    ) {
      return false;
    }

    if (typeof where.status === 'string') {
      if (material.status !== where.status) {
        return false;
      }
    } else if (
      typeof where.status === 'object' &&
      where.status !== null &&
      'not' in where.status
    ) {
      if (material.status === (where.status as { not: string }).not) {
        return false;
      }
    }

    if (
      typeof where.permissions === 'object' &&
      where.permissions !== null &&
      'some' in where.permissions
    ) {
      const some = (where.permissions as { some: Record<string, unknown> })
        .some;
      const hasPerm = [...permissions.values()].some(
        (p) =>
          p.materialId === material.id &&
          (some.granteeId === undefined || p.granteeId === some.granteeId) &&
          (some.audience === undefined || p.audience === some.audience) &&
          (some.role === undefined || p.role === some.role),
      );
      if (!hasPerm) {
        return false;
      }
    }

    if (
      typeof where.versions === 'object' &&
      where.versions !== null &&
      'none' in where.versions
    ) {
      const none = (where.versions as { none: Record<string, unknown> }).none;
      const versionNumberFilter = none.versionNumber as
        | { gt?: number }
        | undefined;
      if (versionNumberFilter?.gt !== undefined) {
        const hasHigher = [...versions.values()].some(
          (v) =>
            v.materialId === material.id &&
            v.versionNumber > versionNumberFilter.gt!,
        );
        if (hasHigher) {
          return false;
        }
      }
    }

    return true;
  };

  const attachMaterialRelations = (
    material: StoredMaterial,
    include?: Record<string, unknown>,
    select?: Record<string, unknown>,
  ) => {
    const owner = owners.get(material.ownerId) ?? null;
    const matSources = [...sources.values()]
      .filter((s) => s.materialId === material.id)
      .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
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
    const matPerms = [...permissions.values()].filter(
      (p) => p.materialId === material.id,
    );
    const matOps = [...operations.values()]
      .filter((o) => o.materialId === material.id)
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());

    const result: Record<string, unknown> = { ...material };
    if (include?.owner || select?.owner) {
      result.owner = owner;
    }
    if (include?.permissions) {
      const permWhere = (include.permissions as { where?: Record<string, unknown> })
        ?.where;
      result.permissions = permWhere
        ? matPerms.filter(
            (p) =>
              (permWhere.granteeId === undefined ||
                p.granteeId === permWhere.granteeId) &&
              (permWhere.audience === undefined ||
                p.audience === permWhere.audience) &&
              (permWhere.role === undefined || p.role === permWhere.role),
          )
        : matPerms;
    }
    if (include?.sources) {
      const take = (include.sources as { take?: number })?.take;
      result.sources = take ? matSources.slice(0, take) : matSources;
    }
    if (include?.versions || select?.versions) {
      const vConfig = (include?.versions ?? select?.versions) as {
        take?: number;
      };
      result.versions = vConfig?.take
        ? matVersions.slice(0, vConfig.take)
        : matVersions;
    }
    if (include?.operations) {
      const take = (include.operations as { take?: number })?.take;
      result.operations = take ? matOps.slice(0, take) : matOps;
    }
    return result;
  };

  const prisma = {
    owner: {
      findUnique: async (args: {
        where: { id?: string; externalId?: string };
      }) => {
        if (args.where.id) {
          return owners.get(args.where.id) ?? null;
        }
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
        const mat = materials.get(args.where.id);
        if (!mat) {
          return null;
        }
        return attachMaterialRelations(mat, args.include, args.select);
      },
      findMany: async (args?: {
        where?: Record<string, unknown>;
        take?: number;
        include?: Record<string, unknown>;
      }) => {
        const matched = [...materials.values()]
          .filter((m) => matchMaterialWhere(m, args?.where))
          .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());
        const sliced =
          args?.take !== undefined ? matched.slice(0, args.take) : matched;
        return sliced.map((m) => attachMaterialRelations(m, args?.include));
      },
      updateMany: async (args: {
        where: Record<string, unknown>;
        data: { status?: MaterialStatus };
      }) => {
        if (beforeUpdateManyHook) {
          const hook = beforeUpdateManyHook;
          beforeUpdateManyHook = null;
          hook();
        }
        let count = 0;
        for (const material of materials.values()) {
          if (matchMaterialWhere(material, args.where)) {
            if (args.data.status !== undefined) {
              material.status = args.data.status;
            }
            clockOffsetMs += 1000;
            material.updatedAt = new Date(
              new Date('2026-12-14T14:00:00.000Z').getTime() + clockOffsetMs,
            );
            count += 1;
          }
        }
        return { count };
      },
    },
    materialVersion: {
      findMany: async (args: {
        where: { materialId: string };
        orderBy?: { versionNumber: 'asc' | 'desc' };
      }) => {
        return [...versions.values()]
          .filter((v) => v.materialId === args.where.materialId)
          .sort((a, b) =>
            args.orderBy?.versionNumber === 'asc'
              ? a.versionNumber - b.versionNumber
              : b.versionNumber - a.versionNumber,
          )
          .map((v) => ({
            ...v,
            _count: {
              blocks: [...blocks.values()].filter((b) => b.versionId === v.id)
                .length,
            },
          }));
      },
      findFirst: async (args: {
        where: {
          materialId: string;
          versionNumber?: number;
          status?: MaterialVersionStatus;
        };
      }) => {
        return (
          [...versions.values()]
            .filter(
              (v) =>
                v.materialId === args.where.materialId &&
                (args.where.versionNumber === undefined ||
                  v.versionNumber === args.where.versionNumber) &&
                (args.where.status === undefined ||
                  v.status === args.where.status),
            )
            .sort((a, b) => b.versionNumber - a.versionNumber)[0] ?? null
        );
      },
      findUnique: async (args: { where: { id: string } }) => {
        return versions.get(args.where.id) ?? null;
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
        return [...sources.values()]
          .filter((s) => s.materialId === args.where.materialId)
          .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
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
        if (!op) {
          return null;
        }
        if (args.include?.material) {
          const mat = materials.get(op.materialId);
          return {
            ...op,
            material: mat
              ? attachMaterialRelations(
                  mat,
                  (args.include.material as { include?: Record<string, unknown> })
                    ?.include,
                )
              : null,
          };
        }
        return op;
      },
      updateMany: async (args: {
        where: { id?: string; status?: string | { in: string[] } };
        data: Partial<StoredOperation>;
      }) => {
        let count = 0;
        for (const op of operations.values()) {
          if (args.where.id && op.id !== args.where.id) {
            continue;
          }
          if (typeof args.where.status === 'string') {
            if (op.status !== args.where.status) {
              continue;
            }
          } else if (
            args.where.status &&
            'in' in args.where.status &&
            !args.where.status.in.includes(op.status)
          ) {
            continue;
          }
          Object.assign(op, args.data);
          count += 1;
        }
        return { count };
      },
    },
  };

  return {
    prisma,
    owners,
    materials,
    sources,
    versions,
    blocks,
    permissions,
    operations,
    seedOwner,
    seedMaterial,
    seedSource,
    seedVersion,
    seedBlock,
    grantViewer,
    seedOperation,
    setBeforeUpdateManyHook(fn: () => void) {
      beforeUpdateManyHook = fn;
    },
  };
}

describe('SyncNotes material logical retirement (SN-15)', () => {
  let app: INestApplication;
  let store: ReturnType<typeof createInMemoryRetirementStore>;
  let importWorker: SyncnotesImportWorker;

  beforeEach(async () => {
    store = createInMemoryRetirementStore();
    const moduleFixture = await Test.createTestingModule({
      imports: [SyncnotesModule],
    })
      .overrideProvider(PrismaService)
      .useValue(store.prisma)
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
    importWorker = moduleFixture.get(SyncnotesImportWorker);
  });

  afterEach(async () => {
    await app.close();
  });

  it('should retire material logically, preserve records, and deny subsequent access when owner confirms', async () => {
    const owner = store.seedOwner('owner-sn15-01', 'Ana Propietaria');
    const viewer = store.seedOwner('viewer-sn15-01', 'Luis Lector');
    const material = store.seedMaterial({
      ownerId: owner.id,
      subjectId: 'subject-calculo-1',
      periodId: 'period-2026-2',
      title: 'Guía de Integrales Definidas',
    });
    store.seedSource({
      materialId: material.id,
      reference: 'doc-integrales-001',
    });
    const v1 = store.seedVersion({
      materialId: material.id,
      versionNumber: 1,
    });
    const v2 = store.seedVersion({
      materialId: material.id,
      versionNumber: 2,
    });
    store.seedBlock({
      versionId: v1.id,
      text: 'Versión anterior sobre sumas de Riemann.',
    });
    store.seedBlock({
      versionId: v2.id,
      text: 'El teorema fundamental del cálculo vincula derivadas e integrales definidas.',
    });
    store.grantViewer(material.id, viewer.id);
    const op = store.seedOperation({
      materialId: material.id,
      versionId: v2.id,
      status: OperationStatus.SUCCEEDED,
    });

    const server = app.getHttpServer() as App;

    // Pre-check: both owner and viewer can access before retirement
    await request(server)
      .get('/api/v1/syncnotes/materials')
      .set('x-owner-id', owner.id)
      .expect(200)
      .expect((res) => {
        expect(res.body.data.items).toHaveLength(1);
        expect(res.body.data.items[0].materialId).toBe(material.id);
      });

    await request(server)
      .get(`/api/v1/syncnotes/materials/${material.id}/content`)
      .set('x-owner-id', viewer.id)
      .expect(200)
      .expect((res) => {
        expect(res.body.data.blockCount).toBe(1);
      });

    await request(server)
      .post('/api/v1/syncnotes/consultas')
      .set('x-owner-id', viewer.id)
      .send({
        question: '¿Qué vincula el teorema fundamental del cálculo?',
        subjectId: 'subject-calculo-1',
      })
      .expect(200)
      .expect((res) => {
        expect(res.body.data.answerStatus).toBe('answered');
        expect(res.body.data.citations).toHaveLength(1);
      });

    // Owner retires material with explicit confirmation and matching expectedVersion=2
    const retireRes = await request(server)
      .delete(`/api/v1/syncnotes/materials/${material.id}`)
      .query({ expectedVersion: 2, confirm: true })
      .set('x-owner-id', owner.id)
      .set('x-confirmation-id', 'confirm-retire-owner-01')
      .set('idempotency-key', 'idem-retire-owner-01')
      .expect(200);

    expect(retireRes.body.data).toMatchObject({
      materialId: material.id,
      ownerId: owner.id,
      ownerExternalId: owner.externalId,
      status: 'REVOKED',
      state: 'revoked',
      previousStatus: 'ACTIVE',
      version: 2,
      alreadyRevoked: false,
      idempotentReplay: false,
      confirmationId: 'confirm-retire-owner-01',
      idempotencyKey: 'idem-retire-owner-01',
      affectedResources: {
        versionsBlocked: 2,
        contentBlocksBlocked: 2,
        viewerPermissionsBlocked: 1,
        operationsBlocked: 1,
        externalSourceDocumentIds: ['doc-integrales-001'],
      },
      purgePolicy: {
        mode: 'logical_retirement_only',
        status: 'not_performed_pending_custody_policy',
        physicalPurgePerformed: false,
        externalOriginalsDeleted: false,
        retentionUntil: null,
      },
    });
    expect(typeof retireRes.body.data.retiredAt).toBe('string');
    expect(retireRes.body.data.purgePolicy.summary).toContain('pending');

    // Verify logical retirement only: records are NOT physically deleted
    expect(store.materials.get(material.id)?.status).toBe(
      MaterialStatus.REVOKED,
    );
    expect(store.versions.size).toBe(2);
    expect(store.blocks.size).toBe(2);
    expect(store.sources.size).toBe(1);
    expect(store.permissions.size).toBe(1);

    // Immediately verify all read/consultation/operation paths deny access for BOTH owner and viewer
    for (const actor of [owner, viewer]) {
      await request(server)
        .get('/api/v1/syncnotes/materials')
        .set('x-owner-id', actor.id)
        .expect(200)
        .expect((res) => {
          expect(res.body.data.items).toEqual([]);
        });

      await request(server)
        .get(`/api/v1/syncnotes/materials/${material.id}`)
        .set('x-owner-id', actor.id)
        .expect(403)
        .expect((res) => {
          expect(res.body.code).toBe('MATERIAL_REVOKED');
        });

      await request(server)
        .get(`/api/v1/syncnotes/materials/${material.id}/content`)
        .set('x-owner-id', actor.id)
        .expect(403)
        .expect((res) => {
          expect(res.body.code).toBe('MATERIAL_REVOKED');
        });

      await request(server)
        .post('/api/v1/syncnotes/consultas')
        .set('x-owner-id', actor.id)
        .send({
          question: '¿Qué vincula el teorema fundamental del cálculo?',
          materialId: material.id,
        })
        .expect(403)
        .expect((res) => {
          expect(res.body.code).toBe('MATERIAL_REVOKED');
        });

      await request(server)
        .post('/api/v1/syncnotes/consultas')
        .set('x-owner-id', actor.id)
        .send({
          question: '¿Qué vincula el teorema fundamental del cálculo?',
          subjectId: 'subject-calculo-1',
        })
        .expect(200)
        .expect((res) => {
          expect(res.body.data.answerStatus).toBe('insufficient_evidence');
          expect(res.body.data.citations).toEqual([]);
        });

      await request(server)
        .get(`/api/v1/syncnotes/operations/${op.id}`)
        .set('x-owner-id', actor.id)
        .expect(403)
        .expect((res) => {
          expect(res.body.code).toBe('MATERIAL_REVOKED');
        });
    }
  });

  it('should reject retirement with 401, 403, or 404 without modifying status when actor is unauthorized or material is missing', async () => {
    const owner = store.seedOwner('owner-auth-01');
    const viewer = store.seedOwner('viewer-auth-01');
    const outsider = store.seedOwner('outsider-auth-01');
    const material = store.seedMaterial({ ownerId: owner.id });
    store.seedVersion({ materialId: material.id, versionNumber: 1 });
    store.grantViewer(material.id, viewer.id);

    const server = app.getHttpServer() as App;

    // 1. Unauthenticated even with X-Confirmation-Id and admin scope -> 401
    await request(server)
      .delete(`/api/v1/syncnotes/materials/${material.id}`)
      .query({ expectedVersion: 1 })
      .set('x-confirmation-id', 'confirm-unauth-01')
      .set('x-syncnotes-scope', 'syncnotes:write syncnotes:admin')
      .expect(401)
      .expect((res) => {
        expect(res.body.code).toBe('AUTHENTICATION_REQUIRED');
      });

    // 2. Cross-user outsider -> 403
    await request(server)
      .delete(`/api/v1/syncnotes/materials/${material.id}`)
      .query({ expectedVersion: 1 })
      .set('x-owner-id', outsider.id)
      .set('x-confirmation-id', 'confirm-outsider-01')
      .expect(403)
      .expect((res) => {
        expect(res.body.code).toBe('MATERIAL_NOT_AUTHORIZED');
      });

    // 3. Explicit VIEWER cannot retire material (even claiming admin scope) -> 403
    await request(server)
      .delete(`/api/v1/syncnotes/materials/${material.id}`)
      .query({ expectedVersion: 1 })
      .set('x-owner-id', viewer.id)
      .set('x-confirmation-id', 'confirm-viewer-01')
      .set('x-syncnotes-scope', 'syncnotes:write syncnotes:admin admin')
      .expect(403)
      .expect((res) => {
        expect(res.body.code).toBe('MATERIAL_NOT_AUTHORIZED');
      });

    // 4. Conflicting actor identifiers (header vs query) -> 403
    await request(server)
      .delete(`/api/v1/syncnotes/materials/${material.id}`)
      .query({ expectedVersion: 1, ownerId: outsider.id })
      .set('x-owner-id', owner.id)
      .set('x-confirmation-id', 'confirm-conflict-01')
      .expect(403)
      .expect((res) => {
        expect(res.body.code).toBe('MATERIAL_NOT_AUTHORIZED');
      });

    // 5. Unknown material for authenticated owner -> 404
    await request(server)
      .delete(`/api/v1/syncnotes/materials/${randomUUID()}`)
      .query({ expectedVersion: 1 })
      .set('x-owner-id', owner.id)
      .set('x-confirmation-id', 'confirm-missing-01')
      .expect(404)
      .expect((res) => {
        expect(res.body.code).toBe('MATERIAL_NOT_FOUND');
      });

    // Material remains ACTIVE and readable
    expect(store.materials.get(material.id)?.status).toBe(
      MaterialStatus.ACTIVE,
    );
    await request(server)
      .get(`/api/v1/syncnotes/materials/${material.id}`)
      .set('x-owner-id', owner.id)
      .expect(200);
  });

  it('should reject with 422 or 409 when confirmation or expectedVersion is missing, invalid, or stale', async () => {
    const owner = store.seedOwner('owner-version-01');
    const material = store.seedMaterial({ ownerId: owner.id });
    store.seedVersion({ materialId: material.id, versionNumber: 1 });
    store.seedVersion({ materialId: material.id, versionNumber: 2 });

    const server = app.getHttpServer() as App;

    // Missing X-Confirmation-Id -> 422 CONFIRMATION_REQUIRED
    await request(server)
      .delete(`/api/v1/syncnotes/materials/${material.id}`)
      .query({ expectedVersion: 2 })
      .set('x-owner-id', owner.id)
      .expect(422)
      .expect((res) => {
        expect(res.body.code).toBe('CONFIRMATION_REQUIRED');
      });

    // confirm=false -> 422 CONFIRMATION_REQUIRED
    await request(server)
      .delete(`/api/v1/syncnotes/materials/${material.id}`)
      .query({ expectedVersion: 2, confirm: false })
      .set('x-owner-id', owner.id)
      .set('x-confirmation-id', 'confirm-01')
      .expect(422)
      .expect((res) => {
        expect(res.body.code).toBe('CONFIRMATION_REQUIRED');
      });

    // Missing expectedVersion -> 422 EXPECTED_VERSION_REQUIRED
    await request(server)
      .delete(`/api/v1/syncnotes/materials/${material.id}`)
      .set('x-owner-id', owner.id)
      .set('x-confirmation-id', 'confirm-01')
      .expect(422)
      .expect((res) => {
        expect(res.body.code).toBe('EXPECTED_VERSION_REQUIRED');
      });

    // Invalid expectedVersion -> 422 INVALID_EXPECTED_VERSION
    await request(server)
      .delete(`/api/v1/syncnotes/materials/${material.id}`)
      .query({ expectedVersion: 0 })
      .set('x-owner-id', owner.id)
      .set('x-confirmation-id', 'confirm-01')
      .expect(422)
      .expect((res) => {
        expect(res.body.code).toBe('INVALID_EXPECTED_VERSION');
      });

    // Stale expectedVersion=1 when current is 2 -> 409 VERSION_CONFLICT
    await request(server)
      .delete(`/api/v1/syncnotes/materials/${material.id}`)
      .query({ expectedVersion: 1 })
      .set('x-owner-id', owner.id)
      .set('x-confirmation-id', 'confirm-01')
      .expect(409)
      .expect((res) => {
        expect(res.body.code).toBe('VERSION_CONFLICT');
      });

    // Future expectedVersion=3 when current is 2 -> 409 VERSION_CONFLICT
    await request(server)
      .delete(`/api/v1/syncnotes/materials/${material.id}`)
      .query({ expectedVersion: 3 })
      .set('x-owner-id', owner.id)
      .set('x-confirmation-id', 'confirm-01')
      .expect(409)
      .expect((res) => {
        expect(res.body.code).toBe('VERSION_CONFLICT');
      });

    // Concurrent version bump racing right before atomic updateMany -> 409 VERSION_CONFLICT
    store.setBeforeUpdateManyHook(() => {
      store.seedVersion({ materialId: material.id, versionNumber: 3 });
    });

    await request(server)
      .delete(`/api/v1/syncnotes/materials/${material.id}`)
      .query({ expectedVersion: 2 })
      .set('x-owner-id', owner.id)
      .set('x-confirmation-id', 'confirm-race-01')
      .expect(409)
      .expect((res) => {
        expect(res.body.code).toBe('VERSION_CONFLICT');
      });

    // Material is still ACTIVE because the race conflict aborted retirement
    expect(store.materials.get(material.id)?.status).toBe(
      MaterialStatus.ACTIVE,
    );

    // Retrying with updated expectedVersion=3 succeeds
    await request(server)
      .delete(`/api/v1/syncnotes/materials/${material.id}`)
      .query({ expectedVersion: 3 })
      .set('x-owner-id', owner.id)
      .set('x-confirmation-id', 'confirm-race-02')
      .expect(200)
      .expect((res) => {
        expect(res.body.data.status).toBe('REVOKED');
        expect(res.body.data.version).toBe(3);
      });
  });

  it('should be idempotent on retry, reject key conflicts with 409, and fail queued workers when material is retired', async () => {
    const owner = store.seedOwner('owner-idem-01');
    const outsider = store.seedOwner('outsider-idem-01');
    const material1 = store.seedMaterial({ ownerId: owner.id });
    const material2 = store.seedMaterial({ ownerId: owner.id });
    store.seedSource({ materialId: material1.id, reference: 'doc-idem-1' });
    const v1 = store.seedVersion({
      materialId: material1.id,
      versionNumber: 1,
    });
    store.seedBlock({
      versionId: v1.id,
      text: 'Contenido confidencial que no debe reaparecer tras reintento.',
    });
    const queuedOp = store.seedOperation({
      materialId: material1.id,
      status: OperationStatus.QUEUED,
      idempotencyKey: 'existing-op-key-01',
    });

    const server = app.getHttpServer() as App;

    // Colliding with an existing ProcessingOperation idempotencyKey -> 409
    await request(server)
      .delete(`/api/v1/syncnotes/materials/${material1.id}`)
      .query({ expectedVersion: 1 })
      .set('x-owner-id', owner.id)
      .set('x-confirmation-id', 'confirm-idem-01')
      .set('idempotency-key', 'existing-op-key-01')
      .expect(409)
      .expect((res) => {
        expect(res.body.code).toBe('IDEMPOTENCY_KEY_CONFLICT');
      });

    // First authorized retirement
    const first = await request(server)
      .delete(`/api/v1/syncnotes/materials/${material1.id}`)
      .query({ expectedVersion: 1 })
      .set('x-owner-id', owner.id)
      .set('x-confirmation-id', 'confirm-idem-01')
      .set('idempotency-key', 'retire-key-01')
      .expect(200);

    expect(first.body.data.alreadyRevoked).toBe(false);
    expect(first.body.data.idempotentReplay).toBe(false);
    expect(first.body.data.previousStatus).toBe('ACTIVE');
    const initialRetiredAt = first.body.data.retiredAt;

    // Second authorized retry with same Idempotency-Key -> idempotent 200, stable retiredAt
    const second = await request(server)
      .delete(`/api/v1/syncnotes/materials/${material1.id}`)
      .query({ expectedVersion: 1 })
      .set('x-owner-id', owner.id)
      .set('x-confirmation-id', 'confirm-idem-01')
      .set('idempotency-key', 'retire-key-01')
      .expect(200);

    expect(second.body.data.status).toBe('REVOKED');
    expect(second.body.data.state).toBe('revoked');
    expect(second.body.data.previousStatus).toBe('REVOKED');
    expect(second.body.data.alreadyRevoked).toBe(true);
    expect(second.body.data.idempotentReplay).toBe(true);
    expect(second.body.data.retiredAt).toBe(initialRetiredAt);

    // Third authorized retry without Idempotency-Key -> still idempotent 200
    const third = await request(server)
      .delete(`/api/v1/syncnotes/materials/${material1.id}`)
      .query({ expectedVersion: 1 })
      .set('x-owner-id', owner.id)
      .set('x-confirmation-id', 'confirm-idem-02')
      .expect(200);

    expect(third.body.data.alreadyRevoked).toBe(true);
    expect(third.body.data.idempotentReplay).toBe(true);
    expect(third.body.data.idempotencyKey).toBeNull();
    expect(third.body.data.retiredAt).toBe(initialRetiredAt);

    // Reusing same Idempotency-Key for a different material -> 409 IDEMPOTENCY_KEY_CONFLICT
    await request(server)
      .delete(`/api/v1/syncnotes/materials/${material2.id}`)
      .query({ expectedVersion: 1 })
      .set('x-owner-id', owner.id)
      .set('x-confirmation-id', 'confirm-idem-03')
      .set('idempotency-key', 'retire-key-01')
      .expect(409)
      .expect((res) => {
        expect(res.body.code).toBe('IDEMPOTENCY_KEY_CONFLICT');
      });

    // Cross-user attempting retry on already-REVOKED material -> 403 MATERIAL_NOT_AUTHORIZED
    await request(server)
      .delete(`/api/v1/syncnotes/materials/${material1.id}`)
      .query({ expectedVersion: 1 })
      .set('x-owner-id', outsider.id)
      .set('x-confirmation-id', 'confirm-idem-04')
      .set('idempotency-key', 'retire-key-01')
      .expect(403)
      .expect((res) => {
        expect(res.body.code).toBe('MATERIAL_NOT_AUTHORIZED');
      });

    // Queued background import worker running after retirement must fail with MATERIAL_NOT_ACTIVE and NEVER restore access
    await importWorker.processOperation(queuedOp.id);
    expect(store.operations.get(queuedOp.id)?.status).toBe(
      OperationStatus.FAILED,
    );
    expect(store.operations.get(queuedOp.id)?.errorCode).toBe(
      'MATERIAL_NOT_ACTIVE',
    );
    expect(store.materials.get(material1.id)?.status).toBe(
      MaterialStatus.REVOKED,
    );

    // Confirm retries did not restore access on detail/content/list/consultation
    await request(server)
      .get(`/api/v1/syncnotes/materials/${material1.id}`)
      .set('x-owner-id', owner.id)
      .expect(403)
      .expect((res) => {
        expect(res.body.code).toBe('MATERIAL_REVOKED');
      });
  });

  it('should accept expectedVersion=1 without versions and allow retiring when material is ARCHIVED', async () => {
    const owner = store.seedOwner('owner-baseline-01');
    const freshMaterial = store.seedMaterial({
      ownerId: owner.id,
      status: MaterialStatus.ACTIVE,
    });
    const archivedMaterial = store.seedMaterial({
      ownerId: owner.id,
      status: MaterialStatus.ARCHIVED,
    });

    const server = app.getHttpServer() as App;

    await request(server)
      .delete(`/api/v1/syncnotes/materials/${freshMaterial.id}`)
      .query({ expectedVersion: 2 })
      .set('x-owner-id', owner.id)
      .set('x-confirmation-id', 'confirm-base-01')
      .expect(409)
      .expect((res) => {
        expect(res.body.code).toBe('VERSION_CONFLICT');
      });

    await request(server)
      .delete(`/api/v1/syncnotes/materials/${freshMaterial.id}`)
      .query({ expectedVersion: 1 })
      .set('x-owner-id', owner.id)
      .set('x-confirmation-id', 'confirm-base-01')
      .expect(200)
      .expect((res) => {
        expect(res.body.data.version).toBe(1);
        expect(res.body.data.status).toBe('REVOKED');
        expect(res.body.data.affectedResources.versionsBlocked).toBe(0);
      });

    await request(server)
      .delete(`/api/v1/syncnotes/materials/${archivedMaterial.id}`)
      .query({ expectedVersion: 1 })
      .set('x-owner-id', owner.id)
      .set('x-confirmation-id', 'confirm-archived-01')
      .expect(200)
      .expect((res) => {
        expect(res.body.data.previousStatus).toBe('ARCHIVED');
        expect(res.body.data.status).toBe('REVOKED');
        expect(res.body.data.alreadyRevoked).toBe(false);
      });
  });
});

const databaseSuite = process.env.DATABASE_URL ? describe : describe.skip;

databaseSuite(
  'SyncNotes material logical retirement PostgreSQL integration (SN-15)',
  () => {
    let app: INestApplication;
    let prisma: PrismaService;
    let importWorker: SyncnotesImportWorker;

    beforeAll(async () => {
      const moduleFixture = await Test.createTestingModule({
        imports: [SyncnotesModule],
      })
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
      prisma = moduleFixture.get(PrismaService);
      importWorker = moduleFixture.get(SyncnotesImportWorker);
    });

    beforeEach(async () => {
      await prisma.materialPermission.deleteMany();
      await prisma.processingOperation.deleteMany();
      await prisma.contentBlock.deleteMany();
      await prisma.materialVersion.deleteMany();
      await prisma.source.deleteMany();
      await prisma.studyMaterial.deleteMany();
      await prisma.owner.deleteMany();
    });

    afterAll(async () => {
      await app.close();
    });

    it('should persist REVOKED retirement and block access across restarts when run on PostgreSQL', async () => {
      const ownerA = await prisma.owner.create({
        data: {
          externalId: 'pg-sn15-owner-a',
          displayName: 'Propietaria PG',
        },
      });
      const viewerB = await prisma.owner.create({
        data: {
          externalId: 'pg-sn15-viewer-b',
          displayName: 'Lector PG',
        },
      });
      const outsiderC = await prisma.owner.create({
        data: {
          externalId: 'pg-sn15-outsider-c',
          displayName: 'Externo PG',
        },
      });

      const material = await prisma.studyMaterial.create({
        data: {
          ownerId: ownerA.id,
          subjectId: 'subject-pg-sn15',
          periodId: 'period-2026-2',
          title: 'Material PG Retirable',
          visibility: MaterialVisibility.PRIVATE,
          status: MaterialStatus.ACTIVE,
          sources: {
            create: {
              sourceType: SourceType.EXTERNAL_REFERENCE,
              reference: 'doc-pg-sn15-001',
              label: 'pdf',
              metadata: {
                purpose: 'study',
                fileName: 'material-pg.pdf',
                fileSize: 40960,
                format: 'pdf',
                mediaType: 'application/pdf',
                extension: '.pdf',
              },
            },
          },
          versions: {
            create: [
              {
                versionNumber: 1,
                status: MaterialVersionStatus.READY,
                checksum: 'pg-chk-v1',
                blocks: {
                  create: {
                    ordinal: 0,
                    blockType: ContentBlockType.TEXT,
                    text: 'Bloque versión 1 sobre sistemas distribuidos.',
                    sourceLocator: { page: 1, localizer: 'page:1#block:1' },
                  },
                },
              },
              {
                versionNumber: 2,
                status: MaterialVersionStatus.READY,
                checksum: 'pg-chk-v2',
                blocks: {
                  create: {
                    ordinal: 0,
                    blockType: ContentBlockType.TEXT,
                    text: 'El consenso Raft garantiza replicación consistente de registros en nodos distribuidos.',
                    sourceLocator: {
                      normalized: true,
                      schemaVersion: 1,
                      format: 'pdf',
                      page: 3,
                      blockIndexOnPage: 1,
                      localizer: 'page:3#block:1',
                      kind: 'paragraph',
                    },
                  },
                },
              },
            ],
          },
          permissions: {
            create: {
              granteeId: viewerB.id,
              audience: AudienceType.USER,
              role: PermissionRole.VIEWER,
            },
          },
          operations: {
            create: {
              operationType: OperationType.INGEST,
              status: OperationStatus.SUCCEEDED,
              idempotencyKey: 'pg-sn15-ingest-op-key',
            },
          },
        },
        include: {
          operations: true,
        },
      });

      const operationId = material.operations[0]!.id;
      const server = app.getHttpServer() as App;

      // 1. Before retirement: ownerA and viewerB can list, detail, content, and consult
      await request(server)
        .post('/api/v1/syncnotes/consultas')
        .set('x-owner-id', viewerB.id)
        .send({
          question: '¿Qué garantiza el consenso Raft?',
          subjectId: 'subject-pg-sn15',
        })
        .expect(200)
        .expect((res) => {
          expect(res.body.data.answerStatus).toBe('answered');
          expect(res.body.data.citations).toHaveLength(1);
        });

      // 2. Unauthorized cross-user and viewer attempts rejected with 403
      for (const unauthorized of [viewerB, outsiderC]) {
        await request(server)
          .delete(`/api/v1/syncnotes/materials/${material.id}`)
          .query({ expectedVersion: 2 })
          .set('x-owner-id', unauthorized.id)
          .set('x-confirmation-id', 'pg-confirm-unauth')
          .set('x-syncnotes-scope', 'syncnotes:write syncnotes:admin')
          .expect(403)
          .expect((res) => {
            expect(res.body.code).toBe('MATERIAL_NOT_AUTHORIZED');
          });
      }

      // 3. Missing confirmation -> 422; stale expectedVersion=1 -> 409
      await request(server)
        .delete(`/api/v1/syncnotes/materials/${material.id}`)
        .query({ expectedVersion: 2 })
        .set('x-owner-id', ownerA.id)
        .expect(422)
        .expect((res) => {
          expect(res.body.code).toBe('CONFIRMATION_REQUIRED');
        });

      await request(server)
        .delete(`/api/v1/syncnotes/materials/${material.id}`)
        .query({ expectedVersion: 1 })
        .set('x-owner-id', ownerA.id)
        .set('x-confirmation-id', 'pg-confirm-stale')
        .expect(409)
        .expect((res) => {
          expect(res.body.code).toBe('VERSION_CONFLICT');
        });

      // 4. Owner retires with expectedVersion=2
      const firstRetire = await request(server)
        .delete(`/api/v1/syncnotes/materials/${material.id}`)
        .query({ expectedVersion: 2, confirm: true })
        .set('x-owner-id', ownerA.externalId)
        .set('x-confirmation-id', 'pg-confirm-001')
        .set('idempotency-key', 'pg-idem-retire-001')
        .expect(200);

      expect(firstRetire.body.data).toMatchObject({
        materialId: material.id,
        ownerId: ownerA.id,
        ownerExternalId: ownerA.externalId,
        status: 'REVOKED',
        state: 'revoked',
        previousStatus: 'ACTIVE',
        version: 2,
        alreadyRevoked: false,
        idempotentReplay: false,
        affectedResources: {
          versionsBlocked: 2,
          contentBlocksBlocked: 2,
          viewerPermissionsBlocked: 1,
          operationsBlocked: 1,
          externalSourceDocumentIds: ['doc-pg-sn15-001'],
        },
        purgePolicy: {
          mode: 'logical_retirement_only',
          status: 'not_performed_pending_custody_policy',
          physicalPurgePerformed: false,
          externalOriginalsDeleted: false,
          retentionUntil: null,
        },
      });

      // 5. Verify PostgreSQL state: status is REVOKED and no physical deletion occurred
      const persistedMaterial = await prisma.studyMaterial.findUnique({
        where: { id: material.id },
        include: {
          versions: { include: { blocks: true } },
          sources: true,
          permissions: true,
        },
      });
      expect(persistedMaterial?.status).toBe(MaterialStatus.REVOKED);
      expect(persistedMaterial?.versions).toHaveLength(2);
      expect(persistedMaterial?.sources).toHaveLength(1);
      expect(persistedMaterial?.permissions).toHaveLength(1);

      // 6. Repeated authorized retry via HTTP AND via a fresh SyncnotesService instance (simulating restart)
      const secondRetire = await request(server)
        .delete(`/api/v1/syncnotes/materials/${material.id}`)
        .query({ expectedVersion: 2 })
        .set('x-owner-id', ownerA.id)
        .set('x-confirmation-id', 'pg-confirm-001')
        .set('idempotency-key', 'pg-idem-retire-001')
        .expect(200);

      expect(secondRetire.body.data.alreadyRevoked).toBe(true);
      expect(secondRetire.body.data.idempotentReplay).toBe(true);
      expect(secondRetire.body.data.retiredAt).toBe(firstRetire.body.data.retiredAt);

      const freshService = new SyncnotesService(
        prisma,
        importWorker,
        new MaterialAccessService(new MaterialAccessRepository(prisma)),
        undefined,
        undefined,
        undefined,
        {
          verifyConfirmation: vi.fn(async () => ({
            verified: true,
            mode: 'platform_auth' as const,
          })),
        },
      );
      const afterRestartRetry = await freshService.retireMaterial(
        material.id,
        { expectedVersion: 2 },
        {
          requester: ownerA.id,
          confirmationId: 'pg-confirm-after-restart',
        },
      );
      expect(afterRestartRetry.status).toBe('REVOKED');
      expect(afterRestartRetry.alreadyRevoked).toBe(true);
      expect(afterRestartRetry.idempotentReplay).toBe(true);
      expect(afterRestartRetry.retiredAt).toBe(firstRetire.body.data.retiredAt);

      // 7. Immediate denial across list, detail, content, consultation, and operation for ownerA & viewerB
      for (const actor of [ownerA, viewerB]) {
        await request(server)
          .get('/api/v1/syncnotes/materials')
          .set('x-owner-id', actor.id)
          .expect(200)
          .expect((res) => {
            expect(res.body.data.items).toEqual([]);
          });

        await request(server)
          .get(`/api/v1/syncnotes/materials/${material.id}`)
          .set('x-owner-id', actor.id)
          .expect(403)
          .expect((res) => {
            expect(res.body.code).toBe('MATERIAL_REVOKED');
          });

        await request(server)
          .get(`/api/v1/syncnotes/materials/${material.id}/content`)
          .set('x-owner-id', actor.id)
          .expect(403)
          .expect((res) => {
            expect(res.body.code).toBe('MATERIAL_REVOKED');
          });

        await request(server)
          .post('/api/v1/syncnotes/consultas')
          .set('x-owner-id', actor.id)
          .send({
            question: '¿Qué garantiza el consenso Raft?',
            materialId: material.id,
          })
          .expect(403)
          .expect((res) => {
            expect(res.body.code).toBe('MATERIAL_REVOKED');
          });

        await request(server)
          .post('/api/v1/syncnotes/consultas')
          .set('x-owner-id', actor.id)
          .send({
            question: '¿Qué garantiza el consenso Raft?',
            subjectId: 'subject-pg-sn15',
          })
          .expect(200)
          .expect((res) => {
            expect(res.body.data.answerStatus).toBe('insufficient_evidence');
            expect(res.body.data.citations).toEqual([]);
          });

        await request(server)
          .get(`/api/v1/syncnotes/operations/${operationId}`)
          .set('x-owner-id', actor.id)
          .expect(403)
          .expect((res) => {
            expect(res.body.code).toBe('MATERIAL_REVOKED');
          });
      }

      // Outsider still gets MATERIAL_NOT_AUTHORIZED without leaking revoked state
      await request(server)
        .get(`/api/v1/syncnotes/materials/${material.id}`)
        .set('x-owner-id', outsiderC.id)
        .expect(403)
        .expect((res) => {
          expect(res.body.code).toBe('MATERIAL_NOT_AUTHORIZED');
        });
    });
  },
);
