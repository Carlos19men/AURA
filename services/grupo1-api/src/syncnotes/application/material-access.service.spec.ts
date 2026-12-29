import { randomUUID } from 'node:crypto';
import {
  ForbiddenException,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { Test } from '@nestjs/testing';
import {
  DelegatedAuthEnv,
  G1AuthMode,
} from '../../common/auth/delegated-auth.constants.js';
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
} from '@prisma/client';
import request from 'supertest';
import { vi } from 'vitest';
import { ContentNormalizationService } from './content-normalization.service.js';
import { MaterialAccessService } from './material-access.service.js';
import {
  SYNCNOTES_ACTOR_IDENTITY_RESOLVER,
  type SyncnotesActorIdentityResolver,
} from '../domain/material-access.types.js';
import { PrismaService } from '../infrastructure/prisma.service.js';
import { MaterialAccessRepository } from '../infrastructure/persistence/material-access.repository.js';
import { NormalizationRepository } from '../infrastructure/persistence/normalization.repository.js';
import {
  SYNCNOTES_IMPORT_JOB_EXECUTOR,
  SyncnotesImportWorker,
  defaultExecuteImportJob,
} from '../infrastructure/import-worker.service.js';
import { SyncnotesModule } from '../syncnotes.module.js';

const originalAuthMode = process.env[DelegatedAuthEnv.G1_AUTH_MODE];

beforeAll(() => {
  process.env[DelegatedAuthEnv.G1_AUTH_MODE] = G1AuthMode.LOCAL_DOUBLE;
});

afterAll(() => {
  if (originalAuthMode === undefined) {
    delete process.env[DelegatedAuthEnv.G1_AUTH_MODE];
    return;
  }
  process.env[DelegatedAuthEnv.G1_AUTH_MODE] = originalAuthMode;
});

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

interface StoredPermission {
  id: string;
  materialId: string;
  granteeId: string;
  audience: AudienceType;
  role: PermissionRole;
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

interface StoredSource {
  id: string;
  materialId: string;
  reference: string | null;
  label: string | null;
  metadata: Prisma.JsonValue | null;
  createdAt: Date;
}

function createInMemoryAccessStore() {
  const owners = new Map<string, StoredOwner>();
  const materials = new Map<string, StoredMaterial>();
  const permissions = new Map<string, StoredPermission>();
  const versions = new Map<string, StoredVersion>();
  const blocks = new Map<string, StoredBlock>();
  const operations = new Map<string, StoredOperation>();
  const sources = new Map<string, StoredSource>();

  const seedOwner = (externalId = `owner-${randomUUID()}`): StoredOwner => {
    const owner: StoredOwner = {
      id: randomUUID(),
      externalId,
      displayName: externalId,
    };
    owners.set(owner.id, owner);
    return owner;
  };

  const seedMaterial = (params: {
    ownerId: string;
    visibility?: MaterialVisibility;
    status?: MaterialStatus;
    title?: string;
  }) => {
    const now = new Date();
    const material: StoredMaterial = {
      id: randomUUID(),
      ownerId: params.ownerId,
      subjectId: 'subject-calculo-1',
      periodId: 'period-2026-2',
      title: params.title ?? 'Apuntes privados SN-10',
      visibility: params.visibility ?? MaterialVisibility.PRIVATE,
      status: params.status ?? MaterialStatus.ACTIVE,
      retentionUntil: null,
      createdAt: now,
      updatedAt: now,
    };
    materials.set(material.id, material);

    const source: StoredSource = {
      id: randomUUID(),
      materialId: material.id,
      reference: `doc-${randomUUID()}`,
      label: 'pdf',
      metadata: {
        format: 'pdf',
        fileName: 'apuntes.pdf',
        fileSize: 4096,
        purpose: 'study',
      },
      createdAt: now,
    };
    sources.set(source.id, source);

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

  const seedNormalizedVersion = (materialId: string, versionNumber = 1) => {
    const now = new Date();
    const version: StoredVersion = {
      id: randomUUID(),
      materialId,
      versionNumber,
      status: MaterialVersionStatus.READY,
      checksum: `checksum-${randomUUID()}`,
      createdAt: now,
    };
    versions.set(version.id, version);

    const block: StoredBlock = {
      id: randomUUID(),
      versionId: version.id,
      ordinal: 0,
      blockType: ContentBlockType.TEXT,
      text: 'Contenido académico privado de prueba para SN-10.',
      sourceLocator: {
        normalized: true,
        schemaVersion: 1,
        format: 'pdf',
        page: 1,
        pageCount: 1,
        blockIndexOnPage: 1,
        kind: 'paragraph',
        language: 'es',
        level: null,
        localizer: 'page:1#block:1',
        locator: 'page 1, block 1',
        sourceBlockOrdinal: 0,
        fragmentIndex: 1,
        fragmentCount: 1,
        documentId: `doc-${materialId}`,
        materialId,
        versionId: version.id,
        versionNumber,
      },
      createdAt: now,
    };
    blocks.set(block.id, block);

    const operation: StoredOperation = {
      id: randomUUID(),
      materialId,
      versionId: version.id,
      operationType: OperationType.NORMALIZE,
      status: OperationStatus.SUCCEEDED,
      idempotencyKey: null,
      errorCode: null,
      errorMessage: null,
      retentionUntil: new Date(now.getTime() + 7 * 86400 * 1000),
      createdAt: now,
      startedAt: now,
      completedAt: now,
    };
    operations.set(operation.id, operation);

    return { version, block, operation };
  };

  const hydrateMaterial = (
    material: StoredMaterial,
    permissionWhere?: { granteeId?: string },
  ) => {
    const owner = owners.get(material.ownerId)!;
    const matPermissions = [...permissions.values()].filter(
      (permission) =>
        permission.materialId === material.id &&
        (permissionWhere?.granteeId === undefined ||
          permission.granteeId === permissionWhere.granteeId),
    );
    const matSources = [...sources.values()]
      .filter((s) => s.materialId === material.id)
      .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
    const matVersions = [...versions.values()]
      .filter((v) => v.materialId === material.id)
      .sort((a, b) => b.versionNumber - a.versionNumber)
      .map((v) => ({
        ...v,
        operations: [...operations.values()]
          .filter((op) => op.versionId === v.id)
          .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime()),
      }));

    return {
      ...material,
      owner: { ...owner },
      permissions: matPermissions.map((p) => ({ ...p })),
      sources: matSources,
      versions: matVersions,
    };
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
        return hydrateMaterial(material, include?.permissions?.where);
      },
    },
    materialVersion: {
      findUnique: async ({
        where,
        include,
      }: {
        where: { id: string };
        include?: {
          material?: {
            include?: {
              permissions?: { where?: { granteeId?: string } };
            };
          };
        };
      }) => {
        const version = versions.get(where.id);
        if (!version) {
          return null;
        }
        const material = materials.get(version.materialId);
        return {
          ...version,
          ...(include?.material && material
            ? {
                material: hydrateMaterial(
                  material,
                  include.material.include?.permissions?.where,
                ),
              }
            : {}),
        };
      },
      findFirst: async ({
        where,
      }: {
        where: {
          materialId: string;
          versionNumber?: number;
          status?: MaterialVersionStatus;
        };
      }) => {
        const matches = [...versions.values()]
          .filter(
            (v) =>
              v.materialId === where.materialId &&
              (where.versionNumber === undefined ||
                v.versionNumber === where.versionNumber) &&
              (where.status === undefined || v.status === where.status),
          )
          .sort((a, b) => b.versionNumber - a.versionNumber);
        return matches[0] ?? null;
      },
    },
    contentBlock: {
      findMany: async ({ where }: { where: { versionId: string } }) =>
        [...blocks.values()]
          .filter((block) => block.versionId === where.versionId)
          .sort((a, b) => a.ordinal - b.ordinal),
      findUnique: async ({
        where,
        include,
      }: {
        where: { id: string };
        include?: {
          version?: {
            include?: {
              material?: {
                include?: {
                  permissions?: { where?: { granteeId?: string } };
                };
              };
            };
          };
        };
      }) => {
        const block = blocks.get(where.id);
        if (!block) {
          return null;
        }
        const version = versions.get(block.versionId);
        const material = version ? materials.get(version.materialId) : null;
        return {
          ...block,
          ...(include?.version && version
            ? {
                version: {
                  ...version,
                  ...(material
                    ? {
                        material: hydrateMaterial(
                          material,
                          include.version.include?.material?.include
                            ?.permissions?.where,
                        ),
                      }
                    : {}),
                },
              }
            : {}),
        };
      },
    },
    processingOperation: {
      findUnique: async ({
        where,
        include,
      }: {
        where: { id: string };
        include?: {
          material?: {
            include?: {
              permissions?: { where?: { granteeId?: string } };
            };
          };
        };
      }) => {
        const op = operations.get(where.id);
        if (!op) {
          return null;
        }
        const material = materials.get(op.materialId);
        if (!material) {
          return null;
        }
        return {
          ...op,
          material: hydrateMaterial(
            material,
            include?.material?.include?.permissions?.where,
          ),
        };
      },
    },
  };

  return {
    prisma,
    owners,
    materials,
    permissions,
    versions,
    blocks,
    operations,
    seedOwner,
    seedMaterial,
    grantViewer,
    seedNormalizedVersion,
  };
}

describe('MaterialAccessService unit tests (SN-10)', () => {
  it('should default material visibility to PRIVATE and allow owner read access across material, version, content, and operation paths when actor is owner', async () => {
    const store = createInMemoryAccessStore();
    const owner = store.seedOwner('owner-sn10-unit');
    const material = store.seedMaterial({ ownerId: owner.id });
    const { version, block, operation } = store.seedNormalizedVersion(
      material.id,
      1,
    );

    const accessService = new MaterialAccessService(
      new MaterialAccessRepository(store.prisma as unknown as PrismaService),
    );
    const normalizationService = new ContentNormalizationService(
      new NormalizationRepository(store.prisma as unknown as PrismaService),
      accessService,
    );

    expect(accessService.getDefaultVisibility()).toBe(
      MaterialVisibility.PRIVATE,
    );

    const matAccess = await accessService.authorizeMaterialRead(material.id, {
      actorId: owner.id,
    });
    expect(matAccess.accessRole).toBe('OWNER');
    expect(matAccess.grantedPermission).toBeNull();
    expect(matAccess.material.visibility).toBe(MaterialVisibility.PRIVATE);

    const verById = await accessService.authorizeMaterialVersionRead(
      { versionId: version.id },
      { ownerId: owner.externalId },
    );
    expect(verById.accessRole).toBe('OWNER');
    expect(verById.version.id).toBe(version.id);

    const blocksAccess = await accessService.authorizeContentBlocksRead(
      { materialId: material.id, versionNumber: 1 },
      { actorId: owner.id },
    );
    expect(blocksAccess.blocks).toHaveLength(1);
    expect(blocksAccess.blocks[0]?.id).toBe(block.id);

    const singleBlock = await accessService.authorizeContentBlockRead(
      block.id,
      { actorId: owner.externalId },
    );
    expect(singleBlock.block.id).toBe(block.id);

    const opAccess = await accessService.authorizeOperationRead(operation.id, {
      actorId: owner.id,
    });
    expect(opAccess.operation.id).toBe(operation.id);

    const fragments = await normalizationService.getNormalizedFragments({
      materialId: material.id,
      ownerId: owner.id,
    });
    expect(fragments.versionId).toBe(version.id);
    expect(fragments.fragments).toHaveLength(1);
  });

  it('should allow explicit MaterialPermission USER/VIEWER access across all read paths when material is ACTIVE', async () => {
    const store = createInMemoryAccessStore();
    const owner = store.seedOwner('owner-unit-viewer-test');
    const viewer = store.seedOwner('viewer-unit-test');
    const material = store.seedMaterial({
      ownerId: owner.id,
      visibility: MaterialVisibility.PRIVATE,
    });
    const permission = store.grantViewer(material.id, viewer.id);
    const { version, block, operation } = store.seedNormalizedVersion(
      material.id,
      1,
    );

    const accessService = new MaterialAccessService(
      new MaterialAccessRepository(store.prisma as unknown as PrismaService),
    );
    const normalizationService = new ContentNormalizationService(
      new NormalizationRepository(store.prisma as unknown as PrismaService),
      accessService,
    );

    const matAccess = await accessService.authorizeMaterialRead(material.id, {
      actorId: viewer.id,
    });
    expect(matAccess.accessRole).toBe(PermissionRole.VIEWER);
    expect(matAccess.grantedPermission).toEqual({
      id: permission.id,
      audience: AudienceType.USER,
      role: PermissionRole.VIEWER,
    });

    const verAccess = await accessService.authorizeMaterialVersionRead(
      { versionId: version.id },
      { actorId: viewer.externalId },
    );
    expect(verAccess.accessRole).toBe(PermissionRole.VIEWER);

    const blocksAccess = await accessService.authorizeContentBlocksRead(
      { materialId: material.id, versionId: version.id },
      { actorId: viewer.id },
    );
    expect(blocksAccess.blocks).toHaveLength(1);

    const singleBlock = await accessService.authorizeContentBlockRead(
      block.id,
      { actorId: viewer.id },
    );
    expect(singleBlock.accessRole).toBe(PermissionRole.VIEWER);

    const opAccess = await accessService.authorizeOperationRead(operation.id, {
      actorId: viewer.id,
    });
    expect(opAccess.accessRole).toBe(PermissionRole.VIEWER);

    const fragments = await normalizationService.getNormalizedFragments({
      materialId: material.id,
      actorId: viewer.externalId,
    });
    expect(fragments.fragments).toHaveLength(1);
  });

  it('should reject cross-owner access with 403 across all read paths when visibility is SHARED or client scopes are provided', async () => {
    const store = createInMemoryAccessStore();
    const owner = store.seedOwner('owner-cross-test');
    const intruder = store.seedOwner('intruder-cross-test');
    const privateMaterial = store.seedMaterial({
      ownerId: owner.id,
      visibility: MaterialVisibility.PRIVATE,
    });
    const sharedWithoutGrant = store.seedMaterial({
      ownerId: owner.id,
      visibility: MaterialVisibility.SHARED,
    });
    const privArtifacts = store.seedNormalizedVersion(privateMaterial.id, 1);
    const sharedArtifacts = store.seedNormalizedVersion(
      sharedWithoutGrant.id,
      1,
    );

    const accessService = new MaterialAccessService(
      new MaterialAccessRepository(store.prisma as unknown as PrismaService),
    );
    const normalizationService = new ContentNormalizationService(
      new NormalizationRepository(store.prisma as unknown as PrismaService),
      accessService,
    );

    for (const [mat, artifacts] of [
      [privateMaterial, privArtifacts],
      [sharedWithoutGrant, sharedArtifacts],
    ] as const) {
      const actorWithBroadScope = {
        actorId: intruder.id,
        scopes: ['syncnotes:read', 'syncnotes:write'],
      };

      await expect(
        accessService.authorizeMaterialRead(mat.id, actorWithBroadScope),
      ).rejects.toBeInstanceOf(ForbiddenException);

      await expect(
        accessService.authorizeMaterialVersionRead(
          { versionId: artifacts.version.id },
          actorWithBroadScope,
        ),
      ).rejects.toBeInstanceOf(ForbiddenException);

      await expect(
        accessService.authorizeContentBlocksRead(
          { materialId: mat.id, versionId: artifacts.version.id },
          actorWithBroadScope,
        ),
      ).rejects.toBeInstanceOf(ForbiddenException);

      await expect(
        accessService.authorizeContentBlockRead(
          artifacts.block.id,
          actorWithBroadScope,
        ),
      ).rejects.toBeInstanceOf(ForbiddenException);

      await expect(
        accessService.authorizeOperationRead(
          artifacts.operation.id,
          actorWithBroadScope,
        ),
      ).rejects.toBeInstanceOf(ForbiddenException);

      await expect(
        normalizationService.getNormalizedFragments({
          materialId: mat.id,
          actorId: intruder.id,
          scopes: ['syncnotes:read'],
        }),
      ).rejects.toBeInstanceOf(ForbiddenException);
    }
  });

  it('should never trust a client scope alone and reject access with 401 across all read paths when identity is missing', async () => {
    const store = createInMemoryAccessStore();
    const owner = store.seedOwner('owner-scope-only');
    const material = store.seedMaterial({ ownerId: owner.id });
    const { version, block, operation } = store.seedNormalizedVersion(
      material.id,
      1,
    );

    const accessService = new MaterialAccessService(
      new MaterialAccessRepository(store.prisma as unknown as PrismaService),
    );
    const normalizationService = new ContentNormalizationService(
      new NormalizationRepository(store.prisma as unknown as PrismaService),
      accessService,
    );

    const scopeOnlyInput = { scopes: 'syncnotes:read syncnotes:write' };

    await expect(
      accessService.authorizeMaterialRead(material.id, scopeOnlyInput),
    ).rejects.toBeInstanceOf(UnauthorizedException);

    await expect(
      accessService.authorizeMaterialVersionRead(
        { versionId: version.id },
        scopeOnlyInput,
      ),
    ).rejects.toBeInstanceOf(UnauthorizedException);

    await expect(
      accessService.authorizeContentBlocksRead(
        { materialId: material.id },
        scopeOnlyInput,
      ),
    ).rejects.toBeInstanceOf(UnauthorizedException);

    await expect(
      accessService.authorizeContentBlockRead(block.id, scopeOnlyInput),
    ).rejects.toBeInstanceOf(UnauthorizedException);

    await expect(
      accessService.authorizeOperationRead(operation.id, scopeOnlyInput),
    ).rejects.toBeInstanceOf(UnauthorizedException);

    await expect(
      normalizationService.getNormalizedFragments({
        materialId: material.id,
        scopes: ['syncnotes:read'],
      }),
    ).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('should reject access with 403 for owner, explicit viewer, and cross-user when material is ARCHIVED or REVOKED', async () => {
    const store = createInMemoryAccessStore();
    const owner = store.seedOwner('owner-inactive-test');
    const viewer = store.seedOwner('viewer-inactive-test');
    const outsider = store.seedOwner('outsider-inactive-test');

    const archivedMat = store.seedMaterial({
      ownerId: owner.id,
      status: MaterialStatus.ARCHIVED,
    });
    store.grantViewer(archivedMat.id, viewer.id);
    const archivedArtifacts = store.seedNormalizedVersion(archivedMat.id, 1);

    const revokedMat = store.seedMaterial({
      ownerId: owner.id,
      status: MaterialStatus.REVOKED,
    });
    store.grantViewer(revokedMat.id, viewer.id);
    const revokedArtifacts = store.seedNormalizedVersion(revokedMat.id, 1);

    const accessService = new MaterialAccessService(
      new MaterialAccessRepository(store.prisma as unknown as PrismaService),
    );
    const normalizationService = new ContentNormalizationService(
      new NormalizationRepository(store.prisma as unknown as PrismaService),
      accessService,
    );

    for (const [mat, artifacts, expectedCode] of [
      [archivedMat, archivedArtifacts, 'MATERIAL_ARCHIVED'],
      [revokedMat, revokedArtifacts, 'MATERIAL_REVOKED'],
    ] as const) {
      for (const authorizedUser of [owner, viewer]) {
        await expect(
          accessService.authorizeMaterialRead(mat.id, {
            actorId: authorizedUser.id,
          }),
        ).rejects.toMatchObject({
          response: { code: expectedCode },
        });

        await expect(
          accessService.authorizeMaterialVersionRead(
            { versionId: artifacts.version.id },
            { actorId: authorizedUser.id },
          ),
        ).rejects.toMatchObject({
          response: { code: expectedCode },
        });

        await expect(
          accessService.authorizeContentBlocksRead(
            { materialId: mat.id },
            { actorId: authorizedUser.id },
          ),
        ).rejects.toMatchObject({
          response: { code: expectedCode },
        });

        await expect(
          accessService.authorizeContentBlockRead(artifacts.block.id, {
            actorId: authorizedUser.id,
          }),
        ).rejects.toMatchObject({
          response: { code: expectedCode },
        });

        await expect(
          accessService.authorizeOperationRead(artifacts.operation.id, {
            actorId: authorizedUser.id,
          }),
        ).rejects.toMatchObject({
          response: { code: expectedCode },
        });

        await expect(
          normalizationService.getNormalizedFragments({
            materialId: mat.id,
            actorId: authorizedUser.id,
          }),
        ).rejects.toMatchObject({
          response: { code: expectedCode },
        });
      }

      // Cross-user gets MATERIAL_NOT_AUTHORIZED without leaking archived/revoked state
      await expect(
        accessService.authorizeMaterialRead(mat.id, { actorId: outsider.id }),
      ).rejects.toMatchObject({
        response: { code: 'MATERIAL_NOT_AUTHORIZED' },
      });
    }
  });

  it('should reject material, version, block, and operation reads with 404 for authenticated actors when IDs are unknown or malformed', async () => {
    const store = createInMemoryAccessStore();
    const owner = store.seedOwner('owner-unknown-test');
    const ownedMaterial = store.seedMaterial({ ownerId: owner.id });
    const otherOwner = store.seedOwner('owner-other-version');
    const otherMaterial = store.seedMaterial({ ownerId: otherOwner.id });
    const otherArtifacts = store.seedNormalizedVersion(otherMaterial.id, 1);

    const accessService = new MaterialAccessService(
      new MaterialAccessRepository(store.prisma as unknown as PrismaService),
    );

    await expect(
      accessService.authorizeMaterialRead('not-a-uuid', { actorId: owner.id }),
    ).rejects.toBeInstanceOf(NotFoundException);

    await expect(
      accessService.authorizeMaterialRead(randomUUID(), { actorId: owner.id }),
    ).rejects.toBeInstanceOf(NotFoundException);

    await expect(
      accessService.authorizeMaterialVersionRead(
        { materialId: ownedMaterial.id, versionId: otherArtifacts.version.id },
        { actorId: owner.id },
      ),
    ).rejects.toBeInstanceOf(NotFoundException);

    await expect(
      accessService.authorizeMaterialVersionRead(
        { versionId: randomUUID() },
        { actorId: owner.id },
      ),
    ).rejects.toBeInstanceOf(NotFoundException);

    await expect(
      accessService.authorizeContentBlockRead(randomUUID(), {
        actorId: owner.id,
      }),
    ).rejects.toBeInstanceOf(NotFoundException);

    await expect(
      accessService.authorizeOperationRead(randomUUID(), { actorId: owner.id }),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('should support overriding SYNCNOTES_ACTOR_IDENTITY_RESOLVER via NestJS DI when resolving actor identity without external auth coupling', async () => {
    const store = createInMemoryAccessStore();
    const owner = store.seedOwner('owner-injectable-boundary');
    const material = store.seedMaterial({ ownerId: owner.id });
    const { operation } = store.seedNormalizedVersion(material.id, 1);

    const resolveActor = vi.fn().mockResolvedValue({
      ownerId: owner.id,
      externalId: owner.externalId,
      displayName: owner.displayName,
      scopes: ['syncnotes:read'],
    });
    const customResolver: SyncnotesActorIdentityResolver = { resolveActor };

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
      const accessService = moduleFixture.get(MaterialAccessService);
      const access = await accessService.authorizeMaterialRead(material.id, {});
      expect(access.accessRole).toBe('OWNER');
      expect(resolveActor).toHaveBeenCalledTimes(1);

      const response = await request(app.getHttpServer())
        .get(`/api/v1/syncnotes/operations/${operation.id}`)
        .expect(200);
      expect(response.body.operationId).toBe(operation.id);
      expect(response.body.status).toBe('succeeded');

      // When the injected boundary resolves no actor, access is denied (401)
      resolveActor.mockResolvedValueOnce(null);
      await request(app.getHttpServer())
        .get(`/api/v1/syncnotes/operations/${operation.id}`)
        .set('x-syncnotes-scope', 'syncnotes:read')
        .expect(401)
        .expect((res) => {
          expect(res.body.code).toBe('AUTHENTICATION_REQUIRED');
        });
    } finally {
      await app.close();
    }
  });
});

const databaseSuite = process.env.DATABASE_URL ? describe : describe.skip;

databaseSuite('SyncNotes MaterialAccessService PostgreSQL integration (SN-10)', () => {
  it(
    'should keep imported materials PRIVATE by default and enforce owner, viewer, cross-user, scope-only, archived/revoked, and unknown access across all read paths when integrated with PostgreSQL',
    async () => {
      const moduleFixture = await Test.createTestingModule({
        imports: [SyncnotesModule],
      })
        .overrideProvider(SYNCNOTES_IMPORT_JOB_EXECUTOR)
        .useValue({ execute: defaultExecuteImportJob })
        .compile();

      const app = moduleFixture.createNestApplication();
      await app.init();

      const prisma = moduleFixture.get(PrismaService);
      const worker = moduleFixture.get(SyncnotesImportWorker);
      const accessService = moduleFixture.get(MaterialAccessService);
      const normalizationService = moduleFixture.get(
        ContentNormalizationService,
      );

      const createdMaterialIds: string[] = [];
      const createdOwnerIds: string[] = [];

      try {
        const owner = await prisma.owner.create({
          data: {
            externalId: `sn10-owner-${randomUUID()}`,
            displayName: 'Propietario Sintético A',
          },
        });
        createdOwnerIds.push(owner.id);

        const viewer = await prisma.owner.create({
          data: {
            externalId: `sn10-viewer-${randomUUID()}`,
            displayName: 'Lector Autorizado B',
          },
        });
        createdOwnerIds.push(viewer.id);

        const otherUser = await prisma.owner.create({
          data: {
            externalId: `sn10-other-${randomUUID()}`,
            displayName: 'Otro Usuario Sintético C',
          },
        });
        createdOwnerIds.push(otherUser.id);

        // 1. Import enforces PRIVATE visibility by default even if caller injects visibility: 'SHARED'
        const importAccepted = await request(app.getHttpServer())
          .post('/api/v1/syncnotes/materials/import')
          .send({
            documentId: `sn10-doc-${randomUUID()}`,
            ownerId: owner.id,
            subjectId: 'subject-seguridad-nube',
            periodId: 'period-2026-2',
            purpose: 'study',
            fileName: 'apuntes-privados.pdf',
            fileSize: 4096,
            mediaType: 'application/pdf',
            extension: '.pdf',
            visibility: 'SHARED',
            metadata: { title: 'Apuntes Privados SN-10' },
          })
          .expect(202);

        const materialId: string = importAccepted.body.materialId;
        const operationId: string = importAccepted.body.operationId;
        createdMaterialIds.push(materialId);

        await worker.waitForOperation(operationId);

        const persistedMaterial = await prisma.studyMaterial.findUnique({
          where: { id: materialId },
          include: { permissions: true },
        });
        expect(persistedMaterial?.visibility).toBe(MaterialVisibility.PRIVATE);
        expect(persistedMaterial?.status).toBe(MaterialStatus.ACTIVE);
        expect(persistedMaterial?.permissions).toHaveLength(0);

        // Persist a normalized READY version with a ContentBlock for content/version checks
        const version = await prisma.materialVersion.create({
          data: {
            materialId,
            versionNumber: 1,
            status: MaterialVersionStatus.READY,
            checksum: `sn10-checksum-${randomUUID()}`,
            blocks: {
              create: {
                ordinal: 0,
                blockType: ContentBlockType.TEXT,
                text: 'Resumen confidencial de seguridad y control de acceso.',
                sourceLocator: {
                  normalized: true,
                  schemaVersion: 1,
                  format: 'pdf',
                  page: 1,
                  pageCount: 1,
                  blockIndexOnPage: 1,
                  kind: 'paragraph',
                  language: 'es',
                  level: null,
                  localizer: 'page:1#block:1',
                  locator: 'page 1, block 1',
                  sourceBlockOrdinal: 0,
                  fragmentIndex: 1,
                  fragmentCount: 1,
                  documentId: 'sn10-doc',
                  materialId,
                  versionNumber: 1,
                },
              },
            },
            operations: {
              create: {
                materialId,
                operationType: OperationType.NORMALIZE,
                status: OperationStatus.SUCCEEDED,
              },
            },
          },
          include: { blocks: true },
        });
        const blockId = version.blocks[0]!.id;

        // 2. Owner access succeeds across all read paths & HTTP operation status
        const ownerMat = await accessService.authorizeMaterialRead(materialId, {
          actorId: owner.id,
        });
        expect(ownerMat.accessRole).toBe('OWNER');

        const ownerBlocks = await accessService.authorizeContentBlocksRead(
          { materialId, versionId: version.id },
          { actorId: owner.externalId },
        );
        expect(ownerBlocks.blocks).toHaveLength(1);

        const ownerSingleBlock = await accessService.authorizeContentBlockRead(
          blockId,
          { actorId: owner.id },
        );
        expect(ownerSingleBlock.block.id).toBe(blockId);

        const ownerFragments =
          await normalizationService.getNormalizedFragments({
            materialId,
            ownerId: owner.id,
          });
        expect(ownerFragments.fragments).toHaveLength(1);

        await request(app.getHttpServer())
          .get(`/api/v1/syncnotes/operations/${operationId}`)
          .set('x-owner-id', owner.id)
          .expect(200)
          .expect((res) => {
            expect(res.body.status).toBe('succeeded');
            expect(res.body.materialId).toBe(materialId);
          });

        // 3. Unauthenticated & client-scope-only requests are rejected (401)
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

        await expect(
          normalizationService.getNormalizedFragments({
            materialId,
            scopes: ['syncnotes:read'],
          }),
        ).rejects.toBeInstanceOf(UnauthorizedException);

        // 4. Cross-user access is rejected with 403 across all read paths (even with scope)
        await expect(
          accessService.authorizeMaterialRead(materialId, {
            actorId: otherUser.id,
            scopes: ['syncnotes:read'],
          }),
        ).rejects.toBeInstanceOf(ForbiddenException);

        await expect(
          accessService.authorizeMaterialVersionRead(
            { versionId: version.id },
            { actorId: otherUser.id },
          ),
        ).rejects.toBeInstanceOf(ForbiddenException);

        await expect(
          accessService.authorizeContentBlockRead(blockId, {
            actorId: otherUser.id,
          }),
        ).rejects.toBeInstanceOf(ForbiddenException);

        await expect(
          normalizationService.getNormalizedFragments({
            materialId,
            actorId: otherUser.id,
            scopes: ['syncnotes:read'],
          }),
        ).rejects.toBeInstanceOf(ForbiddenException);

        await request(app.getHttpServer())
          .get(`/api/v1/syncnotes/operations/${operationId}`)
          .set('x-owner-id', otherUser.id)
          .set('x-syncnotes-scope', 'syncnotes:read')
          .expect(403)
          .expect((res) => {
            expect(res.body.code).toBe('OPERATION_NOT_AUTHORIZED');
          });

        // Listing scope hides private material from otherUser and viewer (before grant)
        const otherVisibleBefore = await prisma.studyMaterial.findMany({
          where: {
            AND: [
              { id: materialId },
              accessService.buildReadableMaterialsWhere({
                ownerId: otherUser.id,
              }),
            ],
          },
        });
        expect(otherVisibleBefore).toHaveLength(0);

        const viewerVisibleBefore = await prisma.studyMaterial.findMany({
          where: {
            AND: [
              { id: materialId },
              accessService.buildReadableMaterialsWhere({
                ownerId: viewer.id,
              }),
            ],
          },
        });
        expect(viewerVisibleBefore).toHaveLength(0);

        // 5. Grant explicit MaterialPermission (USER, VIEWER) to viewer -> viewer allowed, otherUser still 403
        await prisma.materialPermission.create({
          data: {
            materialId,
            granteeId: viewer.id,
            audience: AudienceType.USER,
            role: PermissionRole.VIEWER,
          },
        });

        const viewerMat = await accessService.authorizeMaterialRead(
          materialId,
          { actorId: viewer.id },
        );
        expect(viewerMat.accessRole).toBe(PermissionRole.VIEWER);

        const viewerFragments =
          await normalizationService.getNormalizedFragments({
            materialId,
            actorId: viewer.externalId,
          });
        expect(viewerFragments.fragments).toHaveLength(1);

        await request(app.getHttpServer())
          .get(`/api/v1/syncnotes/operations/${operationId}`)
          .set('x-owner-id', viewer.externalId)
          .expect(200)
          .expect((res) => {
            expect(res.body.operationId).toBe(operationId);
          });

        const viewerVisibleAfter = await prisma.studyMaterial.findMany({
          where: {
            AND: [
              { id: materialId },
              accessService.buildReadableMaterialsWhere({
                ownerId: viewer.id,
              }),
            ],
          },
        });
        expect(viewerVisibleAfter).toHaveLength(1);

        // Even if visibility is changed to SHARED, otherUser without MaterialPermission is still rejected with 403
        await prisma.studyMaterial.update({
          where: { id: materialId },
          data: { visibility: MaterialVisibility.SHARED },
        });
        await expect(
          accessService.authorizeMaterialRead(materialId, {
            actorId: otherUser.id,
          }),
        ).rejects.toBeInstanceOf(ForbiddenException);

        // 6. ARCHIVED material is rejected with 403 for owner and viewer and excluded from readable list
        await prisma.studyMaterial.update({
          where: { id: materialId },
          data: { status: MaterialStatus.ARCHIVED },
        });

        for (const actor of [owner, viewer]) {
          await expect(
            accessService.authorizeMaterialRead(materialId, {
              actorId: actor.id,
            }),
          ).rejects.toMatchObject({
            response: { code: 'MATERIAL_ARCHIVED' },
          });

          await expect(
            normalizationService.getNormalizedFragments({
              materialId,
              actorId: actor.id,
            }),
          ).rejects.toMatchObject({
            response: { code: 'MATERIAL_ARCHIVED' },
          });

          await request(app.getHttpServer())
            .get(`/api/v1/syncnotes/operations/${operationId}`)
            .set('x-owner-id', actor.id)
            .expect(403)
            .expect((res) => {
              expect(res.body.code).toBe('MATERIAL_ARCHIVED');
            });
        }

        const ownerVisibleArchived = await prisma.studyMaterial.findMany({
          where: {
            AND: [
              { id: materialId },
              accessService.buildReadableMaterialsWhere({ ownerId: owner.id }),
            ],
          },
        });
        expect(ownerVisibleArchived).toHaveLength(0);

        // 7. REVOKED material is rejected with 403 for owner and viewer
        await prisma.studyMaterial.update({
          where: { id: materialId },
          data: { status: MaterialStatus.REVOKED },
        });

        for (const actor of [owner, viewer]) {
          await expect(
            accessService.authorizeMaterialRead(materialId, {
              actorId: actor.id,
            }),
          ).rejects.toMatchObject({
            response: { code: 'MATERIAL_REVOKED' },
          });

          await expect(
            accessService.authorizeContentBlockRead(blockId, {
              actorId: actor.id,
            }),
          ).rejects.toMatchObject({
            response: { code: 'MATERIAL_REVOKED' },
          });

          await request(app.getHttpServer())
            .get(`/api/v1/syncnotes/operations/${operationId}`)
            .set('x-owner-id', actor.id)
            .expect(403)
            .expect((res) => {
              expect(res.body.code).toBe('MATERIAL_REVOKED');
            });
        }

        // 8. Unknown material/version/block/operation return 404 for authenticated owner
        await expect(
          accessService.authorizeMaterialRead(randomUUID(), {
            actorId: owner.id,
          }),
        ).rejects.toBeInstanceOf(NotFoundException);

        await expect(
          accessService.authorizeMaterialVersionRead(
            { versionId: randomUUID() },
            { actorId: owner.id },
          ),
        ).rejects.toBeInstanceOf(NotFoundException);

        await expect(
          accessService.authorizeContentBlockRead(randomUUID(), {
            actorId: owner.id,
          }),
        ).rejects.toBeInstanceOf(NotFoundException);

        await request(app.getHttpServer())
          .get(`/api/v1/syncnotes/operations/${randomUUID()}`)
          .set('x-owner-id', owner.id)
          .expect(404)
          .expect((res) => {
            expect(res.body.code).toBe('OPERATION_NOT_FOUND');
          });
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
});
