import { randomUUID } from 'node:crypto';
import { ServiceUnavailableException } from '@nestjs/common';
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
import { vi } from 'vitest';
import { MAX_CONSULTATION_QUESTION_LENGTH } from './presentation/dto/consultation.dto.js';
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

interface StoredOperation {
  id: string;
  materialId: string;
  versionId: string | null;
  operationType: OperationType;
  status: OperationStatus;
  errorCode: string | null;
  errorMessage: string | null;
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

function createInMemoryConsultationStore() {
  const owners = new Map<string, StoredOwner>();
  const materials = new Map<string, StoredMaterial>();
  const sources = new Map<string, StoredSource>();
  const versions = new Map<string, StoredVersion>();
  const blocks = new Map<string, StoredBlock>();
  const permissions = new Map<string, StoredPermission>();
  const operations = new Map<string, StoredOperation>();
  let forceOwnerFindUniqueError: Error | null = null;
  let forceFindManyError: Error | null = null;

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
    createdAt?: Date;
  }): StoredMaterial => {
    const createdAt = params.createdAt ?? new Date();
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
      updatedAt: createdAt,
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
  }): StoredSource => {
    const source: StoredSource = {
      id: randomUUID(),
      materialId: params.materialId,
      sourceType: params.sourceType ?? SourceType.EXTERNAL_REFERENCE,
      reference: params.reference ?? null,
      label: params.label ?? 'pdf',
      metadata: params.metadata ?? null,
      createdAt: new Date(),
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
      createdAt: new Date(),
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
  }): StoredBlock => {
    const block: StoredBlock = {
      id: randomUUID(),
      versionId: params.versionId,
      ordinal: params.ordinal,
      blockType: params.blockType,
      text: params.text,
      sourceLocator: params.sourceLocator,
      createdAt: new Date(),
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

  const seedOperation = (params: {
    materialId: string;
    versionId?: string | null;
    operationType?: OperationType;
    status: OperationStatus;
    errorCode?: string | null;
    errorMessage?: string | null;
    createdAt?: Date;
  }): StoredOperation => {
    const operation: StoredOperation = {
      id: randomUUID(),
      materialId: params.materialId,
      versionId: params.versionId ?? null,
      operationType: params.operationType ?? OperationType.INGEST,
      status: params.status,
      errorCode: params.errorCode ?? null,
      errorMessage: params.errorMessage ?? null,
      createdAt: params.createdAt ?? new Date(),
    };
    operations.set(operation.id, operation);
    return operation;
  };

  const matchesWhere = (
    material: StoredMaterial,
    where?: Prisma.StudyMaterialWhereInput,
  ): boolean => {
    if (!where) {
      return true;
    }
    if (where.AND) {
      const clauses = Array.isArray(where.AND) ? where.AND : [where.AND];
      if (!clauses.every((clause) => matchesWhere(material, clause))) {
        return false;
      }
    }
    if (where.OR) {
      if (!where.OR.some((clause) => matchesWhere(material, clause))) {
        return false;
      }
    }
    if (typeof where.id === 'string' && material.id !== where.id) {
      return false;
    }
    if (typeof where.ownerId === 'string' && material.ownerId !== where.ownerId) {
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
    if (where.status !== undefined && material.status !== where.status) {
      return false;
    }
    if (where.permissions?.some) {
      const cond = where.permissions.some;
      const hasMatch = [...permissions.values()].some(
        (permission) =>
          permission.materialId === material.id &&
          (cond.granteeId === undefined ||
            permission.granteeId === cond.granteeId) &&
          (cond.audience === undefined ||
            permission.audience === cond.audience) &&
          (cond.role === undefined || permission.role === cond.role),
      );
      if (!hasMatch) {
        return false;
      }
    }
    return true;
  };

  const prisma = {
    owner: {
      findUnique: async ({
        where,
      }: {
        where: { id?: string; externalId?: string };
      }) => {
        if (forceOwnerFindUniqueError) {
          throw forceOwnerFindUniqueError;
        }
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
          owner?: unknown;
          permissions?: { where?: { granteeId?: string } };
        };
      }) => {
        const material = materials.get(where.id);
        if (!material) {
          return null;
        }
        const owner = owners.get(material.ownerId)!;
        const granteeId = include?.permissions?.where?.granteeId;
        const matchedPermissions = [...permissions.values()].filter(
          (p) =>
            p.materialId === material.id &&
            (granteeId === undefined || p.granteeId === granteeId),
        );
        return {
          ...material,
          owner,
          permissions: matchedPermissions,
        };
      },
      findMany: async ({
        where,
      }: {
        where?: Prisma.StudyMaterialWhereInput;
      }) => {
        if (forceFindManyError) {
          throw forceFindManyError;
        }
        return [...materials.values()]
          .filter((material) => matchesWhere(material, where))
          .sort(
            (a, b) =>
              b.createdAt.getTime() - a.createdAt.getTime() ||
              a.id.localeCompare(b.id),
          )
          .map((material) => {
            const owner = owners.get(material.ownerId)!;
            const matSources = [...sources.values()]
              .filter((s) => s.materialId === material.id)
              .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
              .slice(0, 1);
            const matVersions = [...versions.values()]
              .filter((v) => v.materialId === material.id)
              .sort((a, b) => b.versionNumber - a.versionNumber)
              .map((version) => ({
                ...version,
                blocks: [...blocks.values()]
                  .filter((b) => b.versionId === version.id)
                  .sort((a, b) => a.ordinal - b.ordinal),
              }));
            const matOperations = [...operations.values()]
              .filter((op) => op.materialId === material.id)
              .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
              .slice(0, 1);
            return {
              ...material,
              owner,
              sources: matSources,
              versions: matVersions,
              operations: matOperations,
            };
          });
      },
    },
    materialVersion: {
      findFirst: async ({
        where,
      }: {
        where: {
          materialId?: string;
          versionNumber?: number;
          status?: MaterialVersionStatus;
        };
      }) => {
        const list = [...versions.values()]
          .filter(
            (v) =>
              (where.materialId === undefined ||
                v.materialId === where.materialId) &&
              (where.versionNumber === undefined ||
                v.versionNumber === where.versionNumber) &&
              (where.status === undefined || v.status === where.status),
          )
          .sort((a, b) => b.versionNumber - a.versionNumber);
        return list[0] ?? null;
      },
      findMany: async ({ where }: { where?: { materialId?: string } }) =>
        [...versions.values()]
          .filter(
            (v) =>
              where?.materialId === undefined ||
              v.materialId === where.materialId,
          )
          .sort((a, b) => b.versionNumber - a.versionNumber)
          .map((v) => ({
            ...v,
            _count: {
              blocks: [...blocks.values()].filter((b) => b.versionId === v.id)
                .length,
            },
          })),
    },
    contentBlock: {
      findMany: async ({ where }: { where?: { versionId?: string } }) =>
        [...blocks.values()]
          .filter(
            (b) =>
              where?.versionId === undefined || b.versionId === where.versionId,
          )
          .sort((a, b) => a.ordinal - b.ordinal),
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
    seedOperation,
    setForceOwnerFindUniqueError: (err: Error | null) => {
      forceOwnerFindUniqueError = err;
    },
    setForceFindManyError: (err: Error | null) => {
      forceFindManyError = err;
    },
  };
}

describe('SyncNotes POST /api/v1/syncnotes/consultas (SN-13)', () => {
  it('should answer supported questions with citations, block unauthorized fragments, validate inputs, and distinguish technical errors when querying POST /consultas', async () => {
    const store = createInMemoryConsultationStore();
    const ownerA = store.seedOwner('student-a', 'Ana Propietaria');
    const viewerB = store.seedOwner('student-b', 'Beto Lector');
    const intruderC = store.seedOwner('student-c', 'Carlos Externo');

    const matA = store.seedMaterial({
      ownerId: ownerA.id,
      subjectId: 'subject-calculo-1',
      periodId: 'period-2026-1',
      title: 'Apuntes de Cálculo I',
      visibility: MaterialVisibility.PRIVATE,
      status: MaterialStatus.ACTIVE,
    });
    const srcA = store.seedSource({
      materialId: matA.id,
      reference: 'doc-calc-a',
      label: 'pdf',
    });
    const verA = store.seedVersion({
      materialId: matA.id,
      versionNumber: 2,
      status: MaterialVersionStatus.READY,
    });
    const blockA = store.seedBlock({
      versionId: verA.id,
      ordinal: 0,
      blockType: ContentBlockType.TEXT,
      text: 'El teorema fundamental del cálculo relaciona la derivación y la integración definida.',
      sourceLocator: {
        format: 'pdf',
        page: 1,
        blockIndexOnPage: 1,
        localizer: 'page:1#block:1',
        kind: 'paragraph',
        documentId: 'doc-calc-a',
      },
    });
    store.grantViewer(matA.id, viewerB.id);

    // Private material owned by A with secret content NOT shared with B or C
    const privateSecretMat = store.seedMaterial({
      ownerId: ownerA.id,
      subjectId: 'subject-criptografia',
      periodId: 'period-2026-1',
      title: 'Apuntes Privados de Criptografía',
      visibility: MaterialVisibility.SHARED, // SHARED without explicit VIEWER still denied
      status: MaterialStatus.ACTIVE,
    });
    const secretVer = store.seedVersion({
      materialId: privateSecretMat.id,
      versionNumber: 1,
      status: MaterialVersionStatus.READY,
    });
    store.seedBlock({
      versionId: secretVer.id,
      ordinal: 0,
      blockType: ContentBlockType.TEXT,
      text: 'El algoritmo Diffie-Hellman permite intercambio seguro de claves criptográficas.',
      sourceLocator: { page: 4, blockIndexOnPage: 2 },
    });

    // Revoked material owned by A
    const revokedMat = store.seedMaterial({
      ownerId: ownerA.id,
      subjectId: 'subject-calculo-1',
      periodId: 'period-2026-1',
      title: 'Apuntes Revocados de Topología',
      status: MaterialStatus.REVOKED,
    });
    const revokedVer = store.seedVersion({
      materialId: revokedMat.id,
      versionNumber: 1,
      status: MaterialVersionStatus.READY,
    });
    store.seedBlock({
      versionId: revokedVer.id,
      ordinal: 0,
      blockType: ContentBlockType.TEXT,
      text: 'Un espacio topológico compacto satisface la propiedad de subcubrimiento finito.',
      sourceLocator: { page: 1, blockIndexOnPage: 1 },
    });

    const moduleFixture = await Test.createTestingModule({
      imports: [SyncnotesModule],
    })
      .overrideProvider(PrismaService)
      .useValue(store.prisma)
      .overrideProvider(SyncnotesImportWorker)
      .useValue({ enqueue: () => undefined, waitForIdle: async () => undefined })
      .compile();

    const app = moduleFixture.createNestApplication();
    await app.init();

    try {
      // 1. Supported question by owner -> 200 answered with complete citation traceability
      const ownerRes = await request(app.getHttpServer())
        .post('/api/v1/syncnotes/consultas')
        .set('x-owner-id', ownerA.id)
        .send({
          question: '¿Qué relaciona el teorema fundamental del cálculo?',
          subjectId: 'subject-calculo-1',
        })
        .expect(200);

      expect(ownerRes.body.data.answerStatus).toBe('answered');
      expect(ownerRes.body.data.limitations).toEqual([]);
      expect(ownerRes.body.data.citations).toHaveLength(1);
      expect(ownerRes.body.data.citations[0]).toMatchObject({
        materialId: matA.id,
        fragmentId: blockA.id,
        blockId: blockA.id,
        versionId: verA.id,
        versionNumber: 2,
        sourceVersion: 2,
        ownerId: ownerA.id,
        ownerExternalId: ownerA.externalId,
        ownerDisplayName: 'Ana Propietaria',
        authorId: ownerA.externalId,
        title: 'Apuntes de Cálculo I',
        locator: 'page:1#block:1',
        sourceId: srcA.id,
        documentId: 'doc-calc-a',
        url: `/api/v1/syncnotes/materials/${matA.id}/content?versionNumber=2`,
        contentUrl: `/api/v1/syncnotes/materials/${matA.id}/content?versionNumber=2`,
      });

      // Deterministic repeatability
      const repeatRes = await request(app.getHttpServer())
        .post('/api/v1/syncnotes/consultas')
        .set('x-owner-id', ownerA.id)
        .send({
          question: '¿Qué relaciona el teorema fundamental del cálculo?',
          subjectId: 'subject-calculo-1',
        })
        .expect(200);
      expect(repeatRes.body.data).toEqual(ownerRes.body.data);

      // 2. Explicit VIEWER can consult matA and citation attributes ownerA (not viewerB)
      const viewerRes = await request(app.getHttpServer())
        .post('/api/v1/syncnotes/consultas')
        .send({
          question: '¿Qué dice el teorema fundamental del cálculo?',
          ownerId: viewerB.externalId,
        })
        .expect(200);

      expect(viewerRes.body.data.answerStatus).toBe('answered');
      expect(viewerRes.body.data.citations[0]?.ownerId).toBe(ownerA.id);
      expect(viewerRes.body.data.citations[0]?.authorId).toBe(ownerA.externalId);

      // 3. Unauthorized material: viewerB and intruderC NEVER receive fragments from privateSecretMat
      for (const actorId of [viewerB.id, intruderC.id]) {
        const deniedTopic = await request(app.getHttpServer())
          .post('/api/v1/syncnotes/consultas')
          .set('x-owner-id', actorId)
          .set('x-syncnotes-scope', 'syncnotes:read')
          .send({
            question: '¿Qué permite el algoritmo Diffie-Hellman?',
          })
          .expect(200);

        expect(deniedTopic.body.data.answerStatus).toBe('insufficient_evidence');
        expect(deniedTopic.body.data.citations).toEqual([]);
        expect(deniedTopic.body.data.limitations.length).toBeGreaterThanOrEqual(1);
        expect(deniedTopic.body.data.answer).not.toContain('Diffie-Hellman');
      }

      // Explicit unauthorized materialId is rejected with 403
      await request(app.getHttpServer())
        .post('/api/v1/syncnotes/consultas')
        .set('x-owner-id', intruderC.id)
        .send({
          question: '¿Qué relaciona el teorema fundamental del cálculo?',
          materialId: matA.id,
        })
        .expect(403)
        .expect((res) => {
          expect(res.body.code).toBe('MATERIAL_NOT_AUTHORIZED');
        });

      // Revoked material is never cited in general consultation and returns 403 when targeted directly
      const revokedQuery = await request(app.getHttpServer())
        .post('/api/v1/syncnotes/consultas')
        .set('x-owner-id', ownerA.id)
        .send({ question: '¿Qué satisface un espacio topológico compacto?' })
        .expect(200);
      expect(revokedQuery.body.data.answerStatus).toBe('insufficient_evidence');
      expect(revokedQuery.body.data.citations).toEqual([]);

      await request(app.getHttpServer())
        .post('/api/v1/syncnotes/consultas')
        .set('x-owner-id', ownerA.id)
        .send({
          question: '¿Qué satisface un espacio topológico compacto?',
          materialId: revokedMat.id,
        })
        .expect(403)
        .expect((res) => {
          expect(res.body.code).toBe('MATERIAL_REVOKED');
        });

      // 4. Authentication & actor conflict boundaries
      await request(app.getHttpServer())
        .post('/api/v1/syncnotes/consultas')
        .set('x-syncnotes-scope', 'syncnotes:read')
        .send({ question: '¿Qué es una integral?' })
        .expect(401)
        .expect((res) => {
          expect(res.body.code).toBe('AUTHENTICATION_REQUIRED');
        });

      await request(app.getHttpServer())
        .post('/api/v1/syncnotes/consultas')
        .set('x-owner-id', ownerA.id)
        .send({ question: '¿Qué es una integral?', ownerId: viewerB.id })
        .expect(403)
        .expect((res) => {
          expect(res.body.code).toBe('MATERIAL_NOT_AUTHORIZED');
        });

      // 5. Question length & empty input validation (422)
      for (const badBody of [
        {},
        { question: '' },
        { question: '    \n\t  ' },
        { question: 'a'.repeat(MAX_CONSULTATION_QUESTION_LENGTH + 1) },
      ]) {
        await request(app.getHttpServer())
          .post('/api/v1/syncnotes/consultas')
          .set('x-owner-id', ownerA.id)
          .send(badBody)
          .expect(422)
          .expect((res) => {
            expect(res.body.code).toBe('INVALID_CONSULTATION_INPUT');
          });
      }

      // 1-char and 2000-char valid boundary inputs return 200
      await request(app.getHttpServer())
        .post('/api/v1/syncnotes/consultas')
        .set('x-owner-id', ownerA.id)
        .send({ question: 'x' })
        .expect(200)
        .expect((res) => {
          expect(res.body.data.answerStatus).toBe('insufficient_evidence');
        });

      const exact2000 = `teorema fundamental ${'z'.repeat(MAX_CONSULTATION_QUESTION_LENGTH - 20)}`;
      expect(exact2000).toHaveLength(MAX_CONSULTATION_QUESTION_LENGTH);
      await request(app.getHttpServer())
        .post('/api/v1/syncnotes/consultas')
        .set('x-owner-id', ownerA.id)
        .send({ question: exact2000 })
        .expect(200);

      // 6. Technical DB failure propagates as 500 and is NOT disguised as insufficient_evidence
      store.setForceFindManyError(new Error('Simulated database outage'));
      await request(app.getHttpServer())
        .post('/api/v1/syncnotes/consultas')
        .set('x-owner-id', ownerA.id)
        .send({ question: '¿Qué relaciona el teorema fundamental del cálculo?' })
        .expect(500);
      store.setForceFindManyError(null);
    } finally {
      await app.close();
    }
  });

  it('should resolve actor identity and answer consultation when SYNCNOTES_ACTOR_IDENTITY_RESOLVER is overridden', async () => {
    const store = createInMemoryConsultationStore();
    const owner = store.seedOwner('resolved-student-01', 'Estudiante Resuelto');
    const mat = store.seedMaterial({
      ownerId: owner.id,
      subjectId: 'subject-algoritmos',
      periodId: 'period-2026-2',
      title: 'Notas de Algoritmos',
    });
    const ver = store.seedVersion({
      materialId: mat.id,
      versionNumber: 1,
      status: MaterialVersionStatus.READY,
    });
    store.seedBlock({
      versionId: ver.id,
      ordinal: 0,
      blockType: ContentBlockType.TEXT,
      text: 'El algoritmo de Dijkstra calcula caminos mínimos en grafos con pesos no negativos.',
      sourceLocator: { page: 2, blockIndexOnPage: 1 },
    });

    const resolver: SyncnotesActorIdentityResolver = {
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
      .overrideProvider(SyncnotesImportWorker)
      .useValue({ enqueue: () => undefined, waitForIdle: async () => undefined })
      .overrideProvider(SYNCNOTES_ACTOR_IDENTITY_RESOLVER)
      .useValue(resolver)
      .compile();

    const app = moduleFixture.createNestApplication();
    await app.init();

    try {
      const res = await request(app.getHttpServer())
        .post('/api/v1/syncnotes/consultas')
        .send({ question: '¿Qué calcula el algoritmo de Dijkstra?' })
        .expect(200);

      expect(res.body.data.answerStatus).toBe('answered');
      expect(res.body.data.citations).toHaveLength(1);
      expect(res.body.data.citations[0]?.ownerExternalId).toBe('resolved-student-01');
      expect(res.body.data.citations[0]?.locator).toBe('page:2#block:1');
    } finally {
      await app.close();
    }
  });
});

describe('SyncNotes POST /api/v1/syncnotes/consultas insufficient evidence, partial coverage & source failures (SN-14)', () => {
  it('should handle no support, unavailable sources, partial coverage, unauthorized isolation, and technical failures over HTTP when consulting notes', async () => {
    const store = createInMemoryConsultationStore();
    const ownerA = store.seedOwner('sn14-owner-a', 'Ana SN14');
    const viewerB = store.seedOwner('sn14-viewer-b', 'Beto SN14');
    const otherUserC = store.seedOwner('sn14-other-c', 'Carlos SN14');

    // Subject 1: mixed availability for ownerA (1 READY + 1 FAILED + 1 PROCESSING)
    const readyCalc = store.seedMaterial({
      ownerId: ownerA.id,
      subjectId: 'subject-mixed',
      periodId: 'period-2026-2',
      title: 'Apuntes Listos de Cálculo',
    });
    store.seedSource({
      materialId: readyCalc.id,
      reference: 'doc-ready-calc',
      label: 'pdf',
    });
    const readyVer = store.seedVersion({
      materialId: readyCalc.id,
      versionNumber: 1,
      status: MaterialVersionStatus.READY,
    });
    const readyBlock = store.seedBlock({
      versionId: readyVer.id,
      ordinal: 0,
      blockType: ContentBlockType.TEXT,
      text: 'El teorema fundamental del cálculo vincula la derivada con la integral definida.',
      sourceLocator: {
        format: 'pdf',
        page: 1,
        blockIndexOnPage: 1,
        localizer: 'page:1#block:1',
        kind: 'paragraph',
        documentId: 'doc-ready-calc',
      },
    });
    store.grantViewer(readyCalc.id, viewerB.id);

    const failedCalc = store.seedMaterial({
      ownerId: ownerA.id,
      subjectId: 'subject-mixed',
      periodId: 'period-2026-2',
      title: 'Anexo Corrupto de Cálculo',
    });
    store.seedVersion({
      materialId: failedCalc.id,
      versionNumber: 1,
      status: MaterialVersionStatus.FAILED,
    });
    store.seedOperation({
      materialId: failedCalc.id,
      status: OperationStatus.FAILED,
      errorCode: 'PDF_DOCUMENT_UNAVAILABLE',
      errorMessage: 'Source unavailable',
    });

    const processingCalc = store.seedMaterial({
      ownerId: ownerA.id,
      subjectId: 'subject-mixed',
      periodId: 'period-2026-2',
      title: 'Guía En Procesamiento',
    });
    store.seedOperation({
      materialId: processingCalc.id,
      status: OperationStatus.QUEUED,
    });

    // Subject 2: ALL authorized sources unavailable for ownerA
    const onlyFailedMat = store.seedMaterial({
      ownerId: ownerA.id,
      subjectId: 'subject-down',
      periodId: 'period-2026-2',
      title: 'Fuente Caída de Física',
    });
    store.seedVersion({
      materialId: onlyFailedMat.id,
      versionNumber: 1,
      status: MaterialVersionStatus.FAILED,
    });

    // Subject 3: clean READY-only material for complete & multi-part partial coverage checks
    const cleanMat = store.seedMaterial({
      ownerId: ownerA.id,
      subjectId: 'subject-clean',
      periodId: 'period-2026-2',
      title: 'Apuntes Limpios de Redes',
    });
    const cleanVer = store.seedVersion({
      materialId: cleanMat.id,
      versionNumber: 1,
      status: MaterialVersionStatus.READY,
    });
    store.seedBlock({
      versionId: cleanVer.id,
      ordinal: 0,
      blockType: ContentBlockType.TEXT,
      text: 'El protocolo TCP garantiza entrega ordenada y confiable mediante confirmaciones.',
      sourceLocator: { page: 2, blockIndexOnPage: 1, localizer: 'page:2#block:1' },
    });

    // Unauthorized FAILED material owned by otherUserC in ownerA's subject-clean:
    // MUST NOT cause 503 or leak into ownerA's limitations!
    const otherFailedMat = store.seedMaterial({
      ownerId: otherUserC.id,
      subjectId: 'subject-clean',
      periodId: 'period-2026-2',
      title: 'Secreto Fallido de Carlos',
      visibility: MaterialVisibility.SHARED,
    });
    store.seedVersion({
      materialId: otherFailedMat.id,
      versionNumber: 1,
      status: MaterialVersionStatus.FAILED,
    });

    const moduleFixture = await Test.createTestingModule({
      imports: [SyncnotesModule],
    })
      .overrideProvider(PrismaService)
      .useValue(store.prisma)
      .overrideProvider(SyncnotesImportWorker)
      .useValue({ enqueue: () => undefined, waitForIdle: async () => undefined })
      .compile();

    const app = moduleFixture.createNestApplication();
    await app.init();

    try {
      // 1. Preserved complete answered path (and unauthorized FAILED material does NOT affect ownerA)
      const completeRes = await request(app.getHttpServer())
        .post('/api/v1/syncnotes/consultas')
        .set('x-owner-id', ownerA.id)
        .send({
          question: '¿Qué garantiza el protocolo TCP?',
          subjectId: 'subject-clean',
        })
        .expect(200);
      expect(completeRes.body.data.answerStatus).toBe('answered');
      expect(completeRes.body.data.citations).toHaveLength(1);
      expect(completeRes.body.data.limitations).toEqual([]);

      // 2. Unsupported question -> HTTP 200 insufficient_evidence, empty citations, explicit limitations, no fabrication
      const noSupportRes = await request(app.getHttpServer())
        .post('/api/v1/syncnotes/consultas')
        .set('x-owner-id', ownerA.id)
        .send({
          question: '¿Cómo funciona la replicación del ADN mitocondrial?',
          subjectId: 'subject-clean',
        })
        .expect(200);
      expect(noSupportRes.body.data.answerStatus).toBe('insufficient_evidence');
      expect(noSupportRes.body.data.citations).toEqual([]);
      expect(noSupportRes.body.data.limitations.length).toBeGreaterThanOrEqual(2);
      expect(noSupportRes.body.data.answer).not.toContain('mitocondrial');
      expect(
        noSupportRes.body.data.limitations.some(
          (item: string) =>
            item.includes('replicacion') && item.includes('mitocondrial'),
        ),
      ).toBe(true);

      // 3. Partial coverage (mixed source availability) -> HTTP 200 answered + citation + explicit limitation
      const partialSourceRes = await request(app.getHttpServer())
        .post('/api/v1/syncnotes/consultas')
        .set('x-owner-id', ownerA.id)
        .send({
          question: '¿Qué vincula el teorema fundamental del cálculo?',
          subjectId: 'subject-mixed',
        })
        .expect(200);
      expect(partialSourceRes.body.data.answerStatus).toBe('answered');
      expect(partialSourceRes.body.data.citations).toHaveLength(1);
      expect(partialSourceRes.body.data.citations[0]?.blockId).toBe(readyBlock.id);
      expect(partialSourceRes.body.data.limitations.length).toBeGreaterThanOrEqual(
        1,
      );
      expect(partialSourceRes.body.data.limitations[0]).toContain(
        'Cobertura parcial',
      );
      expect(partialSourceRes.body.data.limitations[0]).toContain(
        'Anexo Corrupto de Cálculo',
      );
      expect(partialSourceRes.body.data.limitations[0]).toContain(
        'Guía En Procesamiento',
      );

      // ViewerB only has VIEWER access to readyCalc -> gets complete answer with limitations=[] (does NOT see ownerA's unauthorized failed/processing materials)
      const viewerPartialIsolation = await request(app.getHttpServer())
        .post('/api/v1/syncnotes/consultas')
        .set('x-owner-id', viewerB.id)
        .send({
          question: '¿Qué vincula el teorema fundamental del cálculo?',
          subjectId: 'subject-mixed',
        })
        .expect(200);
      expect(viewerPartialIsolation.body.data.answerStatus).toBe('answered');
      expect(viewerPartialIsolation.body.data.citations).toHaveLength(1);
      expect(viewerPartialIsolation.body.data.limitations).toEqual([]);

      // 4. Partial coverage (mixed availability + unsupported question) -> HTTP 200 insufficient_evidence, empty citations, both limitations
      const mixedNoSupportRes = await request(app.getHttpServer())
        .post('/api/v1/syncnotes/consultas')
        .set('x-owner-id', ownerA.id)
        .send({
          question: '¿Cuál es el ciclo de Krebs celular?',
          subjectId: 'subject-mixed',
        })
        .expect(200);
      expect(mixedNoSupportRes.body.data.answerStatus).toBe('insufficient_evidence');
      expect(mixedNoSupportRes.body.data.citations).toEqual([]);
      expect(
        mixedNoSupportRes.body.data.limitations.some((item: string) =>
          item.includes('Anexo Corrupto de Cálculo'),
        ),
      ).toBe(true);
      expect(
        mixedNoSupportRes.body.data.limitations.some((item: string) =>
          item.includes('krebs'),
        ),
      ).toBe(true);

      // 5. Partial coverage (multi-part question on clean READY material)
      const partialQuestionRes = await request(app.getHttpServer())
        .post('/api/v1/syncnotes/consultas')
        .set('x-owner-id', ownerA.id)
        .send({
          question:
            '¿Qué garantiza el protocolo TCP y cómo opera el enrutamiento BGP cuántico?',
          subjectId: 'subject-clean',
        })
        .expect(200);
      expect(partialQuestionRes.body.data.answerStatus).toBe('answered');
      expect(partialQuestionRes.body.data.citations).toHaveLength(1);
      expect(partialQuestionRes.body.data.answer).not.toContain('BGP');
      expect(partialQuestionRes.body.data.limitations).toHaveLength(1);
      expect(partialQuestionRes.body.data.limitations[0]).toContain(
        'Cobertura parcial',
      );
      expect(partialQuestionRes.body.data.limitations[0]).toContain('enrutamiento');
      expect(partialQuestionRes.body.data.limitations[0]).toContain('bgp');

      // 6. Unavailable source: all authorized sources in scope unavailable -> HTTP 503 SOURCE_UNAVAILABLE
      await request(app.getHttpServer())
        .post('/api/v1/syncnotes/consultas')
        .set('x-owner-id', ownerA.id)
        .send({
          question: '¿Qué explica la física cuántica?',
          subjectId: 'subject-down',
        })
        .expect(503)
        .expect((res) => {
          expect(res.body.code).toBe('SOURCE_UNAVAILABLE');
        });

      // Targeted unavailable materialId (authorized) -> HTTP 503 SOURCE_UNAVAILABLE
      await request(app.getHttpServer())
        .post('/api/v1/syncnotes/consultas')
        .set('x-owner-id', ownerA.id)
        .send({
          question: '¿Qué contiene el anexo?',
          materialId: failedCalc.id,
        })
        .expect(503)
        .expect((res) => {
          expect(res.body.code).toBe('SOURCE_UNAVAILABLE');
        });

      await request(app.getHttpServer())
        .post('/api/v1/syncnotes/consultas')
        .set('x-owner-id', ownerA.id)
        .send({
          question: '¿Qué contiene la guía en cola?',
          materialId: processingCalc.id,
        })
        .expect(503)
        .expect((res) => {
          expect(res.body.code).toBe('SOURCE_UNAVAILABLE');
        });

      // Targeted unavailable materialId for UNAUTHORIZED actor -> HTTP 403 (authorization runs before source check!)
      await request(app.getHttpServer())
        .post('/api/v1/syncnotes/consultas')
        .set('x-owner-id', ownerA.id)
        .send({
          question: '¿Qué contiene el secreto fallido?',
          materialId: otherFailedMat.id,
        })
        .expect(403)
        .expect((res) => {
          expect(res.body.code).toBe('MATERIAL_NOT_AUTHORIZED');
        });

      // 7. Database / dependency technical failure propagation
      store.setForceFindManyError(
        new Prisma.PrismaClientInitializationError(
          'Can not reach database server',
          '6.19.1',
        ),
      );
      await request(app.getHttpServer())
        .post('/api/v1/syncnotes/consultas')
        .set('x-owner-id', ownerA.id)
        .send({ question: '¿Qué garantiza el protocolo TCP?' })
        .expect(503)
        .expect((res) => {
          expect(res.body.code).toBe('DEPENDENCY_UNAVAILABLE');
        });
      store.setForceFindManyError(null);

      store.setForceOwnerFindUniqueError(
        new Prisma.PrismaClientKnownRequestError('Pool timeout', {
          code: 'P2024',
          clientVersion: '6.19.1',
        }),
      );
      await request(app.getHttpServer())
        .post('/api/v1/syncnotes/consultas')
        .set('x-owner-id', ownerA.id)
        .send({ question: '¿Qué garantiza el protocolo TCP?' })
        .expect(503)
        .expect((res) => {
          expect(res.body.code).toBe('DEPENDENCY_UNAVAILABLE');
        });
      store.setForceOwnerFindUniqueError(null);
    } finally {
      await app.close();
    }
  });

  it('should propagate resolver dependency errors as 503 and unexpected errors as 500 when identity resolver fails (SN-14)', async () => {
    const store = createInMemoryConsultationStore();
    let resolverError: Error = new ServiceUnavailableException({
      code: 'DEPENDENCY_UNAVAILABLE',
      message: 'Identity authority is unavailable',
    });

    const failingResolver: SyncnotesActorIdentityResolver = {
      resolveActor: () => {
        throw resolverError;
      },
    };

    const moduleFixture = await Test.createTestingModule({
      imports: [SyncnotesModule],
    })
      .overrideProvider(PrismaService)
      .useValue(store.prisma)
      .overrideProvider(SyncnotesImportWorker)
      .useValue({ enqueue: () => undefined, waitForIdle: async () => undefined })
      .overrideProvider(SYNCNOTES_ACTOR_IDENTITY_RESOLVER)
      .useValue(failingResolver)
      .compile();

    const app = moduleFixture.createNestApplication();
    await app.init();

    try {
      await request(app.getHttpServer())
        .post('/api/v1/syncnotes/consultas')
        .set('x-owner-id', 'student-any')
        .send({ question: '¿Qué es una integral?' })
        .expect(503)
        .expect((res) => {
          expect(res.body.code).toBe('DEPENDENCY_UNAVAILABLE');
        });

      resolverError = new Error('Unexpected resolver crash');
      await request(app.getHttpServer())
        .post('/api/v1/syncnotes/consultas')
        .set('x-owner-id', 'student-any')
        .send({ question: '¿Qué es una integral?' })
        .expect(500);
    } finally {
      await app.close();
    }
  });
});

const databaseSuite = process.env.DATABASE_URL ? describe : describe.skip;

databaseSuite(
  'SyncNotes POST /api/v1/syncnotes/consultas PostgreSQL integration (SN-13)',
  () => {
    it(
      'should execute extractive consultation with authorization, citations, insufficient evidence, revocation, and validation when integrated with PostgreSQL',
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
        const runTag = `sn13-${randomUUID().slice(0, 8)}`;

        try {
          const ownerA = await prisma.owner.create({
            data: {
              externalId: `${runTag}-owner-a`,
              displayName: 'Propietario A',
            },
          });
          const viewerB = await prisma.owner.create({
            data: {
              externalId: `${runTag}-viewer-b`,
              displayName: 'Lector B',
            },
          });
          const intruderC = await prisma.owner.create({
            data: {
              externalId: `${runTag}-intruder-c`,
              displayName: 'Externo C',
            },
          });
          createdOwnerIds.push(ownerA.id, viewerB.id, intruderC.id);

          const calcSubject = `${runTag}-subject-calc`;
          const privateSubject = `${runTag}-subject-secret`;
          const period = `${runTag}-period-2026-2`;

          // 1. Seed ACTIVE PDF material owned by A with v1 READY, v2 READY (current), v3 FAILED
          const pdfHeadingLocator = {
            normalized: true,
            schemaVersion: 1,
            format: 'pdf',
            page: 1,
            pageCount: 4,
            blockIndexOnPage: 1,
            heading: 'Teorema Fundamental del Cálculo',
            kind: 'paragraph',
            language: 'es',
            level: null,
            localizer: 'page:1#block:1#frag:1/1',
            locator: 'page 1, block 1',
            documentId: `${runTag}-doc-pdf`,
          };
          const pdfCodeLocator = {
            normalized: true,
            schemaVersion: 1,
            format: 'pdf',
            page: 2,
            pageCount: 4,
            blockIndexOnPage: 3,
            heading: 'Método del trapecio',
            kind: 'code',
            language: 'python',
            level: null,
            localizer: 'page:2#block:3#frag:1/1',
            locator: 'page 2, block 3',
            documentId: `${runTag}-doc-pdf`,
          };
          const codeText =
            'def trapecio(f, a, b):\n    return (b - a) * (f(a) + f(b)) / 2';

          const pdfMaterial = await prisma.studyMaterial.create({
            data: {
              ownerId: ownerA.id,
              subjectId: calcSubject,
              periodId: period,
              title: 'Guía Integral de Cálculo',
              visibility: MaterialVisibility.PRIVATE,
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
                  },
                },
              },
            },
            include: { sources: true },
          });
          createdMaterialIds.push(pdfMaterial.id);
          const pdfSource = pdfMaterial.sources[0]!;

          await prisma.materialVersion.create({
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
                    text: 'Borrador antiguo del teorema fundamental del cálculo versión uno.',
                    sourceLocator: { page: 1, blockIndexOnPage: 1 },
                  },
                ],
              },
            },
          });

          const pdfV2 = await prisma.materialVersion.create({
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
                    text: 'El teorema fundamental del cálculo establece que la derivación y la integración son operaciones inversas.',
                    sourceLocator: pdfHeadingLocator,
                  },
                  {
                    ordinal: 1,
                    blockType: ContentBlockType.CODE,
                    text: codeText,
                    sourceLocator: pdfCodeLocator,
                  },
                ],
              },
            },
            include: { blocks: { orderBy: { ordinal: 'asc' } } },
          });
          const pdfV2Block0 = pdfV2.blocks[0]!;
          const pdfV2Block1 = pdfV2.blocks[1]!;

          await prisma.materialVersion.create({
            data: {
              materialId: pdfMaterial.id,
              versionNumber: 3,
              status: MaterialVersionStatus.FAILED,
              checksum: `${runTag}-chk-v3`,
            },
          });

          // 2. Seed ACTIVE XLSX material owned by A (NOT shared with viewerB or intruderC)
          const xlsxLocator = {
            normalized: true,
            schemaVersion: 1,
            format: 'xlsx',
            sheetName: 'Evaluaciones',
            sheetIndex: 0,
            sheetCount: 1,
            row: 3,
            range: 'A3:D3',
            sheetRange: 'Evaluaciones!A3:D3',
            localizer: 'sheet:Evaluaciones!A3:D3',
            locator: 'sheet "Evaluaciones", row 3 (A3:D3)',
            kind: 'math',
            documentId: `${runTag}-doc-xlsx`,
          };
          const xlsxMaterial = await prisma.studyMaterial.create({
            data: {
              ownerId: ownerA.id,
              subjectId: privateSubject,
              periodId: period,
              title: 'Hoja Privada de Evaluaciones',
              visibility: MaterialVisibility.SHARED, // SHARED without VIEWER grant must still block B & C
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
            include: {
              versions: { include: { blocks: true } },
            },
          });
          createdMaterialIds.push(xlsxMaterial.id);
          const xlsxV1 = xlsxMaterial.versions[0]!;
          const xlsxBlock0 = xlsxV1.blocks[0]!;

          // 3. Seed ARCHIVED and REVOKED materials owned by A (with unique keywords)
          const archivedMaterial = await prisma.studyMaterial.create({
            data: {
              ownerId: ownerA.id,
              subjectId: calcSubject,
              periodId: period,
              title: 'Material Archivado Cuántico',
              visibility: MaterialVisibility.PRIVATE,
              status: MaterialStatus.ARCHIVED,
              versions: {
                create: {
                  versionNumber: 1,
                  status: MaterialVersionStatus.READY,
                  blocks: {
                    create: [
                      {
                        ordinal: 0,
                        blockType: ContentBlockType.TEXT,
                        text: 'La superposición cuántica combina estados ortogonales de Hilbert.',
                        sourceLocator: { page: 1, blockIndexOnPage: 1 },
                      },
                    ],
                  },
                },
              },
            },
          });
          const revokedMaterial = await prisma.studyMaterial.create({
            data: {
              ownerId: ownerA.id,
              subjectId: calcSubject,
              periodId: period,
              title: 'Material Revocado Termodinámica',
              visibility: MaterialVisibility.PRIVATE,
              status: MaterialStatus.REVOKED,
              versions: {
                create: {
                  versionNumber: 1,
                  status: MaterialVersionStatus.READY,
                  blocks: {
                    create: [
                      {
                        ordinal: 0,
                        blockType: ContentBlockType.TEXT,
                        text: 'La entalpía molar representa energía interna más presión por volumen.',
                        sourceLocator: { page: 1, blockIndexOnPage: 1 },
                      },
                    ],
                  },
                },
              },
            },
          });
          createdMaterialIds.push(archivedMaterial.id, revokedMaterial.id);

          // Grant viewerB explicit VIEWER permission ONLY on pdfMaterial
          await prisma.materialPermission.create({
            data: {
              materialId: pdfMaterial.id,
              granteeId: viewerB.id,
              audience: AudienceType.USER,
              role: PermissionRole.VIEWER,
            },
          });

          // A. Supported PDF text question by ownerA -> 200 answered from v2 (not v1, not v3)
          const pdfRes = await request(app.getHttpServer())
            .post('/api/v1/syncnotes/consultas')
            .set('x-owner-id', ownerA.id)
            .send({
              question: '¿Qué establece el teorema fundamental del cálculo?',
              subjectId: calcSubject,
            })
            .expect(200);

          expect(pdfRes.body.data.answerStatus).toBe('answered');
          expect(pdfRes.body.data.limitations).toEqual([]);
          expect(pdfRes.body.data.citations).toHaveLength(1);
          const pdfCitation = pdfRes.body.data.citations[0];
          expect(pdfCitation).toMatchObject({
            materialId: pdfMaterial.id,
            fragmentId: pdfV2Block0.id,
            blockId: pdfV2Block0.id,
            versionId: pdfV2.id,
            versionNumber: 2,
            sourceVersion: 2,
            ownerId: ownerA.id,
            ownerExternalId: ownerA.externalId,
            ownerDisplayName: 'Propietario A',
            authorId: ownerA.externalId,
            title: 'Guía Integral de Cálculo',
            locator: 'page:1#block:1#frag:1/1',
            sourceId: pdfSource.id,
            documentId: `${runTag}-doc-pdf`,
            url: `/api/v1/syncnotes/materials/${pdfMaterial.id}/content?versionNumber=2`,
            contentUrl: `/api/v1/syncnotes/materials/${pdfMaterial.id}/content?versionNumber=2`,
          });
          expect(pdfCitation.sourceLocator).toEqual(pdfHeadingLocator);
          expect(pdfRes.body.data.answer).toContain('operaciones inversas');
          expect(pdfRes.body.data.answer).not.toContain('Borrador antiguo');

          // B. Citation traceability: follow the protected content link via HTTP GET
          const tracedContent = await request(app.getHttpServer())
            .get(pdfCitation.url)
            .set('x-owner-id', ownerA.externalId)
            .expect(200);
          expect(tracedContent.body.data.version.versionId).toBe(pdfV2.id);
          expect(tracedContent.body.data.version.versionNumber).toBe(2);
          const tracedBlock = tracedContent.body.data.blocks.find(
            (b: { blockId: string }) => b.blockId === pdfCitation.blockId,
          );
          expect(tracedBlock).toBeDefined();
          expect(tracedBlock.text).toBe(pdfV2Block0.text);
          expect(tracedBlock.sourceLocator).toEqual(pdfCitation.sourceLocator);

          // Protected citation link rejects unauthorized actor (403) and unauthenticated request (401)
          await request(app.getHttpServer())
            .get(pdfCitation.url)
            .set('x-owner-id', intruderC.id)
            .expect(403)
            .expect((res) => {
              expect(res.body.code).toBe('MATERIAL_NOT_AUTHORIZED');
            });

          await request(app.getHttpServer())
            .get(pdfCitation.url)
            .set('x-syncnotes-scope', 'syncnotes:read')
            .expect(401)
            .expect((res) => {
              expect(res.body.code).toBe('AUTHENTICATION_REQUIRED');
            });

          // C. Supported PDF CODE and XLSX FORMULA questions
          const codeRes = await request(app.getHttpServer())
            .post('/api/v1/syncnotes/consultas')
            .set('x-owner-id', viewerB.id)
            .send({
              question: '¿Cómo funciona el método del trapecio en Python?',
              subjectId: calcSubject,
            })
            .expect(200);
          expect(codeRes.body.data.answerStatus).toBe('answered');
          expect(codeRes.body.data.citations[0]).toMatchObject({
            materialId: pdfMaterial.id,
            fragmentId: pdfV2Block1.id,
            blockId: pdfV2Block1.id,
            versionId: pdfV2.id,
            versionNumber: 2,
            ownerId: ownerA.id,
            authorId: ownerA.externalId,
            blockType: 'CODE',
            locator: 'page:2#block:3#frag:1/1',
            excerpt: codeText,
          });

          const xlsxRes = await request(app.getHttpServer())
            .post('/api/v1/syncnotes/consultas')
            .set('x-owner-id', ownerA.id)
            .send({
              question: '¿Qué fórmula =SUM(B3:C3) está en Evaluaciones?',
              subjectId: privateSubject,
            })
            .expect(200);
          expect(xlsxRes.body.data.answerStatus).toBe('answered');
          expect(xlsxRes.body.data.citations[0]).toMatchObject({
            materialId: xlsxMaterial.id,
            fragmentId: xlsxBlock0.id,
            blockId: xlsxBlock0.id,
            versionId: xlsxV1.id,
            versionNumber: 1,
            sourceVersion: 1,
            ownerId: ownerA.id,
            authorId: ownerA.externalId,
            title: 'Hoja Privada de Evaluaciones',
            blockType: 'FORMULA',
            locator: 'sheet:Evaluaciones!A3:D3',
            url: `/api/v1/syncnotes/materials/${xlsxMaterial.id}/content?versionNumber=1`,
          });
          expect(xlsxRes.body.data.citations[0].sourceLocator).toEqual(xlsxLocator);

          // D. No evidence: unrelated question returns 200 insufficient_evidence with empty citations
          const noEvidenceRes = await request(app.getHttpServer())
            .post('/api/v1/syncnotes/consultas')
            .set('x-owner-id', ownerA.id)
            .send({
              question: '¿Cuáles son las fases de la fotosíntesis clorofílica?',
              subjectId: calcSubject,
            })
            .expect(200);
          expect(noEvidenceRes.body.data.answerStatus).toBe('insufficient_evidence');
          expect(noEvidenceRes.body.data.citations).toEqual([]);
          expect(noEvidenceRes.body.data.limitations.length).toBeGreaterThanOrEqual(
            1,
          );

          // E. Unauthorized materials never leak to viewerB or intruderC (even when visibility=SHARED)
          for (const actorId of [viewerB.id, intruderC.id]) {
            const unauthXlsx = await request(app.getHttpServer())
              .post('/api/v1/syncnotes/consultas')
              .set('x-owner-id', actorId)
              .set('x-syncnotes-scope', 'syncnotes:read')
              .send({
                question: '¿Qué fórmula =SUM(B3:C3) está en Evaluaciones?',
              })
              .expect(200);
            expect(unauthXlsx.body.data.answerStatus).toBe('insufficient_evidence');
            expect(unauthXlsx.body.data.citations).toEqual([]);
            expect(unauthXlsx.body.data.answer).not.toContain('SUM(B3:C3)');
          }

          // IntruderC cannot consult pdfMaterial either (neither broadly nor via materialId)
          const intruderCalc = await request(app.getHttpServer())
            .post('/api/v1/syncnotes/consultas')
            .set('x-owner-id', intruderC.id)
            .send({
              question: '¿Qué establece el teorema fundamental del cálculo?',
              subjectId: calcSubject,
            })
            .expect(200);
          expect(intruderCalc.body.data.answerStatus).toBe('insufficient_evidence');
          expect(intruderCalc.body.data.citations).toEqual([]);

          await request(app.getHttpServer())
            .post('/api/v1/syncnotes/consultas')
            .set('x-owner-id', intruderC.id)
            .send({
              question: '¿Qué establece el teorema fundamental del cálculo?',
              materialId: pdfMaterial.id,
            })
            .expect(403)
            .expect((res) => {
              expect(res.body.code).toBe('MATERIAL_NOT_AUTHORIZED');
            });

          // F. ARCHIVED and REVOKED materials never appear in consultations
          const archivedRes = await request(app.getHttpServer())
            .post('/api/v1/syncnotes/consultas')
            .set('x-owner-id', ownerA.id)
            .send({
              question: '¿Qué combina la superposición cuántica de Hilbert?',
            })
            .expect(200);
          expect(archivedRes.body.data.answerStatus).toBe('insufficient_evidence');
          expect(archivedRes.body.data.citations).toEqual([]);

          const revokedRes = await request(app.getHttpServer())
            .post('/api/v1/syncnotes/consultas')
            .set('x-owner-id', ownerA.id)
            .send({
              question: '¿Qué representa la entalpía molar?',
            })
            .expect(200);
          expect(revokedRes.body.data.answerStatus).toBe('insufficient_evidence');
          expect(revokedRes.body.data.citations).toEqual([]);

          // Live revocation immediately stops consultations from citing the revoked material
          await prisma.studyMaterial.update({
            where: { id: pdfMaterial.id },
            data: { status: MaterialStatus.REVOKED },
          });

          for (const actorId of [ownerA.id, viewerB.id]) {
            const afterRevoke = await request(app.getHttpServer())
              .post('/api/v1/syncnotes/consultas')
              .set('x-owner-id', actorId)
              .send({
                question: '¿Qué establece el teorema fundamental del cálculo?',
                subjectId: calcSubject,
              })
              .expect(200);
            expect(afterRevoke.body.data.answerStatus).toBe('insufficient_evidence');
            expect(afterRevoke.body.data.citations).toEqual([]);
          }

          // G. Question length boundaries and empty input validation
          await request(app.getHttpServer())
            .post('/api/v1/syncnotes/consultas')
            .set('x-owner-id', ownerA.id)
            .send({ question: '' })
            .expect(422)
            .expect((res) => {
              expect(res.body.code).toBe('INVALID_CONSULTATION_INPUT');
            });

          await request(app.getHttpServer())
            .post('/api/v1/syncnotes/consultas')
            .set('x-owner-id', ownerA.id)
            .send({ question: '   \t\n  ' })
            .expect(422)
            .expect((res) => {
              expect(res.body.code).toBe('INVALID_CONSULTATION_INPUT');
            });

          await request(app.getHttpServer())
            .post('/api/v1/syncnotes/consultas')
            .set('x-owner-id', ownerA.id)
            .send({ question: 'q'.repeat(MAX_CONSULTATION_QUESTION_LENGTH + 1) })
            .expect(422)
            .expect((res) => {
              expect(res.body.code).toBe('INVALID_CONSULTATION_INPUT');
            });

          await request(app.getHttpServer())
            .post('/api/v1/syncnotes/consultas')
            .set('x-owner-id', ownerA.id)
            .send({ question: 'q' })
            .expect(200);

          await request(app.getHttpServer())
            .post('/api/v1/syncnotes/consultas')
            .set('x-owner-id', ownerA.id)
            .send({ question: 'q'.repeat(MAX_CONSULTATION_QUESTION_LENGTH) })
            .expect(200);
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

databaseSuite(
  'SyncNotes POST /api/v1/syncnotes/consultas PostgreSQL integration (SN-14)',
  () => {
    it(
      'should verify insufficient evidence, unavailable sources, partial coverage, isolation, and technical failures when integrated with PostgreSQL',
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
        const runTag = `sn14-${randomUUID().slice(0, 8)}`;

        try {
          const ownerA = await prisma.owner.create({
            data: {
              externalId: `${runTag}-owner-a`,
              displayName: 'Propietario SN14 A',
            },
          });
          const viewerB = await prisma.owner.create({
            data: {
              externalId: `${runTag}-viewer-b`,
              displayName: 'Lector SN14 B',
            },
          });
          const otherC = await prisma.owner.create({
            data: {
              externalId: `${runTag}-other-c`,
              displayName: 'Externo SN14 C',
            },
          });
          createdOwnerIds.push(ownerA.id, viewerB.id, otherC.id);

          const mixedSubject = `${runTag}-subject-mixed`;
          const downSubject = `${runTag}-subject-down`;
          const cleanSubject = `${runTag}-subject-clean`;
          const period = `${runTag}-period-2026-2`;

          // 1. READY material in mixedSubject owned by A, shared with viewerB
          const readyMat = await prisma.studyMaterial.create({
            data: {
              ownerId: ownerA.id,
              subjectId: mixedSubject,
              periodId: period,
              title: 'Apuntes Activos de Sistemas',
              visibility: MaterialVisibility.PRIVATE,
              status: MaterialStatus.ACTIVE,
              sources: {
                create: {
                  sourceType: SourceType.EXTERNAL_REFERENCE,
                  reference: `${runTag}-doc-ready`,
                  label: 'pdf',
                },
              },
              versions: {
                create: {
                  versionNumber: 1,
                  status: MaterialVersionStatus.READY,
                  checksum: `${runTag}-chk-ready`,
                  blocks: {
                    create: [
                      {
                        ordinal: 0,
                        blockType: ContentBlockType.TEXT,
                        text: 'La paginación bajo demanda carga páginas de memoria virtual únicamente cuando ocurre un fallo de página.',
                        sourceLocator: {
                          normalized: true,
                          schemaVersion: 1,
                          format: 'pdf',
                          page: 3,
                          blockIndexOnPage: 1,
                          localizer: 'page:3#block:1',
                          kind: 'paragraph',
                          documentId: `${runTag}-doc-ready`,
                        },
                      },
                    ],
                  },
                },
              },
            },
            include: { versions: { include: { blocks: true } } },
          });
          createdMaterialIds.push(readyMat.id);
          const readyBlock = readyMat.versions[0]!.blocks[0]!;

          await prisma.materialPermission.create({
            data: {
              materialId: readyMat.id,
              granteeId: viewerB.id,
              audience: AudienceType.USER,
              role: PermissionRole.VIEWER,
            },
          });

          // 2. FAILED material in mixedSubject owned by A (NOT shared with viewerB)
          const failedMat = await prisma.studyMaterial.create({
            data: {
              ownerId: ownerA.id,
              subjectId: mixedSubject,
              periodId: period,
              title: 'Laboratorio Fallido de Sistemas',
              visibility: MaterialVisibility.PRIVATE,
              status: MaterialStatus.ACTIVE,
              versions: {
                create: {
                  versionNumber: 1,
                  status: MaterialVersionStatus.FAILED,
                  checksum: `${runTag}-chk-failed`,
                },
              },
              operations: {
                create: {
                  operationType: OperationType.EXTRACT,
                  status: OperationStatus.FAILED,
                  errorCode: 'PDF_DOCUMENT_UNAVAILABLE',
                  errorMessage: 'Upstream PDF binary unavailable',
                },
              },
            },
          });
          createdMaterialIds.push(failedMat.id);

          // 3. PROCESSING material in mixedSubject owned by A (no versions yet, QUEUED operation)
          const processingMat = await prisma.studyMaterial.create({
            data: {
              ownerId: ownerA.id,
              subjectId: mixedSubject,
              periodId: period,
              title: 'Resumen En Cola de Sistemas',
              visibility: MaterialVisibility.PRIVATE,
              status: MaterialStatus.ACTIVE,
              operations: {
                create: {
                  operationType: OperationType.INGEST,
                  status: OperationStatus.QUEUED,
                },
              },
            },
          });
          createdMaterialIds.push(processingMat.id);

          // 4. Subject where ALL authorized materials for ownerA are unavailable
          const downOnlyMat = await prisma.studyMaterial.create({
            data: {
              ownerId: ownerA.id,
              subjectId: downSubject,
              periodId: period,
              title: 'Guía Fallida de Compiladores',
              visibility: MaterialVisibility.PRIVATE,
              status: MaterialStatus.ACTIVE,
              versions: {
                create: {
                  versionNumber: 1,
                  status: MaterialVersionStatus.FAILED,
                },
              },
            },
          });
          createdMaterialIds.push(downOnlyMat.id);

          // 5. Clean READY-only subject for ownerA + an UNAUTHORIZED FAILED material owned by otherC in same subject
          const cleanMat = await prisma.studyMaterial.create({
            data: {
              ownerId: ownerA.id,
              subjectId: cleanSubject,
              periodId: period,
              title: 'Apuntes Limpios de Bases de Datos',
              visibility: MaterialVisibility.PRIVATE,
              status: MaterialStatus.ACTIVE,
              versions: {
                create: {
                  versionNumber: 1,
                  status: MaterialVersionStatus.READY,
                  blocks: {
                    create: [
                      {
                        ordinal: 0,
                        blockType: ContentBlockType.TEXT,
                        text: 'La propiedad de atomicidad exige que una transacción se complete por entero o se revierta sin efectos parciales.',
                        sourceLocator: {
                          format: 'pdf',
                          page: 1,
                          blockIndexOnPage: 2,
                          localizer: 'page:1#block:2',
                          kind: 'paragraph',
                        },
                      },
                    ],
                  },
                },
              },
            },
          });
          const otherUnauthorizedFailed = await prisma.studyMaterial.create({
            data: {
              ownerId: otherC.id,
              subjectId: cleanSubject,
              periodId: period,
              title: 'Material Ajeno Fallido',
              visibility: MaterialVisibility.SHARED,
              status: MaterialStatus.ACTIVE,
              versions: {
                create: {
                  versionNumber: 1,
                  status: MaterialVersionStatus.FAILED,
                },
              },
            },
          });
          createdMaterialIds.push(cleanMat.id, otherUnauthorizedFailed.id);

          // A. Complete answered path preserved (unauthorized FAILED peer does not affect ownerA)
          const completeRes = await request(app.getHttpServer())
            .post('/api/v1/syncnotes/consultas')
            .set('x-owner-id', ownerA.id)
            .send({
              question: '¿Qué exige la propiedad de atomicidad en una transacción?',
              subjectId: cleanSubject,
            })
            .expect(200);
          expect(completeRes.body.data.answerStatus).toBe('answered');
          expect(completeRes.body.data.citations).toHaveLength(1);
          expect(completeRes.body.data.limitations).toEqual([]);

          // B. No support -> HTTP 200 insufficient_evidence, empty citations, explicit missing-info limitations
          const noSupportRes = await request(app.getHttpServer())
            .post('/api/v1/syncnotes/consultas')
            .set('x-owner-id', ownerA.id)
            .send({
              question: '¿Cuál es el mecanismo de la fotosíntesis oxigénica?',
              subjectId: cleanSubject,
            })
            .expect(200);
          expect(noSupportRes.body.data.answerStatus).toBe('insufficient_evidence');
          expect(noSupportRes.body.data.citations).toEqual([]);
          expect(noSupportRes.body.data.limitations.length).toBeGreaterThanOrEqual(2);
          expect(noSupportRes.body.data.answer).not.toContain('fotosíntesis');
          expect(
            noSupportRes.body.data.limitations.some(
              (item: string) =>
                item.includes('fotosintesis') && item.includes('oxigenica'),
            ),
          ).toBe(true);

          // C. Partial coverage (mixed source availability) -> HTTP 200 answered + traceable citation + partial limitation
          const partialMixedRes = await request(app.getHttpServer())
            .post('/api/v1/syncnotes/consultas')
            .set('x-owner-id', ownerA.id)
            .send({
              question: '¿Cuándo carga páginas la paginación bajo demanda?',
              subjectId: mixedSubject,
            })
            .expect(200);
          expect(partialMixedRes.body.data.answerStatus).toBe('answered');
          expect(partialMixedRes.body.data.citations).toHaveLength(1);
          expect(partialMixedRes.body.data.citations[0]?.blockId).toBe(
            readyBlock.id,
          );
          expect(partialMixedRes.body.data.limitations.length).toBeGreaterThanOrEqual(
            1,
          );
          expect(partialMixedRes.body.data.limitations[0]).toContain(
            'Cobertura parcial',
          );
          expect(partialMixedRes.body.data.limitations[0]).toContain(
            'Laboratorio Fallido de Sistemas',
          );
          expect(partialMixedRes.body.data.limitations[0]).toContain(
            'Resumen En Cola de Sistemas',
          );

          // Trace citation link back to protected content endpoint
          await request(app.getHttpServer())
            .get(partialMixedRes.body.data.citations[0].url)
            .set('x-owner-id', ownerA.id)
            .expect(200);

          // ViewerB has VIEWER only on readyMat -> complete answer without seeing ownerA's private failed/processing materials
          const viewerMixedRes = await request(app.getHttpServer())
            .post('/api/v1/syncnotes/consultas')
            .set('x-owner-id', viewerB.id)
            .send({
              question: '¿Cuándo carga páginas la paginación bajo demanda?',
              subjectId: mixedSubject,
            })
            .expect(200);
          expect(viewerMixedRes.body.data.answerStatus).toBe('answered');
          expect(viewerMixedRes.body.data.citations).toHaveLength(1);
          expect(viewerMixedRes.body.data.limitations).toEqual([]);

          // D. Partial coverage (multi-part question on clean READY material)
          const partialMultiRes = await request(app.getHttpServer())
            .post('/api/v1/syncnotes/consultas')
            .set('x-owner-id', ownerA.id)
            .send({
              question:
                '¿Qué exige la propiedad de atomicidad y cómo se calcula el gradiente estocástico?',
              subjectId: cleanSubject,
            })
            .expect(200);
          expect(partialMultiRes.body.data.answerStatus).toBe('answered');
          expect(partialMultiRes.body.data.citations).toHaveLength(1);
          expect(partialMultiRes.body.data.answer).not.toContain('estocástico');
          expect(partialMultiRes.body.data.limitations).toHaveLength(1);
          expect(partialMultiRes.body.data.limitations[0]).toContain(
            'Cobertura parcial',
          );
          expect(partialMultiRes.body.data.limitations[0]).toContain('gradiente');
          expect(partialMultiRes.body.data.limitations[0]).toContain('estocastico');

          // E. Unavailable sources -> HTTP 503 SOURCE_UNAVAILABLE (not 200 answered / not complete)
          await request(app.getHttpServer())
            .post('/api/v1/syncnotes/consultas')
            .set('x-owner-id', ownerA.id)
            .send({
              question: '¿Qué es un analizador léxico?',
              subjectId: downSubject,
            })
            .expect(503)
            .expect((res) => {
              expect(res.body.code).toBe('SOURCE_UNAVAILABLE');
            });

          await request(app.getHttpServer())
            .post('/api/v1/syncnotes/consultas')
            .set('x-owner-id', ownerA.id)
            .send({
              question: '¿Qué contiene el laboratorio?',
              materialId: failedMat.id,
            })
            .expect(503)
            .expect((res) => {
              expect(res.body.code).toBe('SOURCE_UNAVAILABLE');
            });

          await request(app.getHttpServer())
            .post('/api/v1/syncnotes/consultas')
            .set('x-owner-id', ownerA.id)
            .send({
              question: '¿Qué contiene el resumen en cola?',
              materialId: processingMat.id,
            })
            .expect(503)
            .expect((res) => {
              expect(res.body.code).toBe('SOURCE_UNAVAILABLE');
            });

          // F. Unauthorized actor targeting an unavailable material gets 403 (never 503)
          await request(app.getHttpServer())
            .post('/api/v1/syncnotes/consultas')
            .set('x-owner-id', ownerA.id)
            .send({
              question: '¿Qué contiene el material ajeno?',
              materialId: otherUnauthorizedFailed.id,
            })
            .expect(403)
            .expect((res) => {
              expect(res.body.code).toBe('MATERIAL_NOT_AUTHORIZED');
            });

          // G. Technical DB failure propagation (503 DEPENDENCY_UNAVAILABLE and 500)
          const dbInitSpy = vi
            .spyOn(prisma.studyMaterial, 'findMany')
            .mockRejectedValueOnce(
              new Prisma.PrismaClientInitializationError(
                'Database unreachable',
                '6.19.1',
              ),
            );
          await request(app.getHttpServer())
            .post('/api/v1/syncnotes/consultas')
            .set('x-owner-id', ownerA.id)
            .send({
              question: '¿Qué exige la atomicidad?',
              subjectId: cleanSubject,
            })
            .expect(503)
            .expect((res) => {
              expect(res.body.code).toBe('DEPENDENCY_UNAVAILABLE');
            });
          dbInitSpy.mockRestore();

          const dbUnexpectedSpy = vi
            .spyOn(prisma.studyMaterial, 'findMany')
            .mockRejectedValueOnce(new Error('Unexpected database panic'));
          await request(app.getHttpServer())
            .post('/api/v1/syncnotes/consultas')
            .set('x-owner-id', ownerA.id)
            .send({
              question: '¿Qué exige la atomicidad?',
              subjectId: cleanSubject,
            })
            .expect(500);
          dbUnexpectedSpy.mockRestore();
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
