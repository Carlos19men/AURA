import { randomUUID } from 'node:crypto';
import { Test } from '@nestjs/testing';
import {
  AudienceType,
  ContentBlockType,
  MaterialStatus,
  MaterialVersionStatus,
  MaterialVisibility,
  PermissionRole,
  Prisma,
  SourceType,
} from '@prisma/client';
import request from 'supertest';
import { SyncnotesImportWorker } from './infrastructure/import-worker.service.js';
import { SYNCNOTES_ACTOR_IDENTITY_RESOLVER } from './domain/material-access.types.js';
import type { SyncnotesActorIdentityResolver } from './domain/material-access.types.js';
import { PrismaService } from './infrastructure/prisma.service.js';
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

function createInMemoryContentStore() {
  const owners = new Map<string, StoredOwner>();
  const materials = new Map<string, StoredMaterial>();
  const sources = new Map<string, StoredSource>();
  const versions = new Map<string, StoredVersion>();
  const blocks = new Map<string, StoredBlock>();
  const permissions = new Map<string, StoredPermission>();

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
    id?: string;
    ownerId: string;
    subjectId: string;
    periodId: string;
    title: string;
    visibility?: MaterialVisibility;
    status?: MaterialStatus;
    retentionUntil?: Date | null;
    createdAt?: Date;
    updatedAt?: Date;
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
      retentionUntil: params.retentionUntil ?? null,
      createdAt,
      updatedAt,
    };
    materials.set(material.id, material);
    return material;
  };

  const seedSource = (params: {
    materialId: string;
    sourceType?: SourceType;
    reference?: string | null;
    label?: string | null;
    metadata?: Prisma.JsonValue | null;
    createdAt?: Date;
  }): StoredSource => {
    const source: StoredSource = {
      id: randomUUID(),
      materialId: params.materialId,
      sourceType: params.sourceType ?? SourceType.EXTERNAL_REFERENCE,
      reference: params.reference ?? null,
      label: params.label ?? 'pdf',
      metadata: params.metadata ?? null,
      createdAt: params.createdAt ?? new Date(),
    };
    sources.set(source.id, source);
    return source;
  };

  const seedVersion = (params: {
    materialId: string;
    versionNumber: number;
    status?: MaterialVersionStatus;
    checksum?: string | null;
    createdAt?: Date;
  }): StoredVersion => {
    const version: StoredVersion = {
      id: randomUUID(),
      materialId: params.materialId,
      versionNumber: params.versionNumber,
      status: params.status ?? MaterialVersionStatus.READY,
      checksum: params.checksum ?? `chk-v${params.versionNumber}`,
      createdAt: params.createdAt ?? new Date(),
    };
    versions.set(version.id, version);
    return version;
  };

  const seedBlock = (params: {
    versionId: string;
    ordinal: number;
    blockType: ContentBlockType;
    text: string;
    sourceLocator: Prisma.JsonValue;
    createdAt?: Date;
  }): StoredBlock => {
    const block: StoredBlock = {
      id: randomUUID(),
      versionId: params.versionId,
      ordinal: params.ordinal,
      blockType: params.blockType,
      text: params.text,
      sourceLocator: params.sourceLocator,
      createdAt: params.createdAt ?? new Date(),
    };
    blocks.set(block.id, block);
    return block;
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
      findMany: async ({
        where,
      }: {
        where?: { materialId?: string };
      }) =>
        [...sources.values()]
          .filter(
            (source) =>
              where?.materialId === undefined ||
              source.materialId === where.materialId,
          )
          .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime()),
    },
    studyMaterial: {
      findUnique: async ({
        where,
        include,
      }: {
        where: { id: string };
        include?: {
          permissions?: { where?: { granteeId?: string } };
        };
      }) => {
        const material = materials.get(where.id);
        if (!material) {
          return null;
        }
        const granteeFilter = include?.permissions?.where?.granteeId;
        const matchedPermissions = [...permissions.values()].filter(
          (perm) =>
            perm.materialId === material.id &&
            (granteeFilter === undefined || perm.granteeId === granteeFilter),
        );

        return {
          ...material,
          owner: owners.get(material.ownerId)!,
          permissions: matchedPermissions,
        };
      },
      findMany: async () =>
        [...materials.values()]
          .filter((mat) => mat.status === MaterialStatus.ACTIVE)
          .map((mat) => ({
            ...mat,
            owner: owners.get(mat.ownerId)!,
            sources: [...sources.values()]
              .filter((s) => s.materialId === mat.id)
              .slice(0, 1),
            versions: [...versions.values()]
              .filter((v) => v.materialId === mat.id)
              .sort((a, b) => b.versionNumber - a.versionNumber)
              .slice(0, 1),
          })),
      create: async ({ data }: { data: any }) => {
        const material = seedMaterial({
          ownerId: data.ownerId,
          subjectId: data.subjectId,
          periodId: data.periodId,
          title: data.title,
          visibility: data.visibility,
          status: data.status,
        });
        if (data.sources?.create) {
          seedSource({
            materialId: material.id,
            sourceType: data.sources.create.sourceType,
            reference: data.sources.create.reference ?? null,
            label: data.sources.create.label ?? null,
            metadata: data.sources.create.metadata ?? null,
          });
        }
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
    materialVersion: {
      findUnique: async ({ where }: { where: { id: string } }) =>
        versions.get(where.id) ?? null,
      findFirst: async ({
        where,
        orderBy,
      }: {
        where: {
          materialId?: string;
          versionNumber?: number;
          status?: MaterialVersionStatus;
        };
        orderBy?: { versionNumber?: 'asc' | 'desc' };
      }) => {
        const filtered = [...versions.values()].filter(
          (ver) =>
            (where.materialId === undefined ||
              ver.materialId === where.materialId) &&
            (where.versionNumber === undefined ||
              ver.versionNumber === where.versionNumber) &&
            (where.status === undefined || ver.status === where.status),
        );
        if (orderBy?.versionNumber === 'desc') {
          filtered.sort((a, b) => b.versionNumber - a.versionNumber);
        } else if (orderBy?.versionNumber === 'asc') {
          filtered.sort((a, b) => a.versionNumber - b.versionNumber);
        }
        return filtered[0] ?? null;
      },
      findMany: async ({
        where,
      }: {
        where?: { materialId?: string };
      }) =>
        [...versions.values()]
          .filter(
            (ver) =>
              where?.materialId === undefined ||
              ver.materialId === where.materialId,
          )
          .sort((a, b) => b.versionNumber - a.versionNumber)
          .map((ver) => ({
            ...ver,
            _count: {
              blocks: [...blocks.values()].filter(
                (block) => block.versionId === ver.id,
              ).length,
            },
          })),
    },
    contentBlock: {
      findMany: async ({
        where,
      }: {
        where?: { versionId?: string };
      }) =>
        [...blocks.values()]
          .filter(
            (block) =>
              where?.versionId === undefined ||
              block.versionId === where.versionId,
          )
          .sort((a, b) => a.ordinal - b.ordinal),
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
    seedSource,
    seedVersion,
    seedBlock,
    grantViewer,
  };
}

describe('SyncNotes GET /materials/:materialId and /content HTTP & unit tests (SN-12)', () => {
  it('should enforce MaterialAccessService authorization identically on detail and content routes when actors vary', async () => {
    const store = createInMemoryContentStore();
    const ownerA = store.seedOwner('owner-sn12-a', 'Owner A');
    const viewerB = store.seedOwner('viewer-sn12-b', 'Viewer B');
    const intruderC = store.seedOwner('intruder-sn12-c', 'Intruder C');

    const activeMaterial = store.seedMaterial({
      ownerId: ownerA.id,
      subjectId: 'subject-calculo-1',
      periodId: 'period-2026-1',
      title: 'Cálculo I - Unidad 1',
      visibility: MaterialVisibility.SHARED, // SHARED alone still MUST NOT grant intruderC access
      status: MaterialStatus.ACTIVE,
    });
    const source = store.seedSource({
      materialId: activeMaterial.id,
      reference: 'doc-sn12-active',
      label: 'pdf',
      metadata: {
        format: 'pdf',
        fileName: 'unidad-1.pdf',
        fileSize: 12288,
        purpose: 'study',
        mediaType: 'application/pdf',
        extension: '.pdf',
        declaredMetadata: { pageCount: 3 },
      },
    });
    const activeV1 = store.seedVersion({
      materialId: activeMaterial.id,
      versionNumber: 1,
      status: MaterialVersionStatus.READY,
      checksum: 'chk-active-v1',
    });
    const pdfLocator = {
      normalized: true,
      schemaVersion: 1,
      format: 'pdf',
      page: 1,
      pageCount: 3,
      blockIndexOnPage: 1,
      kind: 'paragraph',
      language: 'es',
      level: null,
      localizer: 'page:1#block:1',
      locator: 'page 1, block 1',
      documentId: 'doc-sn12-active',
    };
    const activeBlock = store.seedBlock({
      versionId: activeV1.id,
      ordinal: 0,
      blockType: ContentBlockType.TEXT,
      text: 'Definición formal de límite en una variable real.',
      sourceLocator: pdfLocator,
    });
    store.grantViewer(activeMaterial.id, viewerB.id);

    const archivedMaterial = store.seedMaterial({
      ownerId: ownerA.id,
      subjectId: 'subject-calculo-1',
      periodId: 'period-2026-1',
      title: 'Material Archivado',
      status: MaterialStatus.ARCHIVED,
    });
    store.seedVersion({
      materialId: archivedMaterial.id,
      versionNumber: 1,
      status: MaterialVersionStatus.READY,
    });
    store.grantViewer(archivedMaterial.id, viewerB.id);

    const revokedMaterial = store.seedMaterial({
      ownerId: ownerA.id,
      subjectId: 'subject-calculo-1',
      periodId: 'period-2026-1',
      title: 'Material Revocado',
      status: MaterialStatus.REVOKED,
    });
    store.seedVersion({
      materialId: revokedMaterial.id,
      versionNumber: 1,
      status: MaterialVersionStatus.READY,
    });
    store.grantViewer(revokedMaterial.id, viewerB.id);

    const moduleFixture = await Test.createTestingModule({
      imports: [SyncnotesModule],
    })
      .overrideProvider(PrismaService)
      .useValue(store.prisma)
      .compile();

    const app = moduleFixture.createNestApplication();
    await app.init();

    try {
      const detailPath = `/api/v1/syncnotes/materials/${activeMaterial.id}`;
      const contentPath = `/api/v1/syncnotes/materials/${activeMaterial.id}/content`;

      // 1. Owner reads detail and content (by header UUID and query externalId)
      const ownerDetail = await request(app.getHttpServer())
        .get(detailPath)
        .set('x-owner-id', ownerA.id)
        .expect(200);

      expect(ownerDetail.body.data).toMatchObject({
        materialId: activeMaterial.id,
        ownerId: ownerA.id,
        ownerExternalId: ownerA.externalId,
        ownerDisplayName: 'Owner A',
        subjectId: 'subject-calculo-1',
        periodId: 'period-2026-1',
        title: 'Cálculo I - Unidad 1',
        status: 'ACTIVE',
        accessRole: 'OWNER',
        version: 1,
        versionStatus: 'ready',
        url: detailPath,
        contentUrl: contentPath,
        source: {
          sourceId: source.id,
          documentId: 'doc-sn12-active',
          format: 'pdf',
          fileName: 'unidad-1.pdf',
        },
      });
      expect(ownerDetail.body.data.currentVersion).toMatchObject({
        versionId: activeV1.id,
        materialId: activeMaterial.id,
        versionNumber: 1,
        status: 'ready',
        blockCount: 1,
      });
      expect(ownerDetail.body.data.availableVersions).toHaveLength(1);

      const ownerContent = await request(app.getHttpServer())
        .get(contentPath)
        .query({ ownerId: ownerA.externalId })
        .expect(200);

      expect(ownerContent.body.data).toMatchObject({
        materialId: activeMaterial.id,
        accessRole: 'OWNER',
        blockCount: 1,
        version: {
          versionId: activeV1.id,
          materialId: activeMaterial.id,
          versionNumber: 1,
          status: 'ready',
          blockCount: 1,
        },
        source: {
          sourceId: source.id,
          documentId: 'doc-sn12-active',
        },
      });
      expect(ownerContent.body.data.blocks).toHaveLength(1);
      expect(ownerContent.body.data.blocks[0]).toMatchObject({
        blockId: activeBlock.id,
        materialId: activeMaterial.id,
        versionId: activeV1.id,
        versionNumber: 1,
        ordinal: 0,
        blockType: 'TEXT',
        kind: 'paragraph',
        text: 'Definición formal de límite en una variable real.',
        language: 'es',
        locator: 'page:1#block:1',
        sourceId: source.id,
        documentId: 'doc-sn12-active',
      });
      expect(ownerContent.body.data.blocks[0].sourceLocator).toEqual(pdfLocator);

      // 2. Explicit VIEWER reads detail and content with accessRole='VIEWER'
      const viewerDetail = await request(app.getHttpServer())
        .get(detailPath)
        .set('x-owner-id', viewerB.externalId)
        .expect(200);
      expect(viewerDetail.body.data.accessRole).toBe('VIEWER');

      const viewerContent = await request(app.getHttpServer())
        .get(contentPath)
        .set('x-owner-id', viewerB.id)
        .expect(200);
      expect(viewerContent.body.data.accessRole).toBe('VIEWER');
      expect(viewerContent.body.data.blocks[0].blockId).toBe(activeBlock.id);

      // 3. Missing identity or client-scope-only -> 401 AUTHENTICATION_REQUIRED on BOTH routes
      for (const path of [detailPath, contentPath]) {
        await request(app.getHttpServer())
          .get(path)
          .expect(401)
          .expect((res) => {
            expect(res.body.code).toBe('AUTHENTICATION_REQUIRED');
          });

        await request(app.getHttpServer())
          .get(path)
          .set('x-syncnotes-scope', 'syncnotes:read')
          .set('x-scopes', 'syncnotes:read')
          .expect(401)
          .expect((res) => {
            expect(res.body.code).toBe('AUTHENTICATION_REQUIRED');
          });
      }

      // 4. Cross-user intruder denied with 403 MATERIAL_NOT_AUTHORIZED on BOTH routes (even with SHARED visibility & scopes)
      for (const path of [detailPath, contentPath]) {
        await request(app.getHttpServer())
          .get(path)
          .set('x-owner-id', intruderC.id)
          .set('x-syncnotes-scope', 'syncnotes:read')
          .expect(403)
          .expect((res) => {
            expect(res.body.code).toBe('MATERIAL_NOT_AUTHORIZED');
          });
      }

      // 5. Conflicting header/query or repeated ownerId query -> 403 MATERIAL_NOT_AUTHORIZED
      for (const path of [detailPath, contentPath]) {
        await request(app.getHttpServer())
          .get(path)
          .set('x-owner-id', ownerA.id)
          .query({ ownerId: viewerB.id })
          .expect(403)
          .expect((res) => {
            expect(res.body.code).toBe('MATERIAL_NOT_AUTHORIZED');
          });

        await request(app.getHttpServer())
          .get(`${path}?ownerId=a&ownerId=b`)
          .expect(403)
          .expect((res) => {
            expect(res.body.code).toBe('MATERIAL_NOT_AUTHORIZED');
          });
      }

      // 6. Archived material denied with 403 MATERIAL_ARCHIVED for BOTH owner and viewer on BOTH routes
      for (const actorId of [ownerA.id, viewerB.id]) {
        for (const suffix of ['', '/content']) {
          await request(app.getHttpServer())
            .get(`/api/v1/syncnotes/materials/${archivedMaterial.id}${suffix}`)
            .set('x-owner-id', actorId)
            .expect(403)
            .expect((res) => {
              expect(res.body.code).toBe('MATERIAL_ARCHIVED');
            });
        }
      }

      // 7. Revoked material denied with 403 MATERIAL_REVOKED for BOTH owner and viewer on BOTH routes
      for (const actorId of [ownerA.id, viewerB.id]) {
        for (const suffix of ['', '/content']) {
          await request(app.getHttpServer())
            .get(`/api/v1/syncnotes/materials/${revokedMaterial.id}${suffix}`)
            .set('x-owner-id', actorId)
            .expect(403)
            .expect((res) => {
              expect(res.body.code).toBe('MATERIAL_REVOKED');
            });
        }
      }

      // 8. Missing material or non-UUID materialId -> 404 MATERIAL_NOT_FOUND on BOTH routes
      const missingUuid = randomUUID();
      for (const id of [missingUuid, 'not-a-valid-uuid']) {
        for (const suffix of ['', '/content']) {
          await request(app.getHttpServer())
            .get(`/api/v1/syncnotes/materials/${id}${suffix}`)
            .set('x-owner-id', ownerA.id)
            .expect(404)
            .expect((res) => {
              expect(res.body.code).toBe('MATERIAL_NOT_FOUND');
            });
        }
      }

      // 9. Authorization runs before version query validation on /content
      await request(app.getHttpServer())
        .get(contentPath)
        .set('x-owner-id', intruderC.id)
        .query({ versionNumber: 'invalid' })
        .expect(403)
        .expect((res) => {
          expect(res.body.code).toBe('MATERIAL_NOT_AUTHORIZED');
        });

      // 10. No general chat/query tool is exposed
      await request(app.getHttpServer())
        .post('/api/v1/syncnotes/queries')
        .set('x-owner-id', ownerA.id)
        .send({ question: 'test' })
        .expect(404);
    } finally {
      await app.close();
    }
  });

  it('should support version selection, block ordering, locators, route coexistence, and custom resolver when material has multiple versions', async () => {
    const store = createInMemoryContentStore();
    const owner = store.seedOwner('owner-versions', 'Owner Versions');

    const material = store.seedMaterial({
      ownerId: owner.id,
      subjectId: 'subject-algoritmos',
      periodId: 'period-2026-2',
      title: 'Algoritmos y Hoja de Cálculo',
    });
    const source = store.seedSource({
      materialId: material.id,
      sourceType: SourceType.UPLOAD,
      reference: 'doc-multi-v',
      label: 'xlsx',
      metadata: {
        format: 'xlsx',
        fileName: 'algoritmos.xlsx',
        fileSize: 8192,
        purpose: 'course_material',
        mediaType:
          'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        extension: '.xlsx',
      },
    });

    const v1 = store.seedVersion({
      materialId: material.id,
      versionNumber: 1,
      status: MaterialVersionStatus.READY,
      checksum: 'chk-v1',
      createdAt: new Date('2026-12-12T10:00:00.000Z'),
    });
    const v2 = store.seedVersion({
      materialId: material.id,
      versionNumber: 2,
      status: MaterialVersionStatus.READY,
      checksum: 'chk-v2',
      createdAt: new Date('2026-12-12T10:05:00.000Z'),
    });
    const v3Failed = store.seedVersion({
      materialId: material.id,
      versionNumber: 3,
      status: MaterialVersionStatus.FAILED,
      checksum: 'chk-v3',
      createdAt: new Date('2026-12-12T10:10:00.000Z'),
    });

    const otherMaterial = store.seedMaterial({
      ownerId: owner.id,
      subjectId: 'subject-algoritmos',
      periodId: 'period-2026-2',
      title: 'Otro Material Sin Versión Ready',
    });
    const otherVersion = store.seedVersion({
      materialId: otherMaterial.id,
      versionNumber: 1,
      status: MaterialVersionStatus.PROCESSING,
    });

    const v1Locator = {
      format: 'xlsx',
      sheetName: 'Datos',
      row: 1,
      range: 'A1:B1',
      sheetRange: 'Datos!A1:B1',
      localizer: 'sheet:Datos!A1:B1',
      locator: 'sheet "Datos", row 1 (A1:B1)',
      kind: 'table_row',
      documentId: 'doc-multi-v',
    };
    store.seedBlock({
      versionId: v1.id,
      ordinal: 0,
      blockType: ContentBlockType.TABLE,
      text: 'A1: Item | B1: Nota',
      sourceLocator: v1Locator,
    });

    // Seed v2 blocks out of order to verify deterministic ascending ordinal sorting
    const codeSnippet = 'function quicksort(arr) {\n  if (arr.length <= 1) return arr;\n  return arr;\n}';
    const formulaLocator = {
      normalized: true,
      schemaVersion: 1,
      format: 'xlsx',
      sheetName: 'Resumen',
      row: 4,
      cell: 'C4',
      cells: ['C4'],
      range: 'C4:C4',
      sheetRange: 'Resumen!C4',
      localizer: 'sheet:Resumen!C4',
      locator: 'sheet "Resumen", cell C4',
      kind: 'math',
      formulaPolicy: 'stored_value_no_recalculation',
      hasCachedValue: true,
      recalculated: false,
      sourceVersionId: v1.id,
      sourceVersionNumber: 1,
      documentId: 'doc-multi-v',
    };
    const codeLocator = {
      normalized: true,
      schemaVersion: 1,
      format: 'pdf',
      page: 2,
      blockIndexOnPage: 1,
      kind: 'code',
      language: 'typescript',
      localizer: 'page:2#block:1',
      locator: 'page 2, block 1',
      sourceVersionId: v1.id,
      sourceVersionNumber: 1,
      documentId: 'doc-multi-v',
    };

    store.seedBlock({
      versionId: v2.id,
      ordinal: 2,
      blockType: ContentBlockType.FORMULA,
      text: '=SUM(C1:C3) [cached=42]',
      sourceLocator: formulaLocator,
    });
    store.seedBlock({
      versionId: v2.id,
      ordinal: 1,
      blockType: ContentBlockType.CODE,
      text: codeSnippet,
      sourceLocator: codeLocator,
    });

    const customResolver: SyncnotesActorIdentityResolver = {
      resolveActor: () => ({
        ownerId: owner.id,
        externalId: owner.externalId,
        displayName: owner.displayName,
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
      // Detail picks latest READY version (v2) as currentVersion and lists all 3 versions
      const detail = await request(app.getHttpServer())
        .get(`/api/v1/syncnotes/materials/${material.id}`)
        .expect(200);

      expect(detail.body.data.currentVersion).toMatchObject({
        versionId: v2.id,
        versionNumber: 2,
        status: 'ready',
        blockCount: 2,
      });
      expect(
        detail.body.data.availableVersions.map(
          (v: { versionNumber: number; status: string; blockCount: number }) => ({
            versionNumber: v.versionNumber,
            status: v.status,
            blockCount: v.blockCount,
          }),
        ),
      ).toEqual([
        { versionNumber: 3, status: 'failed', blockCount: 0 },
        { versionNumber: 2, status: 'ready', blockCount: 2 },
        { versionNumber: 1, status: 'ready', blockCount: 1 },
      ]);

      // Default /content returns v2 (latest READY) with blocks ordered by ordinal ASC and locators preserved verbatim
      const defaultContent = await request(app.getHttpServer())
        .get(`/api/v1/syncnotes/materials/${material.id}/content`)
        .expect(200);

      expect(defaultContent.body.data.version.versionId).toBe(v2.id);
      expect(defaultContent.body.data.currentVersion.versionId).toBe(v2.id);
      expect(defaultContent.body.data.availableVersions).toHaveLength(3);
      expect(defaultContent.body.data.blockCount).toBe(2);
      expect(
        defaultContent.body.data.blocks.map((b: { ordinal: number }) => b.ordinal),
      ).toEqual([1, 2]);
      expect(defaultContent.body.data.blocks[0]).toMatchObject({
        blockType: 'CODE',
        kind: 'code',
        language: 'typescript',
        text: codeSnippet,
        locator: 'page:2#block:1',
        sourceId: source.id,
        documentId: 'doc-multi-v',
      });
      expect(defaultContent.body.data.blocks[0].sourceLocator).toEqual(codeLocator);
      expect(defaultContent.body.data.blocks[1]).toMatchObject({
        blockType: 'FORMULA',
        kind: 'math',
        text: '=SUM(C1:C3) [cached=42]',
        locator: 'sheet:Resumen!C4',
      });
      expect(defaultContent.body.data.blocks[1].sourceLocator).toEqual(formulaLocator);

      // Querying historical v1 by versionNumber and versionId
      const v1ByNumber = await request(app.getHttpServer())
        .get(`/api/v1/syncnotes/materials/${material.id}/content`)
        .query({ versionNumber: 1 })
        .expect(200);
      expect(v1ByNumber.body.data.version.versionId).toBe(v1.id);
      expect(v1ByNumber.body.data.currentVersion.versionId).toBe(v2.id);
      expect(v1ByNumber.body.data.blocks[0].sourceLocator).toEqual(v1Locator);

      const v1ById = await request(app.getHttpServer())
        .get(`/api/v1/syncnotes/materials/${material.id}/content`)
        .query({ versionId: v1.id })
        .expect(200);
      expect(v1ById.body.data.version.versionNumber).toBe(1);

      // Querying explicit failed version v3 returns version metadata with 0 blocks
      const v3Content = await request(app.getHttpServer())
        .get(`/api/v1/syncnotes/materials/${material.id}/content`)
        .query({ versionId: v3Failed.id })
        .expect(200);
      expect(v3Content.body.data.version.status).toBe('failed');
      expect(v3Content.body.data.blocks).toEqual([]);

      // Cross-material versionId is rejected with 404 MATERIAL_VERSION_NOT_FOUND
      await request(app.getHttpServer())
        .get(`/api/v1/syncnotes/materials/${material.id}/content`)
        .query({ versionId: otherVersion.id })
        .expect(404)
        .expect((res) => {
          expect(res.body.code).toBe('MATERIAL_VERSION_NOT_FOUND');
        });

      // Invalid version selectors rejected with 422 INVALID_VERSION_SELECTOR
      await request(app.getHttpServer())
        .get(`/api/v1/syncnotes/materials/${material.id}/content`)
        .query({ versionId: v1.id, versionNumber: 1 })
        .expect(422)
        .expect((res) => {
          expect(res.body.code).toBe('INVALID_VERSION_SELECTOR');
        });

      await request(app.getHttpServer())
        .get(`/api/v1/syncnotes/materials/${material.id}/content`)
        .query({ versionNumber: 0 })
        .expect(422)
        .expect((res) => {
          expect(res.body.code).toBe('INVALID_VERSION_SELECTOR');
        });

      // Material with only PROCESSING version: detail succeeds, default /content returns 404
      const processingDetail = await request(app.getHttpServer())
        .get(`/api/v1/syncnotes/materials/${otherMaterial.id}`)
        .expect(200);
      expect(processingDetail.body.data.currentVersion).toMatchObject({
        versionId: otherVersion.id,
        status: 'processing',
      });

      await request(app.getHttpServer())
        .get(`/api/v1/syncnotes/materials/${otherMaterial.id}/content`)
        .expect(404)
        .expect((res) => {
          expect(res.body.code).toBe('MATERIAL_VERSION_NOT_FOUND');
        });

      // Route coexistence: GET /materials and POST /materials/import still work cleanly
      await request(app.getHttpServer())
        .get('/api/v1/syncnotes/materials')
        .expect(200);

      await request(app.getHttpServer())
        .post('/api/v1/syncnotes/materials/import')
        .send({
          documentId: 'doc-coexist-sn12',
          ownerId: owner.id,
          subjectId: 'subject-algoritmos',
          periodId: 'period-2026-2',
          purpose: 'study',
          fileName: 'coexist.pdf',
          fileSize: 4096,
          mediaType: 'application/pdf',
          extension: '.pdf',
        })
        .expect(202);
    } finally {
      await app.close();
    }
  });
});

const databaseSuite = process.env.DATABASE_URL ? describe : describe.skip;

databaseSuite(
  'SyncNotes GET /materials/:materialId and /content PostgreSQL integration (SN-12)',
  () => {
    it(
      'should enforce access control, version selection, and locator preservation when run on PostgreSQL',
      async () => {
        const moduleFixture = await Test.createTestingModule({
          imports: [SyncnotesModule],
        }).compile();

        const app = moduleFixture.createNestApplication();
        await app.init();

        const prisma = moduleFixture.get(PrismaService);
        const worker = moduleFixture.get(SyncnotesImportWorker);

        const createdMaterialIds: string[] = [];
        const createdOwnerIds: string[] = [];
        const runTag = `sn12-${randomUUID().slice(0, 8)}`;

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

          // 1. Seed ACTIVE PDF material with 3 versions (v1 READY extracted, v2 READY normalized, v3 FAILED)
          const pdfMaterial = await prisma.studyMaterial.create({
            data: {
              ownerId: ownerA.id,
              subjectId: `${runTag}-subject-calc`,
              periodId: `${runTag}-period-2026-2`,
              title: 'Guía Integral de Cálculo',
              visibility: MaterialVisibility.SHARED,
              status: MaterialStatus.ACTIVE,
              sources: {
                create: {
                  sourceType: SourceType.EXTERNAL_REFERENCE,
                  reference: `${runTag}-doc-pdf`,
                  label: 'pdf',
                  metadata: {
                    format: 'pdf',
                    fileName: 'guia-integral.pdf',
                    fileSize: 32768,
                    purpose: 'study',
                    mediaType: 'application/pdf',
                    extension: '.pdf',
                    declaredMetadata: { title: 'Guía Integral', pageCount: 6 },
                  },
                },
              },
            },
            include: { sources: true },
          });
          createdMaterialIds.push(pdfMaterial.id);
          const pdfSource = pdfMaterial.sources[0]!;

          const v1PdfLocator = {
            format: 'pdf',
            page: 1,
            pageCount: 6,
            blockIndexOnPage: 1,
            localizer: 'page:1#block:1',
            locator: 'page 1, block 1',
            kind: 'heading',
            heading: 'Unidad 1: Integrales',
            documentId: `${runTag}-doc-pdf`,
            materialId: pdfMaterial.id,
            versionNumber: 1,
          };

          const v1 = await prisma.materialVersion.create({
            data: {
              materialId: pdfMaterial.id,
              versionNumber: 1,
              status: MaterialVersionStatus.READY,
              checksum: `${runTag}-chk-v1`,
              blocks: {
                create: [
                  {
                    ordinal: 0,
                    blockType: ContentBlockType.TEXT,
                    text: 'Unidad 1: Integrales',
                    sourceLocator: v1PdfLocator,
                  },
                ],
              },
            },
          });

          const v2HeadingLocator = {
            normalized: true,
            schemaVersion: 1,
            format: 'pdf',
            page: 1,
            pageCount: 6,
            blockIndexOnPage: 1,
            heading: 'Unidad 1: Integrales',
            kind: 'heading',
            language: 'es',
            level: 1,
            localizer: 'page:1#block:1#frag:1/1',
            locator: 'page 1, block 1',
            sourceBlockOrdinal: 0,
            fragmentIndex: 1,
            fragmentCount: 1,
            documentId: `${runTag}-doc-pdf`,
            materialId: pdfMaterial.id,
            sourceVersionId: v1.id,
            sourceVersionNumber: 1,
          };
          const v2CodeLocator = {
            normalized: true,
            schemaVersion: 1,
            format: 'pdf',
            page: 2,
            pageCount: 6,
            blockIndexOnPage: 3,
            heading: 'Método del trapecio',
            kind: 'code',
            language: 'python',
            level: null,
            localizer: 'page:2#block:3#frag:1/1',
            locator: 'page 2, block 3',
            sourceBlockOrdinal: 1,
            fragmentIndex: 1,
            fragmentCount: 1,
            documentId: `${runTag}-doc-pdf`,
            materialId: pdfMaterial.id,
            sourceVersionId: v1.id,
            sourceVersionNumber: 1,
          };
          const codeText =
            'def trapecio(f, a, b):\n    return (b - a) * (f(a) + f(b)) / 2';

          const v2 = await prisma.materialVersion.create({
            data: {
              materialId: pdfMaterial.id,
              versionNumber: 2,
              status: MaterialVersionStatus.READY,
              checksum: `${runTag}-chk-v2`,
              blocks: {
                create: [
                  {
                    ordinal: 0,
                    blockType: ContentBlockType.TEXT,
                    text: 'Unidad 1: Integrales',
                    sourceLocator: v2HeadingLocator,
                  },
                  {
                    ordinal: 1,
                    blockType: ContentBlockType.CODE,
                    text: codeText,
                    sourceLocator: v2CodeLocator,
                  },
                ],
              },
            },
          });

          const v3Failed = await prisma.materialVersion.create({
            data: {
              materialId: pdfMaterial.id,
              versionNumber: 3,
              status: MaterialVersionStatus.FAILED,
              checksum: `${runTag}-chk-v3`,
            },
          });

          // 2. Seed ACTIVE XLSX material with sheet/range/formula cached-value locator
          const xlsxLocator = {
            normalized: true,
            schemaVersion: 1,
            format: 'xlsx',
            sheetName: 'Evaluaciones',
            sheetIndex: 0,
            sheetCount: 2,
            row: 3,
            rowStart: 3,
            rowEnd: 3,
            columnStart: 'A',
            columnEnd: 'D',
            cell: 'D3',
            cells: ['A3', 'B3', 'C3', 'D3'],
            range: 'A3:D3',
            sheetRange: 'Evaluaciones!A3:D3',
            localizer: 'sheet:Evaluaciones!A3:D3',
            locator: 'sheet "Evaluaciones", row 3 (A3:D3)',
            kind: 'math',
            language: null,
            level: null,
            formulaPolicy: 'stored_value_no_recalculation',
            hasCachedValue: true,
            recalculated: false,
            documentId: `${runTag}-doc-xlsx`,
          };

          const xlsxMaterial = await prisma.studyMaterial.create({
            data: {
              ownerId: ownerA.id,
              subjectId: `${runTag}-subject-calc`,
              periodId: `${runTag}-period-2026-2`,
              title: 'Hoja de Evaluaciones',
              visibility: MaterialVisibility.PRIVATE,
              status: MaterialStatus.ACTIVE,
              sources: {
                create: {
                  sourceType: SourceType.UPLOAD,
                  reference: `${runTag}-doc-xlsx`,
                  label: 'xlsx',
                  metadata: {
                    format: 'xlsx',
                    fileName: 'evaluaciones.xlsx',
                    fileSize: 8192,
                    purpose: 'course_material',
                    mediaType:
                      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
                    extension: '.xlsx',
                  },
                },
              },
              versions: {
                create: {
                  versionNumber: 1,
                  status: MaterialVersionStatus.READY,
                  checksum: `${runTag}-chk-xlsx-v1`,
                  blocks: {
                    create: [
                      {
                        ordinal: 0,
                        blockType: ContentBlockType.FORMULA,
                        text: '=SUM(B3:C3) [cached=19]',
                        sourceLocator: xlsxLocator,
                      },
                    ],
                  },
                },
              },
            },
            include: { versions: true },
          });
          createdMaterialIds.push(xlsxMaterial.id);
          const xlsxV1 = xlsxMaterial.versions[0]!;

          // 3. Seed ARCHIVED and REVOKED materials
          const archivedMaterial = await prisma.studyMaterial.create({
            data: {
              ownerId: ownerA.id,
              subjectId: `${runTag}-subject-calc`,
              periodId: `${runTag}-period-2026-2`,
              title: 'Material Archivado PG',
              visibility: MaterialVisibility.PRIVATE,
              status: MaterialStatus.ARCHIVED,
              versions: {
                create: {
                  versionNumber: 1,
                  status: MaterialVersionStatus.READY,
                },
              },
            },
          });
          const revokedMaterial = await prisma.studyMaterial.create({
            data: {
              ownerId: ownerA.id,
              subjectId: `${runTag}-subject-calc`,
              periodId: `${runTag}-period-2026-2`,
              title: 'Material Revocado PG',
              visibility: MaterialVisibility.PRIVATE,
              status: MaterialStatus.REVOKED,
              versions: {
                create: {
                  versionNumber: 1,
                  status: MaterialVersionStatus.READY,
                },
              },
            },
          });
          createdMaterialIds.push(archivedMaterial.id, revokedMaterial.id);

          // Grant viewerB explicit VIEWER permission on pdfMaterial, archivedMaterial, revokedMaterial
          await prisma.materialPermission.createMany({
            data: [
              {
                materialId: pdfMaterial.id,
                granteeId: viewerB.id,
                audience: AudienceType.USER,
                role: PermissionRole.VIEWER,
              },
              {
                materialId: archivedMaterial.id,
                granteeId: viewerB.id,
                audience: AudienceType.USER,
                role: PermissionRole.VIEWER,
              },
              {
                materialId: revokedMaterial.id,
                granteeId: viewerB.id,
                audience: AudienceType.USER,
                role: PermissionRole.VIEWER,
              },
            ],
          });

          // A. Owner reads PDF material detail & default content (v2 READY)
          const ownerDetail = await request(app.getHttpServer())
            .get(`/api/v1/syncnotes/materials/${pdfMaterial.id}`)
            .set('x-owner-id', ownerA.id)
            .expect(200);

          expect(ownerDetail.body.data).toMatchObject({
            materialId: pdfMaterial.id,
            ownerId: ownerA.id,
            ownerExternalId: ownerA.externalId,
            accessRole: 'OWNER',
            status: 'ACTIVE',
            version: 2,
            versionStatus: 'ready',
            currentVersion: {
              versionId: v2.id,
              materialId: pdfMaterial.id,
              versionNumber: 2,
              status: 'ready',
              blockCount: 2,
            },
            source: {
              sourceId: pdfSource.id,
              documentId: `${runTag}-doc-pdf`,
              format: 'pdf',
              fileName: 'guia-integral.pdf',
              mediaType: 'application/pdf',
              extension: '.pdf',
            },
          });
          expect(
            ownerDetail.body.data.availableVersions.map(
              (v: { versionId: string; versionNumber: number; status: string }) => ({
                versionId: v.versionId,
                versionNumber: v.versionNumber,
                status: v.status,
              }),
            ),
          ).toEqual([
            { versionId: v3Failed.id, versionNumber: 3, status: 'failed' },
            { versionId: v2.id, versionNumber: 2, status: 'ready' },
            { versionId: v1.id, versionNumber: 1, status: 'ready' },
          ]);

          const ownerContent = await request(app.getHttpServer())
            .get(`/api/v1/syncnotes/materials/${pdfMaterial.id}/content`)
            .set('x-owner-id', ownerA.externalId)
            .expect(200);

          expect(ownerContent.body.data.version.versionId).toBe(v2.id);
          expect(ownerContent.body.data.currentVersion.versionId).toBe(v2.id);
          expect(ownerContent.body.data.availableVersions).toHaveLength(3);
          expect(ownerContent.body.data.blockCount).toBe(2);
          expect(ownerContent.body.data.blocks[0]).toMatchObject({
            materialId: pdfMaterial.id,
            versionId: v2.id,
            versionNumber: 2,
            ordinal: 0,
            kind: 'heading',
            level: 1,
            language: 'es',
            locator: 'page:1#block:1#frag:1/1',
            sourceId: pdfSource.id,
            documentId: `${runTag}-doc-pdf`,
          });
          expect(ownerContent.body.data.blocks[0].sourceLocator).toEqual(
            v2HeadingLocator,
          );
          expect(ownerContent.body.data.blocks[1]).toMatchObject({
            materialId: pdfMaterial.id,
            versionId: v2.id,
            versionNumber: 2,
            ordinal: 1,
            blockType: 'CODE',
            kind: 'code',
            language: 'python',
            text: codeText,
            locator: 'page:2#block:3#frag:1/1',
          });
          expect(ownerContent.body.data.blocks[1].sourceLocator).toEqual(
            v2CodeLocator,
          );

          // B. Historical version selection by versionNumber and versionId in PostgreSQL
          const v1ByNumber = await request(app.getHttpServer())
            .get(`/api/v1/syncnotes/materials/${pdfMaterial.id}/content`)
            .set('x-owner-id', ownerA.id)
            .query({ versionNumber: 1 })
            .expect(200);
          expect(v1ByNumber.body.data.version.versionId).toBe(v1.id);
          expect(v1ByNumber.body.data.blocks).toHaveLength(1);
          expect(v1ByNumber.body.data.blocks[0].sourceLocator).toEqual(v1PdfLocator);

          // Cross-material versionId is denied with 404
          await request(app.getHttpServer())
            .get(`/api/v1/syncnotes/materials/${pdfMaterial.id}/content`)
            .set('x-owner-id', ownerA.id)
            .query({ versionId: xlsxV1.id })
            .expect(404)
            .expect((res) => {
              expect(res.body.code).toBe('MATERIAL_VERSION_NOT_FOUND');
            });

          // C. XLSX content preserves full sheet/cell/range/formulaPolicy JSONB sourceLocator
          const xlsxContent = await request(app.getHttpServer())
            .get(`/api/v1/syncnotes/materials/${xlsxMaterial.id}/content`)
            .set('x-owner-id', ownerA.id)
            .expect(200);
          expect(xlsxContent.body.data.blocks).toHaveLength(1);
          expect(xlsxContent.body.data.blocks[0]).toMatchObject({
            materialId: xlsxMaterial.id,
            versionId: xlsxV1.id,
            versionNumber: 1,
            blockType: 'FORMULA',
            kind: 'math',
            text: '=SUM(B3:C3) [cached=19]',
            locator: 'sheet:Evaluaciones!A3:D3',
            documentId: `${runTag}-doc-xlsx`,
          });
          expect(xlsxContent.body.data.blocks[0].sourceLocator).toEqual(xlsxLocator);

          // D. Explicit VIEWER reads PDF detail & content, but is denied on non-shared XLSX
          const viewerDetail = await request(app.getHttpServer())
            .get(`/api/v1/syncnotes/materials/${pdfMaterial.id}`)
            .set('x-owner-id', viewerB.id)
            .expect(200);
          expect(viewerDetail.body.data.accessRole).toBe('VIEWER');

          const viewerContent = await request(app.getHttpServer())
            .get(`/api/v1/syncnotes/materials/${pdfMaterial.id}/content`)
            .set('x-owner-id', viewerB.externalId)
            .expect(200);
          expect(viewerContent.body.data.accessRole).toBe('VIEWER');
          expect(viewerContent.body.data.blocks).toHaveLength(2);

          for (const suffix of ['', '/content']) {
            await request(app.getHttpServer())
              .get(`/api/v1/syncnotes/materials/${xlsxMaterial.id}${suffix}`)
              .set('x-owner-id', viewerB.id)
              .expect(403)
              .expect((res) => {
                expect(res.body.code).toBe('MATERIAL_NOT_AUTHORIZED');
              });
          }

          // E. Intruder denied on both routes even with SHARED visibility + client scopes; scope-only gets 401
          for (const suffix of ['', '/content']) {
            await request(app.getHttpServer())
              .get(`/api/v1/syncnotes/materials/${pdfMaterial.id}${suffix}`)
              .set('x-owner-id', intruderC.id)
              .set('x-syncnotes-scope', 'syncnotes:read')
              .expect(403)
              .expect((res) => {
                expect(res.body.code).toBe('MATERIAL_NOT_AUTHORIZED');
              });

            await request(app.getHttpServer())
              .get(`/api/v1/syncnotes/materials/${pdfMaterial.id}${suffix}`)
              .set('x-syncnotes-scope', 'syncnotes:read')
              .expect(401)
              .expect((res) => {
                expect(res.body.code).toBe('AUTHENTICATION_REQUIRED');
              });
          }

          // F. Archived, revoked, and missing materials rejected consistently on both routes
          for (const actorId of [ownerA.id, viewerB.id]) {
            for (const suffix of ['', '/content']) {
              await request(app.getHttpServer())
                .get(
                  `/api/v1/syncnotes/materials/${archivedMaterial.id}${suffix}`,
                )
                .set('x-owner-id', actorId)
                .expect(403)
                .expect((res) => {
                  expect(res.body.code).toBe('MATERIAL_ARCHIVED');
                });

              await request(app.getHttpServer())
                .get(
                  `/api/v1/syncnotes/materials/${revokedMaterial.id}${suffix}`,
                )
                .set('x-owner-id', actorId)
                .expect(403)
                .expect((res) => {
                  expect(res.body.code).toBe('MATERIAL_REVOKED');
                });
            }
          }

          const missingId = randomUUID();
          for (const suffix of ['', '/content']) {
            await request(app.getHttpServer())
              .get(`/api/v1/syncnotes/materials/${missingId}${suffix}`)
              .set('x-owner-id', ownerA.id)
              .expect(404)
              .expect((res) => {
                expect(res.body.code).toBe('MATERIAL_NOT_FOUND');
              });
          }

          // G. Live revocation immediately blocks both detail and content for owner and viewer
          await prisma.studyMaterial.update({
            where: { id: pdfMaterial.id },
            data: { status: MaterialStatus.REVOKED },
          });

          for (const actorId of [ownerA.id, viewerB.id]) {
            for (const suffix of ['', '/content']) {
              await request(app.getHttpServer())
                .get(`/api/v1/syncnotes/materials/${pdfMaterial.id}${suffix}`)
                .set('x-owner-id', actorId)
                .expect(403)
                .expect((res) => {
                  expect(res.body.code).toBe('MATERIAL_REVOKED');
                });
            }
          }

          // H. Route coexistence in PostgreSQL: GET /materials and POST /materials/import
          const listRes = await request(app.getHttpServer())
            .get('/api/v1/syncnotes/materials')
            .set('x-owner-id', ownerA.id)
            .query({ subjectId: `${runTag}-subject-calc` })
            .expect(200);
          expect(
            listRes.body.data.items.map((item: { materialId: string }) => item.materialId),
          ).toEqual([xlsxMaterial.id]);

          const importRes = await request(app.getHttpServer())
            .post('/api/v1/syncnotes/materials/import')
            .send({
              documentId: `${runTag}-import-coexist`,
              ownerId: ownerA.id,
              subjectId: `${runTag}-subject-calc`,
              periodId: `${runTag}-period-2026-2`,
              purpose: 'study',
              fileName: 'coexist-sn12.pdf',
              fileSize: 4096,
              mediaType: 'application/pdf',
              extension: '.pdf',
            })
            .expect(202);
          createdMaterialIds.push(importRes.body.data.materialId);
          await worker.waitForOperation(importRes.body.data.operationId);

          const importedDetail = await request(app.getHttpServer())
            .get(`/api/v1/syncnotes/materials/${importRes.body.data.materialId}`)
            .set('x-owner-id', ownerA.id)
            .expect(200);
          expect(importedDetail.body.data.materialId).toBe(
            importRes.body.data.materialId,
          );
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
