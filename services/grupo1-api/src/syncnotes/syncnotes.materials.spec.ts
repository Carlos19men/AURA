import { randomUUID } from 'node:crypto';
import { Test } from '@nestjs/testing';
import {
  AudienceType,
  MaterialStatus,
  MaterialVersionStatus,
  MaterialVisibility,
  PermissionRole,
  Prisma,
  SourceType,
} from '@prisma/client';
import request from 'supertest';
import { SYNCNOTES_ACTOR_IDENTITY_RESOLVER } from './domain/material-access.types.js';
import type { SyncnotesActorIdentityResolver } from './domain/material-access.types.js';
import { PrismaService } from './infrastructure/prisma.service.js';
import {
  SYNCNOTES_IMPORT_JOB_EXECUTOR,
  SyncnotesImportWorker,
  defaultExecuteImportJob,
} from './infrastructure/import-worker.service.js';
import { SyncnotesModule } from './syncnotes.module.js';

interface StoredOwner {
  id: string;
  externalId: string;
  displayName: string | null;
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

interface StoredPermission {
  id: string;
  materialId: string;
  granteeId: string;
  audience: AudienceType;
  role: PermissionRole;
  createdAt: Date;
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

function createInMemoryMaterialListStore() {
  const owners = new Map<string, StoredOwner>();
  const materials = new Map<string, StoredMaterial>();
  const sources = new Map<string, StoredSource>();
  const versions = new Map<string, StoredVersion>();
  const permissions = new Map<string, StoredPermission>();

  const seedOwner = (externalId: string): StoredOwner => {
    const owner: StoredOwner = {
      id: randomUUID(),
      externalId,
      displayName: externalId,
    };
    owners.set(owner.id, owner);
    return owner;
  };

  const seedMaterial = (params: {
    id?: string;
    ownerId: string;
    subjectId: string;
    periodId: string;
    title: string;
    visibility?: MaterialVisibility;
    status?: MaterialStatus;
    createdAt?: Date;
    updatedAt?: Date;
    format?: 'pdf' | 'xlsx';
    sourceType?: SourceType;
    documentId?: string;
    fileName?: string;
    fileSize?: number;
    purpose?: string;
    versionNumber?: number;
    versionStatus?: MaterialVersionStatus;
  }): StoredMaterial => {
    const createdAt = params.createdAt ?? new Date();
    const updatedAt = params.updatedAt ?? createdAt;
    const material: StoredMaterial = {
      id: params.id ?? randomUUID(),
      ownerId: params.ownerId,
      subjectId: params.subjectId,
      periodId: params.periodId,
      title: params.title,
      visibility: params.visibility ?? MaterialVisibility.PRIVATE,
      status: params.status ?? MaterialStatus.ACTIVE,
      retentionUntil: null,
      createdAt,
      updatedAt,
    };
    materials.set(material.id, material);

    if (params.format !== undefined || params.documentId !== undefined) {
      const format = params.format ?? 'pdf';
      const source: StoredSource = {
        id: randomUUID(),
        materialId: material.id,
        sourceType: params.sourceType ?? SourceType.EXTERNAL_REFERENCE,
        reference: params.documentId ?? `doc-${material.id}`,
        label: format,
        metadata: {
          format,
          fileName: params.fileName ?? `${material.title}.${format}`,
          fileSize: params.fileSize ?? 4096,
          purpose: params.purpose ?? 'study',
        },
        createdAt,
      };
      sources.set(source.id, source);
    }

    if (
      params.versionNumber !== undefined ||
      params.versionStatus !== undefined
    ) {
      const version: StoredVersion = {
        id: randomUUID(),
        materialId: material.id,
        versionNumber: params.versionNumber ?? 1,
        status: params.versionStatus ?? MaterialVersionStatus.READY,
        checksum: `chk-${material.id}`,
        createdAt,
      };
      versions.set(version.id, version);
    }

    return material;
  };

  const grantViewer = (materialId: string, granteeId: string) => {
    const permission: StoredPermission = {
      id: randomUUID(),
      materialId,
      granteeId,
      audience: AudienceType.USER,
      role: PermissionRole.VIEWER,
      createdAt: new Date(),
    };
    permissions.set(permission.id, permission);
    return permission;
  };

  const getMaterialSources = (materialId: string) =>
    [...sources.values()]
      .filter((s) => s.materialId === materialId)
      .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());

  const getMaterialVersions = (materialId: string) =>
    [...versions.values()]
      .filter((v) => v.materialId === materialId)
      .sort((a, b) => b.versionNumber - a.versionNumber);

  const getMaterialPermissions = (materialId: string) =>
    [...permissions.values()].filter((p) => p.materialId === materialId);

  const matchesWhere = (
    material: StoredMaterial,
    where?: Prisma.StudyMaterialWhereInput,
  ): boolean => {
    if (!where) {
      return true;
    }

    if (where.AND) {
      const andList = Array.isArray(where.AND) ? where.AND : [where.AND];
      if (!andList.every((clause) => matchesWhere(material, clause))) {
        return false;
      }
    }

    if (where.OR) {
      if (!where.OR.some((clause) => matchesWhere(material, clause))) {
        return false;
      }
    }

    if (where.NOT) {
      const notClauses = Array.isArray(where.NOT) ? where.NOT : [where.NOT];
      if (notClauses.some((clause) => matchesWhere(material, clause))) {
        return false;
      }
    }

    if (where.status !== undefined && material.status !== where.status) {
      return false;
    }

    if (where.ownerId !== undefined) {
      if (typeof where.ownerId === 'string') {
        if (material.ownerId !== where.ownerId) {
          return false;
        }
      } else if (
        typeof where.ownerId === 'object' &&
        where.ownerId !== null &&
        'not' in where.ownerId &&
        typeof where.ownerId.not === 'string'
      ) {
        if (material.ownerId === where.ownerId.not) {
          return false;
        }
      }
    }

    if (
      where.subjectId !== undefined &&
      typeof where.subjectId === 'string' &&
      material.subjectId !== where.subjectId
    ) {
      return false;
    }

    if (
      where.periodId !== undefined &&
      typeof where.periodId === 'string' &&
      material.periodId !== where.periodId
    ) {
      return false;
    }

    if (where.id !== undefined && !matchesStringFilter(material.id, where.id)) {
      return false;
    }

    if (
      where.title !== undefined &&
      !matchesStringFilter(material.title, where.title)
    ) {
      return false;
    }

    if (
      where.createdAt !== undefined &&
      !matchesDateFilter(material.createdAt, where.createdAt)
    ) {
      return false;
    }

    if (
      where.updatedAt !== undefined &&
      !matchesDateFilter(material.updatedAt, where.updatedAt)
    ) {
      return false;
    }

    if (where.permissions?.some) {
      const cond = where.permissions.some;
      const matPerms = getMaterialPermissions(material.id);
      const matched = matPerms.some(
        (perm) =>
          (cond.granteeId === undefined || perm.granteeId === cond.granteeId) &&
          (cond.audience === undefined || perm.audience === cond.audience) &&
          (cond.role === undefined || perm.role === cond.role),
      );
      if (!matched) {
        return false;
      }
    }

    if (where.sources?.some) {
      const cond = where.sources.some;
      const matSources = getMaterialSources(material.id);
      const matched = matSources.some((src) => {
        if (
          cond.sourceType !== undefined &&
          src.sourceType !== cond.sourceType
        ) {
          return false;
        }
        if (
          cond.reference !== undefined &&
          typeof cond.reference === 'string' &&
          src.reference !== cond.reference
        ) {
          return false;
        }
        if (cond.label !== undefined) {
          if (src.label === null) {
            return false;
          }
          if (!matchesStringFilter(src.label, cond.label)) {
            return false;
          }
        }
        return true;
      });
      if (!matched) {
        return false;
      }
    }

    if (where.versions?.some) {
      const cond = where.versions.some;
      const matVersions = getMaterialVersions(material.id);
      const matched = matVersions.some((ver) => {
        if (cond.status === undefined) {
          return true;
        }
        if (
          typeof cond.status === 'object' &&
          cond.status !== null &&
          'not' in cond.status
        ) {
          return ver.status !== cond.status.not;
        }
        return ver.status === cond.status;
      });
      if (!matched) {
        return false;
      }
    }

    if (where.versions?.every) {
      const cond = where.versions.every;
      const matVersions = getMaterialVersions(material.id);
      const matched = matVersions.every(
        (ver) => cond.status === undefined || ver.status === cond.status,
      );
      if (!matched) {
        return false;
      }
    }

    return true;
  };

  let lastFindManyArgs: Prisma.StudyMaterialFindManyArgs | null = null;
  let findManyCalls = 0;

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
      findMany: async (args: Prisma.StudyMaterialFindManyArgs) => {
        findManyCalls += 1;
        lastFindManyArgs = args;

        let result = [...materials.values()].filter((mat) =>
          matchesWhere(mat, args.where),
        );

        const orderByList = Array.isArray(args.orderBy)
          ? args.orderBy
          : args.orderBy
            ? [args.orderBy]
            : [];

        result.sort((a, b) => {
          for (const orderSpec of orderByList) {
            if (orderSpec.createdAt) {
              const diff = a.createdAt.getTime() - b.createdAt.getTime();
              if (diff !== 0) {
                return orderSpec.createdAt === 'asc' ? diff : -diff;
              }
            }
            if (orderSpec.updatedAt) {
              const diff = a.updatedAt.getTime() - b.updatedAt.getTime();
              if (diff !== 0) {
                return orderSpec.updatedAt === 'asc' ? diff : -diff;
              }
            }
            if (orderSpec.title) {
              const diff =
                a.title < b.title ? -1 : a.title > b.title ? 1 : 0;
              if (diff !== 0) {
                return orderSpec.title === 'asc' ? diff : -diff;
              }
            }
            if (orderSpec.id) {
              const diff = a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
              if (diff !== 0) {
                return orderSpec.id === 'asc' ? diff : -diff;
              }
            }
          }
          return 0;
        });

        if (args.take !== undefined) {
          result = result.slice(0, args.take);
        }

        return result.map((mat) => ({
          ...mat,
          owner: owners.get(mat.ownerId)!,
          sources: getMaterialSources(mat.id).slice(0, 1),
          versions: getMaterialVersions(mat.id).slice(0, 1),
        }));
      },
      create: async ({ data }: { data: any }) => {
        const material = seedMaterial({
          ownerId: data.ownerId,
          subjectId: data.subjectId,
          periodId: data.periodId,
          title: data.title,
          visibility: data.visibility,
          status: data.status,
          format: data.sources?.create?.label ?? 'pdf',
          sourceType:
            data.sources?.create?.sourceType ?? SourceType.EXTERNAL_REFERENCE,
          documentId: data.sources?.create?.reference ?? undefined,
        });
        return {
          ...material,
          operations: [
            {
              id: randomUUID(),
              status: 'QUEUED',
              retentionUntil: data.operations?.create?.retentionUntil ?? null,
            },
          ],
        };
      },
    },
    processingOperation: {
      updateMany: async () => ({ count: 0 }),
      findUnique: async () => null,
    },
  };

  return {
    prisma,
    seedOwner,
    seedMaterial,
    grantViewer,
    getFindManyCalls: () => findManyCalls,
    getLastFindManyArgs: () => lastFindManyArgs,
  };
}

function matchesStringFilter(
  actual: string,
  filter: string | Prisma.StringFilter<'StudyMaterial'> | Prisma.StringNullableFilter<'Source'>,
): boolean {
  if (typeof filter === 'string') {
    return actual === filter;
  }
  const insensitive = filter.mode === 'insensitive';
  const targetActual = insensitive ? actual.toLowerCase() : actual;

  if (typeof filter.equals === 'string') {
    const targetEquals = insensitive
      ? filter.equals.toLowerCase()
      : filter.equals;
    if (targetActual !== targetEquals) {
      return false;
    }
  }
  if (typeof filter.contains === 'string') {
    const targetContains = insensitive
      ? filter.contains.toLowerCase()
      : filter.contains;
    if (!targetActual.includes(targetContains)) {
      return false;
    }
  }
  if (typeof filter.lt === 'string' && !(actual < filter.lt)) {
    return false;
  }
  if (typeof filter.gt === 'string' && !(actual > filter.gt)) {
    return false;
  }
  return true;
}

function matchesDateFilter(
  actual: Date,
  filter: Date | string | Prisma.DateTimeFilter<'StudyMaterial'>,
): boolean {
  if (filter instanceof Date) {
    return actual.getTime() === filter.getTime();
  }
  if (typeof filter === 'string') {
    return actual.getTime() === new Date(filter).getTime();
  }
  const time = actual.getTime();
  if (filter.lt !== undefined && !(time < new Date(filter.lt).getTime())) {
    return false;
  }
  if (filter.gt !== undefined && !(time > new Date(filter.gt).getTime())) {
    return false;
  }
  if (filter.equals !== undefined && time !== new Date(filter.equals).getTime()) {
    return false;
  }
  return true;
}

describe('SyncNotes GET /api/v1/syncnotes/materials HTTP & unit tests (SN-11)', () => {
  it('should reject with 401 or 403 before filters/limit/cursor when identity is missing or conflicting', async () => {
    const store = createInMemoryMaterialListStore();
    const owner = store.seedOwner('owner-auth-test');

    const moduleFixture = await Test.createTestingModule({
      imports: [SyncnotesModule],
    })
      .overrideProvider(PrismaService)
      .useValue(store.prisma)
      .compile();

    const app = moduleFixture.createNestApplication();
    await app.init();

    try {
      // Missing identity even with invalid limit & tampered cursor -> 401 first
      await request(app.getHttpServer())
        .get('/api/v1/syncnotes/materials')
        .query({ limit: '999', cursor: 'tampered-cursor' })
        .expect(401)
        .expect((res) => {
          expect(res.body.code).toBe('AUTHENTICATION_REQUIRED');
        });

      // Client scopes alone never authenticate
      await request(app.getHttpServer())
        .get('/api/v1/syncnotes/materials')
        .set('x-syncnotes-scope', 'syncnotes:read')
        .expect(401)
        .expect((res) => {
          expect(res.body.code).toBe('AUTHENTICATION_REQUIRED');
        });

      // Unknown actor -> 403
      await request(app.getHttpServer())
        .get('/api/v1/syncnotes/materials')
        .set('x-owner-id', 'nonexistent-user')
        .expect(403)
        .expect((res) => {
          expect(res.body.code).toBe('MATERIAL_NOT_AUTHORIZED');
        });

      // Conflicting header and query actor IDs -> 403
      await request(app.getHttpServer())
        .get('/api/v1/syncnotes/materials')
        .set('x-owner-id', owner.id)
        .query({ ownerId: 'other-owner' })
        .expect(403)
        .expect((res) => {
          expect(res.body.code).toBe('MATERIAL_NOT_AUTHORIZED');
        });

      // Repeated ownerId query parameter -> 403
      await request(app.getHttpServer())
        .get('/api/v1/syncnotes/materials?ownerId=a&ownerId=b')
        .expect(403)
        .expect((res) => {
          expect(res.body.code).toBe('MATERIAL_NOT_AUTHORIZED');
        });

      expect(store.getFindManyCalls()).toBe(0);
    } finally {
      await app.close();
    }
  });

  it('should paginate without duplicates with default limit 20 and reject invalid limits when listing materials', async () => {
    const store = createInMemoryMaterialListStore();
    const owner = store.seedOwner('owner-pagination');
    const sharedTimestamp = new Date('2026-12-12T12:00:00.000Z');

    // Create 25 materials with deterministic UUIDs, including identical timestamps to exercise tie-breaking
    for (let i = 1; i <= 25; i += 1) {
      const hex = i.toString(16).padStart(12, '0');
      const createdAt =
        i <= 5
          ? sharedTimestamp
          : new Date(sharedTimestamp.getTime() + i * 1000);
      store.seedMaterial({
        id: `00000000-0000-4000-8000-${hex}`,
        ownerId: owner.id,
        subjectId: 'subject-calculo-1',
        periodId: 'period-2026-1',
        title: `Material ${String(i).padStart(2, '0')}`,
        format: i % 2 === 0 ? 'xlsx' : 'pdf',
        createdAt,
        versionNumber: 1,
        versionStatus: MaterialVersionStatus.READY,
      });
    }

    const moduleFixture = await Test.createTestingModule({
      imports: [SyncnotesModule],
    })
      .overrideProvider(PrismaService)
      .useValue(store.prisma)
      .compile();

    const app = moduleFixture.createNestApplication();
    await app.init();

    try {
      // Default limit = 20
      const page1Default = await request(app.getHttpServer())
        .get('/api/v1/syncnotes/materials')
        .set('x-owner-id', owner.id)
        .expect(200);

      expect(page1Default.body.data.items).toHaveLength(20);
      expect(page1Default.body.data.hasMore).toBe(true);
      expect(typeof page1Default.body.data.nextCursor).toBe('string');

      const page2Default = await request(app.getHttpServer())
        .get('/api/v1/syncnotes/materials')
        .set('x-owner-id', owner.id)
        .query({ cursor: page1Default.body.data.nextCursor })
        .expect(200);

      expect(page2Default.body.data.items).toHaveLength(5);
      expect(page2Default.body.data.hasMore).toBe(false);
      expect(page2Default.body.data.nextCursor).toBeNull();

      // Verify zero duplicates and full coverage across both pages (including all 5 tied-timestamp items)
      const combinedIds = [
        ...page1Default.body.data.items.map((item: { materialId: string }) => item.materialId),
        ...page2Default.body.data.items.map((item: { materialId: string }) => item.materialId),
      ];
      expect(new Set(combinedIds).size).toBe(25);
      expect(combinedIds).toHaveLength(25);

      // Verify boundary limits 1 and 100
      const limitOne = await request(app.getHttpServer())
        .get('/api/v1/syncnotes/materials')
        .set('x-owner-id', owner.externalId)
        .query({ limit: 1 })
        .expect(200);
      expect(limitOne.body.data.items).toHaveLength(1);
      expect(limitOne.body.data.hasMore).toBe(true);

      const limitMax = await request(app.getHttpServer())
        .get('/api/v1/syncnotes/materials')
        .query({ ownerId: owner.id, limit: 100 })
        .expect(200);
      expect(limitMax.body.data.items).toHaveLength(25);
      expect(limitMax.body.data.hasMore).toBe(false);
      expect(limitMax.body.data.nextCursor).toBeNull();

      // Invalid limits rejected with 422
      for (const badLimit of ['0', '-2', '101', '1.5', 'invalid']) {
        await request(app.getHttpServer())
          .get('/api/v1/syncnotes/materials')
          .set('x-owner-id', owner.id)
          .query({ limit: badLimit })
          .expect(422)
          .expect((res) => {
            expect(res.body.code).toBe('INVALID_LIMIT');
          });
      }
    } finally {
      await app.close();
    }
  });

  it('should apply AND filters, enforce access rules, and reject tampered or mismatched cursors when listing materials', async () => {
    const store = createInMemoryMaterialListStore();
    const ownerA = store.seedOwner('owner-a');
    const viewerB = store.seedOwner('viewer-b');
    const intruderC = store.seedOwner('intruder-c');

    const m1 = store.seedMaterial({
      ownerId: ownerA.id,
      subjectId: 'subject-calculo-1',
      periodId: 'period-2026-1',
      title: 'Cálculo I - Límites PDF',
      format: 'pdf',
      documentId: 'doc-calc-1',
      createdAt: new Date('2026-12-12T10:01:00.000Z'),
      versionNumber: 1,
      versionStatus: MaterialVersionStatus.READY,
    });
    const m2 = store.seedMaterial({
      ownerId: ownerA.id,
      subjectId: 'subject-calculo-1',
      periodId: 'period-2026-1',
      title: 'Cálculo I - Derivadas PDF',
      format: 'pdf',
      documentId: 'doc-calc-2',
      createdAt: new Date('2026-12-12T10:02:00.000Z'),
      versionNumber: 2,
      versionStatus: MaterialVersionStatus.READY,
    });
    const m3 = store.seedMaterial({
      ownerId: ownerA.id,
      subjectId: 'subject-calculo-1',
      periodId: 'period-2026-1',
      title: 'Cálculo I - Ejercicios Excel',
      format: 'xlsx',
      documentId: 'doc-calc-xlsx',
      createdAt: new Date('2026-12-12T10:03:00.000Z'),
      versionNumber: 1,
      versionStatus: MaterialVersionStatus.PROCESSING,
    });
    const m4 = store.seedMaterial({
      ownerId: ownerA.id,
      subjectId: 'subject-fisica-1',
      periodId: 'period-2026-2',
      title: 'Física I - Cinemática',
      format: 'pdf',
      visibility: MaterialVisibility.SHARED, // SHARED without permission still must NOT be visible to intruderC
      createdAt: new Date('2026-12-12T10:04:00.000Z'),
      versionNumber: 1,
      versionStatus: MaterialVersionStatus.READY,
    });
    const mArchived = store.seedMaterial({
      ownerId: ownerA.id,
      subjectId: 'subject-calculo-1',
      periodId: 'period-2026-1',
      title: 'Cálculo I - Archivado',
      format: 'pdf',
      status: MaterialStatus.ARCHIVED,
      createdAt: new Date('2026-12-12T10:05:00.000Z'),
    });
    const mRevoked = store.seedMaterial({
      ownerId: ownerA.id,
      subjectId: 'subject-calculo-1',
      periodId: 'period-2026-1',
      title: 'Cálculo I - Revocado',
      format: 'pdf',
      status: MaterialStatus.REVOKED,
      createdAt: new Date('2026-12-12T10:06:00.000Z'),
    });

    // Grant viewerB explicit VIEWER permission on m1, mArchived, and mRevoked
    store.grantViewer(m1.id, viewerB.id);
    store.grantViewer(mArchived.id, viewerB.id);
    store.grantViewer(mRevoked.id, viewerB.id);

    // viewerB also owns one private material
    const mViewerOwn = store.seedMaterial({
      ownerId: viewerB.id,
      subjectId: 'subject-calculo-1',
      periodId: 'period-2026-1',
      title: 'Notas propias de Viewer B',
      format: 'pdf',
      createdAt: new Date('2026-12-12T10:07:00.000Z'),
      versionNumber: 1,
      versionStatus: MaterialVersionStatus.READY,
    });

    const moduleFixture = await Test.createTestingModule({
      imports: [SyncnotesModule],
    })
      .overrideProvider(PrismaService)
      .useValue(store.prisma)
      .compile();

    const app = moduleFixture.createNestApplication();
    await app.init();

    try {
      // 1. Owner A sees only their 4 ACTIVE materials (never ARCHIVED, REVOKED, or viewerB's material)
      const ownerAll = await request(app.getHttpServer())
        .get('/api/v1/syncnotes/materials')
        .set('x-owner-id', ownerA.id)
        .expect(200);

      expect(
        ownerAll.body.data.items.map((item: { materialId: string }) => item.materialId),
      ).toEqual([m4.id, m3.id, m2.id, m1.id]);
      expect(
        ownerAll.body.data.items.every(
          (item: { accessRole: string; status: string }) =>
            item.accessRole === 'OWNER' && item.status === 'ACTIVE',
        ),
      ).toBe(true);

      // 2. Combinable AND filters: subjectId + periodId + format + versionStatus + search
      const filteredPage1 = await request(app.getHttpServer())
        .get('/api/v1/syncnotes/materials')
        .set('x-owner-id', ownerA.id)
        .query({
          subjectId: 'subject-calculo-1',
          periodId: 'period-2026-1',
          format: 'pdf',
          versionStatus: 'ready',
          limit: 1,
        })
        .expect(200);

      expect(filteredPage1.body.data.items).toHaveLength(1);
      expect(filteredPage1.body.data.items[0].materialId).toBe(m2.id);
      expect(filteredPage1.body.data.hasMore).toBe(true);
      const cursorForOwnerA = filteredPage1.body.data.nextCursor as string;

      // Page 2 with same filters returns m1 and no duplicates
      const filteredPage2 = await request(app.getHttpServer())
        .get('/api/v1/syncnotes/materials')
        .set('x-owner-id', ownerA.id)
        .query({
          subjectId: 'subject-calculo-1',
          periodId: 'period-2026-1',
          format: 'pdf',
          versionStatus: 'ready',
          limit: 1,
          cursor: cursorForOwnerA,
        })
        .expect(200);

      expect(filteredPage2.body.data.items).toHaveLength(1);
      expect(filteredPage2.body.data.items[0].materialId).toBe(m1.id);
      expect(filteredPage2.body.data.hasMore).toBe(false);
      expect(filteredPage2.body.data.nextCursor).toBeNull();

      // 3. Cursor tampering -> 422 INVALID_CURSOR
      const tamperedCursor =
        cursorForOwnerA.slice(0, -2) +
        (cursorForOwnerA.endsWith('AA') ? 'BB' : 'AA');
      await request(app.getHttpServer())
        .get('/api/v1/syncnotes/materials')
        .set('x-owner-id', ownerA.id)
        .query({
          subjectId: 'subject-calculo-1',
          periodId: 'period-2026-1',
          format: 'pdf',
          versionStatus: 'ready',
          cursor: tamperedCursor,
        })
        .expect(422)
        .expect((res) => {
          expect(res.body.code).toBe('INVALID_CURSOR');
        });

      // 4. Filter change with existing cursor -> 422 CURSOR_STATE_MISMATCH
      await request(app.getHttpServer())
        .get('/api/v1/syncnotes/materials')
        .set('x-owner-id', ownerA.id)
        .query({
          subjectId: 'subject-calculo-1',
          periodId: 'period-2026-1',
          format: 'xlsx',
          versionStatus: 'ready',
          cursor: cursorForOwnerA,
        })
        .expect(422)
        .expect((res) => {
          expect(res.body.code).toBe('CURSOR_STATE_MISMATCH');
        });

      // 5. Sort order change with existing cursor -> 422 CURSOR_STATE_MISMATCH
      await request(app.getHttpServer())
        .get('/api/v1/syncnotes/materials')
        .set('x-owner-id', ownerA.id)
        .query({
          subjectId: 'subject-calculo-1',
          periodId: 'period-2026-1',
          format: 'pdf',
          versionStatus: 'ready',
          sortOrder: 'asc',
          cursor: cursorForOwnerA,
        })
        .expect(422)
        .expect((res) => {
          expect(res.body.code).toBe('CURSOR_STATE_MISMATCH');
        });

      // 6. Actor change (viewerB tries to use ownerA's cursor) -> 403 CURSOR_ACTOR_MISMATCH
      await request(app.getHttpServer())
        .get('/api/v1/syncnotes/materials')
        .set('x-owner-id', viewerB.id)
        .query({
          subjectId: 'subject-calculo-1',
          periodId: 'period-2026-1',
          format: 'pdf',
          versionStatus: 'ready',
          cursor: cursorForOwnerA,
        })
        .expect(403)
        .expect((res) => {
          expect(res.body.code).toBe('CURSOR_ACTOR_MISMATCH');
        });

      // 7. Viewer B sees own ACTIVE material (OWNER) + granted ACTIVE m1 (VIEWER), NOT ARCHIVED/REVOKED/m2/m3/m4
      const viewerAll = await request(app.getHttpServer())
        .get('/api/v1/syncnotes/materials')
        .set('x-owner-id', viewerB.externalId)
        .expect(200);

      expect(
        viewerAll.body.data.items.map(
          (item: { materialId: string; accessRole: string }) => ({
            materialId: item.materialId,
            accessRole: item.accessRole,
          }),
        ),
      ).toEqual([
        { materialId: mViewerOwn.id, accessRole: 'OWNER' },
        { materialId: m1.id, accessRole: 'VIEWER' },
      ]);

      // accessRole=viewer narrows to shared-with-me material only
      const viewerSharedOnly = await request(app.getHttpServer())
        .get('/api/v1/syncnotes/materials')
        .set('x-owner-id', viewerB.id)
        .query({ accessRole: 'viewer' })
        .expect(200);
      expect(
        viewerSharedOnly.body.data.items.map((i: { materialId: string }) => i.materialId),
      ).toEqual([m1.id]);

      // 8. Intruder C sees ZERO materials (even when filtering by ownerA's documentId or subjectId of SHARED material)
      const intruderFiltered = await request(app.getHttpServer())
        .get('/api/v1/syncnotes/materials')
        .set('x-owner-id', intruderC.id)
        .set('x-syncnotes-scope', 'syncnotes:read')
        .query({ subjectId: 'subject-fisica-1' })
        .expect(200);

      expect(intruderFiltered.body.data).toEqual({
        items: [],
        nextCursor: null,
        hasMore: false,
      });

      // 9. Route coexistence: POST /api/v1/syncnotes/materials/import does not conflict with GET /api/v1/syncnotes/materials
      await request(app.getHttpServer())
        .post('/api/v1/syncnotes/materials/import')
        .send({
          documentId: 'doc-coexistence-01',
          ownerId: ownerA.id,
          subjectId: 'subject-calculo-1',
          periodId: 'period-2026-1',
          purpose: 'study',
          fileName: 'coexistence.pdf',
          fileSize: 4096,
          mediaType: 'application/pdf',
          extension: '.pdf',
        })
        .expect(202);
    } finally {
      await app.close();
    }
  });

  it('should resolve actor via SYNCNOTES_ACTOR_IDENTITY_RESOLVER when custom resolver is injected', async () => {
    const store = createInMemoryMaterialListStore();
    const owner = store.seedOwner('delegated-owner');
    const material = store.seedMaterial({
      ownerId: owner.id,
      subjectId: 'subject-redes',
      periodId: 'period-2026-1',
      title: 'Redes de Computadoras',
      format: 'pdf',
    });

    const customResolver: SyncnotesActorIdentityResolver = {
      resolveActor: () => ({
        ownerId: owner.id,
        externalId: owner.externalId,
        displayName: 'Delegated User',
        scopes: ['syncnotes:read'],
      }),
    };

    const moduleFixture = await Test.createTestingModule({
      imports: [SyncnotesModule],
    })
      .overrideProvider(PrismaService)
      .useValue(store.prisma)
      .overrideProvider(SYNCNOTES_ACTOR_IDENTITY_RESOLVER)
      .useValue(customResolver)
      .compile();

    const app = moduleFixture.createNestApplication();
    await app.init();

    try {
      const response = await request(app.getHttpServer())
        .get('/api/v1/syncnotes/materials')
        .expect(200);

      expect(response.body.data.items).toHaveLength(1);
      expect(response.body.data.items[0].materialId).toBe(material.id);
    } finally {
      await app.close();
    }
  });
});

const databaseSuite = process.env.DATABASE_URL ? describe : describe.skip;

databaseSuite(
  'SyncNotes GET /api/v1/syncnotes/materials PostgreSQL integration (SN-11)',
  () => {
    it(
      'should paginate, filter, validate cursors, and enforce isolation when run on PostgreSQL',
      async () => {
        const moduleFixture = await Test.createTestingModule({
          imports: [SyncnotesModule],
        })
          // The imported document is fictitious: the real pipeline cannot read it, so it
          // would mark the version FAILED and hide the material from the list.
          .overrideProvider(SYNCNOTES_IMPORT_JOB_EXECUTOR)
          .useValue({ execute: defaultExecuteImportJob })
          .compile();

        const app = moduleFixture.createNestApplication();
        await app.init();

        const prisma = moduleFixture.get(PrismaService);
        const worker = moduleFixture.get(SyncnotesImportWorker);

        const createdMaterialIds: string[] = [];
        const createdOwnerIds: string[] = [];
        const runTag = `sn11-${randomUUID().slice(0, 8)}`;

        try {
          const ownerA = await prisma.owner.create({
            data: { externalId: `${runTag}-owner-a`, displayName: 'Owner A' },
          });
          const viewerB = await prisma.owner.create({
            data: { externalId: `${runTag}-viewer-b`, displayName: 'Viewer B' },
          });
          const intruderC = await prisma.owner.create({
            data: {
              externalId: `${runTag}-intruder-c`,
              displayName: 'Intruder C',
            },
          });
          createdOwnerIds.push(ownerA.id, viewerB.id, intruderC.id);

          const subjCalc = `${runTag}-subject-calc`;
          const subjPhys = `${runTag}-subject-phys`;
          const period1 = `${runTag}-period-1`;
          const period2 = `${runTag}-period-2`;

          const tiedTime = new Date('2026-12-12T15:00:00.000Z');

          // Seed 5 ACTIVE materials for ownerA (3 sharing exact tiedTime for deterministic tie-breaker verification)
          const seededSpecs = [
            {
              title: 'Alpha Cálculo Guía 1',
              subjectId: subjCalc,
              periodId: period1,
              format: 'pdf',
              sourceType: SourceType.EXTERNAL_REFERENCE,
              documentId: `${runTag}-doc-1`,
              createdAt: tiedTime,
              versionStatus: MaterialVersionStatus.READY,
              visibility: MaterialVisibility.PRIVATE,
              status: MaterialStatus.ACTIVE,
            },
            {
              title: 'Beta Cálculo Guía 2',
              subjectId: subjCalc,
              periodId: period1,
              format: 'pdf',
              sourceType: SourceType.EXTERNAL_REFERENCE,
              documentId: `${runTag}-doc-2`,
              createdAt: tiedTime,
              versionStatus: MaterialVersionStatus.READY,
              visibility: MaterialVisibility.PRIVATE,
              status: MaterialStatus.ACTIVE,
            },
            {
              title: 'Gamma Cálculo Tabla Excel',
              subjectId: subjCalc,
              periodId: period1,
              format: 'xlsx',
              sourceType: SourceType.UPLOAD,
              documentId: `${runTag}-doc-3`,
              createdAt: tiedTime,
              versionStatus: MaterialVersionStatus.PROCESSING,
              visibility: MaterialVisibility.PRIVATE,
              status: MaterialStatus.ACTIVE,
            },
            {
              title: 'Delta Cálculo Guía 3',
              subjectId: subjCalc,
              periodId: period2,
              format: 'pdf',
              sourceType: SourceType.EXTERNAL_REFERENCE,
              documentId: `${runTag}-doc-4`,
              createdAt: new Date('2026-12-12T15:05:00.000Z'),
              versionStatus: MaterialVersionStatus.READY,
              visibility: MaterialVisibility.SHARED,
              status: MaterialStatus.ACTIVE,
            },
            {
              title: 'Epsilon Física Apuntes',
              subjectId: subjPhys,
              periodId: period1,
              format: 'pdf',
              sourceType: SourceType.EXTERNAL_REFERENCE,
              documentId: `${runTag}-doc-5`,
              createdAt: new Date('2026-12-12T15:10:00.000Z'),
              versionStatus: MaterialVersionStatus.READY,
              visibility: MaterialVisibility.SHARED,
              status: MaterialStatus.ACTIVE,
            },
          ];

          const activeOwnerMaterials: Array<{ id: string; title: string }> = [];
          for (const spec of seededSpecs) {
            const mat = await prisma.studyMaterial.create({
              data: {
                ownerId: ownerA.id,
                subjectId: spec.subjectId,
                periodId: spec.periodId,
                title: spec.title,
                visibility: spec.visibility,
                status: spec.status,
                createdAt: spec.createdAt,
                updatedAt: spec.createdAt,
                sources: {
                  create: {
                    sourceType: spec.sourceType,
                    reference: spec.documentId,
                    label: spec.format,
                    metadata: {
                      format: spec.format,
                      fileName: `${spec.documentId}.${spec.format}`,
                      fileSize: 8192,
                      purpose: 'study',
                    },
                  },
                },
                versions: {
                  create: {
                    versionNumber: 1,
                    status: spec.versionStatus,
                  },
                },
              },
            });
            createdMaterialIds.push(mat.id);
            activeOwnerMaterials.push({ id: mat.id, title: mat.title });
          }

          // Seed ARCHIVED and REVOKED materials for ownerA (both also granted to viewerB)
          const archivedMat = await prisma.studyMaterial.create({
            data: {
              ownerId: ownerA.id,
              subjectId: subjCalc,
              periodId: period1,
              title: 'Zeta Cálculo Archivado',
              visibility: MaterialVisibility.PRIVATE,
              status: MaterialStatus.ARCHIVED,
              createdAt: new Date('2026-12-12T15:20:00.000Z'),
            },
          });
          const revokedMat = await prisma.studyMaterial.create({
            data: {
              ownerId: ownerA.id,
              subjectId: subjCalc,
              periodId: period1,
              title: 'Omega Cálculo Revocado',
              visibility: MaterialVisibility.PRIVATE,
              status: MaterialStatus.REVOKED,
              createdAt: new Date('2026-12-12T15:25:00.000Z'),
            },
          });
          createdMaterialIds.push(archivedMat.id, revokedMat.id);

          // Grant viewerB explicit VIEWER permission on activeOwnerMaterials[0], archivedMat, and revokedMat
          const sharedActiveId = activeOwnerMaterials[0]!.id;
          await prisma.materialPermission.createMany({
            data: [
              {
                materialId: sharedActiveId,
                granteeId: viewerB.id,
                audience: AudienceType.USER,
                role: PermissionRole.VIEWER,
              },
              {
                materialId: archivedMat.id,
                granteeId: viewerB.id,
                audience: AudienceType.USER,
                role: PermissionRole.VIEWER,
              },
              {
                materialId: revokedMat.id,
                granteeId: viewerB.id,
                audience: AudienceType.USER,
                role: PermissionRole.VIEWER,
              },
            ],
          });

          // 1. Multi-page traversal (3 pages with limit=2 across 5 ACTIVE materials, including 3 tied timestamps)
          const page1 = await request(app.getHttpServer())
            .get('/api/v1/syncnotes/materials')
            .set('x-owner-id', ownerA.id)
            .query({ limit: 2 })
            .expect(200);

          expect(page1.body.data.items).toHaveLength(2);
          expect(page1.body.data.hasMore).toBe(true);
          expect(typeof page1.body.data.nextCursor).toBe('string');

          const page2 = await request(app.getHttpServer())
            .get('/api/v1/syncnotes/materials')
            .set('x-owner-id', ownerA.id)
            .query({ limit: 2, cursor: page1.body.data.nextCursor })
            .expect(200);

          expect(page2.body.data.items).toHaveLength(2);
          expect(page2.body.data.hasMore).toBe(true);
          expect(typeof page2.body.data.nextCursor).toBe('string');

          const page3 = await request(app.getHttpServer())
            .get('/api/v1/syncnotes/materials')
            .set('x-owner-id', ownerA.id)
            .query({ limit: 2, cursor: page2.body.data.nextCursor })
            .expect(200);

          expect(page3.body.data.items).toHaveLength(1);
          expect(page3.body.data.hasMore).toBe(false);
          expect(page3.body.data.nextCursor).toBeNull();

          const seenIds = [
            ...page1.body.data.items,
            ...page2.body.data.items,
            ...page3.body.data.items,
          ].map((item: { materialId: string }) => item.materialId);

          // Exact 5 ACTIVE materials, zero duplicates, no ARCHIVED or REVOKED
          expect(seenIds).toHaveLength(5);
          expect(new Set(seenIds).size).toBe(5);
          expect(seenIds).not.toContain(archivedMat.id);
          expect(seenIds).not.toContain(revokedMat.id);
          expect(new Set(seenIds)).toEqual(
            new Set(activeOwnerMaterials.map((m) => m.id)),
          );

          // 2. Combinable AND filters in PostgreSQL
          const andFiltered = await request(app.getHttpServer())
            .get('/api/v1/syncnotes/materials')
            .set('x-owner-id', ownerA.externalId)
            .query({
              subjectId: subjCalc,
              periodId: period1,
              format: 'pdf',
              search: 'guía',
              versionStatus: 'ready',
              sortBy: 'title',
              sortOrder: 'asc',
            })
            .expect(200);

          expect(
            andFiltered.body.data.items.map((i: { title: string }) => i.title),
          ).toEqual(['Alpha Cálculo Guía 1', 'Beta Cálculo Guía 2']);
          expect(andFiltered.body.data.hasMore).toBe(false);
          expect(andFiltered.body.data.nextCursor).toBeNull();

          // Filter by xlsx + UPLOAD
          const xlsxFiltered = await request(app.getHttpServer())
            .get('/api/v1/syncnotes/materials')
            .set('x-owner-id', ownerA.id)
            .query({
              subjectId: subjCalc,
              format: 'xlsx',
              sourceType: 'UPLOAD',
            })
            .expect(200);

          expect(xlsxFiltered.body.data.items).toHaveLength(1);
          expect(xlsxFiltered.body.data.items[0]).toMatchObject({
            title: 'Gamma Cálculo Tabla Excel',
            accessRole: 'OWNER',
            version: 1,
            versionStatus: 'processing',
            source: {
              sourceType: 'UPLOAD',
              documentId: `${runTag}-doc-3`,
              format: 'xlsx',
            },
          });

          // 3. Limit validation
          await request(app.getHttpServer())
            .get('/api/v1/syncnotes/materials')
            .set('x-owner-id', ownerA.id)
            .query({ limit: 0 })
            .expect(422)
            .expect((res) => {
              expect(res.body.code).toBe('INVALID_LIMIT');
            });

          await request(app.getHttpServer())
            .get('/api/v1/syncnotes/materials')
            .set('x-owner-id', ownerA.id)
            .query({ limit: 101 })
            .expect(422)
            .expect((res) => {
              expect(res.body.code).toBe('INVALID_LIMIT');
            });

          // 4. Cursor tampering, filter change, sort change, and cross-actor replay
          const pgCursor = page1.body.data.nextCursor as string;
          const tamperedPgCursor =
            pgCursor.slice(0, 10) +
            (pgCursor[10] === 'X' ? 'Y' : 'X') +
            pgCursor.slice(11);

          await request(app.getHttpServer())
            .get('/api/v1/syncnotes/materials')
            .set('x-owner-id', ownerA.id)
            .query({ cursor: tamperedPgCursor })
            .expect(422)
            .expect((res) => {
              expect(res.body.code).toBe('INVALID_CURSOR');
            });

          await request(app.getHttpServer())
            .get('/api/v1/syncnotes/materials')
            .set('x-owner-id', ownerA.id)
            .query({ subjectId: subjCalc, cursor: pgCursor })
            .expect(422)
            .expect((res) => {
              expect(res.body.code).toBe('CURSOR_STATE_MISMATCH');
            });

          await request(app.getHttpServer())
            .get('/api/v1/syncnotes/materials')
            .set('x-owner-id', ownerA.id)
            .query({ sortBy: 'title', cursor: pgCursor })
            .expect(422)
            .expect((res) => {
              expect(res.body.code).toBe('CURSOR_STATE_MISMATCH');
            });

          await request(app.getHttpServer())
            .get('/api/v1/syncnotes/materials')
            .set('x-owner-id', viewerB.id)
            .query({ cursor: pgCursor })
            .expect(403)
            .expect((res) => {
              expect(res.body.code).toBe('CURSOR_ACTOR_MISMATCH');
            });

          // 5. Viewer B sees ONLY sharedActiveId (VIEWER role); ARCHIVED/REVOKED excluded
          const viewerList = await request(app.getHttpServer())
            .get('/api/v1/syncnotes/materials')
            .set('x-owner-id', viewerB.id)
            .expect(200);

          expect(viewerList.body.data.items).toHaveLength(1);
          expect(viewerList.body.data.items[0]).toMatchObject({
            materialId: sharedActiveId,
            accessRole: 'VIEWER',
            status: 'ACTIVE',
          });

          // 6. Unauthorized intruder C sees zero materials (even SHARED materials without explicit permission)
          const intruderList = await request(app.getHttpServer())
            .get('/api/v1/syncnotes/materials')
            .set('x-owner-id', intruderC.id)
            .set('x-syncnotes-scope', 'syncnotes:read')
            .query({ subjectId: subjPhys })
            .expect(200);

          expect(intruderList.body.data).toEqual({
            items: [],
            nextCursor: null,
            hasMore: false,
          });

          // 7. Unauthenticated request returns 401
          await request(app.getHttpServer())
            .get('/api/v1/syncnotes/materials')
            .expect(401)
            .expect((res) => {
              expect(res.body.code).toBe('AUTHENTICATION_REQUIRED');
            });

          // 8. POST /api/v1/syncnotes/materials/import works without route conflict and imported material is visible only to owner
          const imported = await request(app.getHttpServer())
            .post('/api/v1/syncnotes/materials/import')
            .send({
              documentId: `${runTag}-imported-doc`,
              ownerId: ownerA.id,
              subjectId: subjPhys,
              periodId: period2,
              purpose: 'study',
              fileName: 'imported-sn11.pdf',
              fileSize: 4096,
              mediaType: 'application/pdf',
              extension: '.pdf',
              metadata: { title: 'Importado SN-11' },
            })
            .expect(202);

          createdMaterialIds.push(imported.body.data.materialId);

          await worker.waitForOperation(imported.body.data.operationId);

          const afterImportOwner = await request(app.getHttpServer())
            .get('/api/v1/syncnotes/materials')
            .set('x-owner-id', ownerA.id)
            .query({ documentId: `${runTag}-imported-doc` })
            .expect(200);
          expect(afterImportOwner.body.data.items).toHaveLength(1);
          expect(afterImportOwner.body.data.items[0].materialId).toBe(
            imported.body.data.materialId,
          );

          const afterImportIntruder = await request(app.getHttpServer())
            .get('/api/v1/syncnotes/materials')
            .set('x-owner-id', intruderC.id)
            .query({ documentId: `${runTag}-imported-doc` })
            .expect(200);
          expect(afterImportIntruder.body.data.items).toHaveLength(0);
        } finally {
          await worker.waitForIdle();
          for (const id of createdMaterialIds) {
            await prisma.studyMaterial
              .delete({ where: { id } })
              .catch(() => undefined);
          }
          for (const id of createdOwnerIds) {
            await prisma.owner
              .delete({ where: { id } })
              .catch(() => undefined);
          }
          await app.close();
        }
      },
      15_000,
    );
  },
);
