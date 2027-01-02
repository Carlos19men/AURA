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
import { vi } from 'vitest';
import { AppModule } from '../app.module.js';
import { SyncnotesImportWorker } from './infrastructure/import-worker.service.js';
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

interface E2eOperation {
  id: string;
  materialId: string;
  status: OperationStatus;
  errorCode: string | null;
  errorMessage: string | null;
  createdAt: Date;
}

interface E2ePermission {
  id: string;
  materialId: string;
  granteeId: string;
  audience: AudienceType;
  role: PermissionRole;
}

function createE2ePrismaStub() {
  const owners = new Map<string, E2eOwner>();
  const materials = new Map<string, E2eMaterial>();
  const versions = new Map<string, E2eVersion>();
  const blocks = new Map<string, E2eBlock>();
  const operations = new Map<string, E2eOperation>();
  const permissions = new Map<string, E2ePermission>();
  let findManyError: Error | null = null;

  const ownerA: E2eOwner = {
    id: randomUUID(),
    externalId: 'e2e-student-a',
    displayName: 'Ana E2E',
  };
  const intruderB: E2eOwner = {
    id: randomUUID(),
    externalId: 'e2e-student-b',
    displayName: 'Beto E2E',
  };
  owners.set(ownerA.id, ownerA);
  owners.set(intruderB.id, intruderB);

  const now = new Date('2026-12-14T12:00:00.000Z');

  // Clean READY material for ownerA
  const readyMat: E2eMaterial = {
    id: randomUUID(),
    ownerId: ownerA.id,
    subjectId: 'subject-e2e-clean',
    periodId: 'period-2026-2',
    title: 'Apuntes E2E de Estructuras',
    visibility: MaterialVisibility.PRIVATE,
    status: MaterialStatus.ACTIVE,
    retentionUntil: null,
    createdAt: now,
    updatedAt: now,
  };
  const readyVer: E2eVersion = {
    id: randomUUID(),
    materialId: readyMat.id,
    versionNumber: 1,
    status: MaterialVersionStatus.READY,
    checksum: 'e2e-chk-1',
    createdAt: now,
  };
  const readyBlock: E2eBlock = {
    id: randomUUID(),
    versionId: readyVer.id,
    ordinal: 0,
    blockType: ContentBlockType.TEXT,
    text: 'Una cola de prioridad basada en montículo binario permite insertar elementos en tiempo logarítmico.',
    sourceLocator: {
      normalized: true,
      schemaVersion: 1,
      format: 'pdf',
      page: 2,
      blockIndexOnPage: 1,
      localizer: 'page:2#block:1',
      kind: 'paragraph',
    },
    createdAt: now,
  };
  materials.set(readyMat.id, readyMat);
  versions.set(readyVer.id, readyVer);
  blocks.set(readyBlock.id, readyBlock);

  // Mixed subject: READY + FAILED material for ownerA
  const mixedReadyMat: E2eMaterial = {
    id: randomUUID(),
    ownerId: ownerA.id,
    subjectId: 'subject-e2e-mixed',
    periodId: 'period-2026-2',
    title: 'Guía Lista de Redes',
    visibility: MaterialVisibility.PRIVATE,
    status: MaterialStatus.ACTIVE,
    retentionUntil: null,
    createdAt: now,
    updatedAt: now,
  };
  const mixedReadyVer: E2eVersion = {
    id: randomUUID(),
    materialId: mixedReadyMat.id,
    versionNumber: 1,
    status: MaterialVersionStatus.READY,
    checksum: 'e2e-chk-mixed',
    createdAt: now,
  };
  const mixedReadyBlock: E2eBlock = {
    id: randomUUID(),
    versionId: mixedReadyVer.id,
    ordinal: 0,
    blockType: ContentBlockType.TEXT,
    text: 'El protocolo DNS traduce nombres de dominio legibles a direcciones IP numéricas.',
    sourceLocator: {
      format: 'pdf',
      page: 1,
      blockIndexOnPage: 1,
      localizer: 'page:1#block:1',
      kind: 'paragraph',
    },
    createdAt: now,
  };
  const mixedFailedMat: E2eMaterial = {
    id: randomUUID(),
    ownerId: ownerA.id,
    subjectId: 'subject-e2e-mixed',
    periodId: 'period-2026-2',
    title: 'Anexo Caído de Redes',
    visibility: MaterialVisibility.PRIVATE,
    status: MaterialStatus.ACTIVE,
    retentionUntil: null,
    createdAt: now,
    updatedAt: now,
  };
  const mixedFailedVer: E2eVersion = {
    id: randomUUID(),
    materialId: mixedFailedMat.id,
    versionNumber: 1,
    status: MaterialVersionStatus.FAILED,
    checksum: 'e2e-chk-failed',
    createdAt: now,
  };
  materials.set(mixedReadyMat.id, mixedReadyMat);
  versions.set(mixedReadyVer.id, mixedReadyVer);
  blocks.set(mixedReadyBlock.id, mixedReadyBlock);
  materials.set(mixedFailedMat.id, mixedFailedMat);
  versions.set(mixedFailedVer.id, mixedFailedVer);

  // Subject where ALL authorized materials for ownerA are unavailable (processing)
  const processingOnlyMat: E2eMaterial = {
    id: randomUUID(),
    ownerId: ownerA.id,
    subjectId: 'subject-e2e-down',
    periodId: 'period-2026-2',
    title: 'Material En Procesamiento E2E',
    visibility: MaterialVisibility.PRIVATE,
    status: MaterialStatus.ACTIVE,
    retentionUntil: null,
    createdAt: now,
    updatedAt: now,
  };
  const processingOp: E2eOperation = {
    id: randomUUID(),
    materialId: processingOnlyMat.id,
    status: OperationStatus.PROCESSING,
    errorCode: null,
    errorMessage: null,
    createdAt: now,
  };
  materials.set(processingOnlyMat.id, processingOnlyMat);
  operations.set(processingOp.id, processingOp);

  const matchesWhere = (
    material: E2eMaterial,
    where?: Prisma.StudyMaterialWhereInput,
  ): boolean => {
    if (!where) {
      return true;
    }
    if (where.AND) {
      const clauses = Array.isArray(where.AND) ? where.AND : [where.AND];
      if (!clauses.every((c) => matchesWhere(material, c))) {
        return false;
      }
    }
    if (where.OR) {
      if (!where.OR.some((c) => matchesWhere(material, c))) {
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
      const matched = [...permissions.values()].some(
        (p) =>
          p.materialId === material.id &&
          (cond.granteeId === undefined || p.granteeId === cond.granteeId) &&
          (cond.audience === undefined || p.audience === cond.audience) &&
          (cond.role === undefined || p.role === cond.role),
      );
      if (!matched) {
        return false;
      }
    }
    return true;
  };

  const prismaStub = {
    $connect: async () => undefined,
    $disconnect: async () => undefined,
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
          return (
            [...owners.values()].find(
              (owner) => owner.externalId === where.externalId,
            ) ?? null
          );
        }
        return null;
      },
    },
    source: {
      findMany: async () => [],
    },
    studyMaterial: {
      findUnique: async ({
        where,
      }: {
        where: { id: string };
      }) => {
        const material = materials.get(where.id);
        if (!material) {
          return null;
        }
        return {
          ...material,
          owner: owners.get(material.ownerId)!,
          permissions: [...permissions.values()].filter(
            (p) => p.materialId === material.id,
          ),
        };
      },
      findMany: async ({
        where,
      }: {
        where?: Prisma.StudyMaterialWhereInput;
      }) => {
        if (findManyError) {
          throw findManyError;
        }
        return [...materials.values()]
          .filter((material) => matchesWhere(material, where))
          .map((material) => ({
            ...material,
            owner: owners.get(material.ownerId)!,
            sources: [],
            versions: [...versions.values()]
              .filter((v) => v.materialId === material.id)
              .sort((a, b) => b.versionNumber - a.versionNumber)
              .map((v) => ({
                ...v,
                blocks: [...blocks.values()]
                  .filter((b) => b.versionId === v.id)
                  .sort((a, b) => a.ordinal - b.ordinal),
              })),
            operations: [...operations.values()]
              .filter((op) => op.materialId === material.id)
              .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime())
              .slice(0, 1),
          }));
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
      }) =>
        [...versions.values()]
          .filter(
            (v) =>
              (where.materialId === undefined ||
                v.materialId === where.materialId) &&
              (where.versionNumber === undefined ||
                v.versionNumber === where.versionNumber) &&
              (where.status === undefined || v.status === where.status),
          )
          .sort((a, b) => b.versionNumber - a.versionNumber)[0] ?? null,
      findMany: async ({ where }: { where?: { materialId?: string } }) =>
        [...versions.values()]
          .filter(
            (v) =>
              where?.materialId === undefined ||
              v.materialId === where.materialId,
          )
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
    prismaStub,
    ownerA,
    intruderB,
    readyMat,
    readyBlock,
    mixedReadyMat,
    mixedReadyBlock,
    mixedFailedMat,
    processingOnlyMat,
    setFindManyError: (error: Error | null) => {
      findManyError = error;
    },
  };
}

describe('SyncNotes Consultations E2E (SN-14)', () => {
  let app: INestApplication<App>;
  let stub: ReturnType<typeof createE2ePrismaStub>;

  beforeAll(async () => {
    stub = createE2ePrismaStub();

    const moduleFixture = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(PrismaService)
      .useValue(stub.prismaStub)
      .overrideProvider(SyncnotesImportWorker)
      .useValue({ enqueue: () => undefined, waitForIdle: async () => undefined })
      .compile();

    app = moduleFixture.createNestApplication();
    const swaggerConfig = new DocumentBuilder()
      .setTitle('Grupo 1 API')
      .setVersion(process.env.API_VERSION ?? '0.0.1')
      .build();
    const document = SwaggerModule.createDocument(app, swaggerConfig);
    SwaggerModule.setup('docs', app, document);
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  it('should publish 200 answered/partial_coverage/insufficient_evidence and 503 when GET /docs-json is requested', async () => {
    const res = await request(app.getHttpServer())
      .get('/docs-json')
      .expect(200);

    const consultOp = res.body.paths?.['/api/v1/syncnotes/consultas']?.post;
    expect(consultOp).toBeDefined();
    expect(consultOp.responses).toHaveProperty('200');
    expect(consultOp.responses).toHaveProperty('401');
    expect(consultOp.responses).toHaveProperty('403');
    expect(consultOp.responses).toHaveProperty('404');
    expect(consultOp.responses).toHaveProperty('422');
    expect(consultOp.responses).toHaveProperty('503');
    expect(
      Object.keys(
        consultOp.responses['200']?.content?.['application/json']?.examples ??
          {},
      ),
    ).toEqual(
      expect.arrayContaining([
        'answered',
        'partial_coverage',
        'insufficient_evidence',
      ]),
    );
  });

  it('should handle answered, unsupported, partial, unavailable, unauthorized, and DB failure flows when consulting over HTTP', async () => {
    // 1. Complete answered path preserved with traceable citation link
    const answeredRes = await request(app.getHttpServer())
      .post('/api/v1/syncnotes/consultas')
      .set('x-owner-id', stub.ownerA.id)
      .send({
        question: '¿Qué permite una cola de prioridad basada en montículo binario?',
        subjectId: 'subject-e2e-clean',
      })
      .expect(200);
    expect(answeredRes.body.data.answerStatus).toBe('answered');
    expect(answeredRes.body.data.limitations).toEqual([]);
    expect(answeredRes.body.data.citations).toHaveLength(1);
    expect(answeredRes.body.data.citations[0]?.blockId).toBe(stub.readyBlock.id);

    await request(app.getHttpServer())
      .get(answeredRes.body.data.citations[0].url)
      .set('x-owner-id', stub.ownerA.id)
      .expect(200);

    // 2. Unsupported question -> HTTP 200 insufficient_evidence, empty citations, explicit limitations, no fabrication
    const unsupportedRes = await request(app.getHttpServer())
      .post('/api/v1/syncnotes/consultas')
      .set('x-owner-id', stub.ownerA.id)
      .send({
        question: '¿Cómo se sintetiza el colesterol hepático?',
        subjectId: 'subject-e2e-clean',
      })
      .expect(200);
    expect(unsupportedRes.body.data.answerStatus).toBe('insufficient_evidence');
    expect(unsupportedRes.body.data.citations).toEqual([]);
    expect(unsupportedRes.body.data.limitations.length).toBeGreaterThanOrEqual(2);
    expect(unsupportedRes.body.data.answer).not.toContain('colesterol');
    expect(
      unsupportedRes.body.data.limitations.some((item: string) =>
        item.includes('colesterol'),
      ),
    ).toBe(true);

    // 3. Partial coverage (mixed READY + FAILED materials in scope)
    const partialMixedRes = await request(app.getHttpServer())
      .post('/api/v1/syncnotes/consultas')
      .set('x-owner-id', stub.ownerA.id)
      .send({
        question: '¿Qué traduce el protocolo DNS?',
        subjectId: 'subject-e2e-mixed',
      })
      .expect(200);
    expect(partialMixedRes.body.data.answerStatus).toBe('answered');
    expect(partialMixedRes.body.data.citations).toHaveLength(1);
    expect(partialMixedRes.body.data.citations[0]?.blockId).toBe(
      stub.mixedReadyBlock.id,
    );
    expect(partialMixedRes.body.data.limitations.length).toBeGreaterThanOrEqual(1);
    expect(partialMixedRes.body.data.limitations[0]).toContain('Cobertura parcial');
    expect(partialMixedRes.body.data.limitations[0]).toContain(
      'Anexo Caído de Redes',
    );

    // 4. Partial coverage (multi-part question on clean READY material)
    const partialQuestionRes = await request(app.getHttpServer())
      .post('/api/v1/syncnotes/consultas')
      .set('x-owner-id', stub.ownerA.id)
      .send({
        question:
          '¿Qué permite una cola de prioridad en montículo binario y cómo opera el consenso Raft distribuido?',
        subjectId: 'subject-e2e-clean',
      })
      .expect(200);
    expect(partialQuestionRes.body.data.answerStatus).toBe('answered');
    expect(partialQuestionRes.body.data.citations).toHaveLength(1);
    expect(partialQuestionRes.body.data.answer).not.toContain('Raft');
    expect(partialQuestionRes.body.data.limitations).toHaveLength(1);
    expect(partialQuestionRes.body.data.limitations[0]).toContain(
      'Cobertura parcial',
    );
    expect(partialQuestionRes.body.data.limitations[0]).toContain('raft');

    // 5. Unavailable sources -> HTTP 503 SOURCE_UNAVAILABLE (scope & targeted)
    await request(app.getHttpServer())
      .post('/api/v1/syncnotes/consultas')
      .set('x-owner-id', stub.ownerA.id)
      .send({
        question: '¿Qué dice el material en procesamiento?',
        subjectId: 'subject-e2e-down',
      })
      .expect(503)
      .expect((res) => {
        expect(res.body.code).toBe('SOURCE_UNAVAILABLE');
      });

    await request(app.getHttpServer())
      .post('/api/v1/syncnotes/consultas')
      .set('x-owner-id', stub.ownerA.id)
      .send({
        question: '¿Qué dice el anexo caído?',
        materialId: stub.mixedFailedMat.id,
      })
      .expect(503)
      .expect((res) => {
        expect(res.body.code).toBe('SOURCE_UNAVAILABLE');
      });

    // 6. Unauthorized material isolation (broad -> 200 insufficient_evidence without leak; targeted -> 403)
    const intruderBroad = await request(app.getHttpServer())
      .post('/api/v1/syncnotes/consultas')
      .set('x-owner-id', stub.intruderB.id)
      .set('x-syncnotes-scope', 'syncnotes:read')
      .send({
        question: '¿Qué traduce el protocolo DNS?',
        subjectId: 'subject-e2e-mixed',
      })
      .expect(200);
    expect(intruderBroad.body.data.answerStatus).toBe('insufficient_evidence');
    expect(intruderBroad.body.data.citations).toEqual([]);
    expect(intruderBroad.body.data.limitations.length).toBeGreaterThanOrEqual(1);
    expect(intruderBroad.body.data.answer).not.toContain('DNS');
    expect(
      intruderBroad.body.data.limitations.some((item: string) =>
        item.includes('Anexo Caído'),
      ),
    ).toBe(false);

    await request(app.getHttpServer())
      .post('/api/v1/syncnotes/consultas')
      .set('x-owner-id', stub.intruderB.id)
      .send({
        question: '¿Qué dice el anexo caído?',
        materialId: stub.mixedFailedMat.id,
      })
      .expect(403)
      .expect((res) => {
        expect(res.body.code).toBe('MATERIAL_NOT_AUTHORIZED');
      });

    // 7. Technical DB failure propagation (503 DEPENDENCY_UNAVAILABLE and 500)
    stub.setFindManyError(
      new Prisma.PrismaClientInitializationError('DB unreachable', '6.19.1'),
    );
    await request(app.getHttpServer())
      .post('/api/v1/syncnotes/consultas')
      .set('x-owner-id', stub.ownerA.id)
      .send({ question: '¿Qué traduce el protocolo DNS?' })
      .expect(503)
      .expect((res) => {
        expect(res.body.code).toBe('DEPENDENCY_UNAVAILABLE');
      });

    stub.setFindManyError(new Error('Simulated unhandled DB failure'));
    await request(app.getHttpServer())
      .post('/api/v1/syncnotes/consultas')
      .set('x-owner-id', stub.ownerA.id)
      .send({ question: '¿Qué traduce el protocolo DNS?' })
      .expect(500);
    stub.setFindManyError(null);
  });
});

const databaseSuite = process.env.DATABASE_URL ? describe : describe.skip;

databaseSuite('SyncNotes Consultations PostgreSQL E2E (SN-14)', () => {
  it(
    'should handle SN-14 consultation outcomes and 503 DB failure when run against PostgreSQL',
    async () => {
      const moduleFixture = await Test.createTestingModule({
        imports: [AppModule],
      }).compile();

      const app = moduleFixture.createNestApplication();
      await app.init();

      const prisma = moduleFixture.get(PrismaService);
      const worker = moduleFixture.get(SyncnotesImportWorker);

      const runTag = `sn14-e2e-${randomUUID().slice(0, 8)}`;
      const createdMaterialIds: string[] = [];
      const createdOwnerIds: string[] = [];

      try {
        const owner = await prisma.owner.create({
          data: {
            externalId: `${runTag}-owner`,
            displayName: 'Propietario E2E',
          },
        });
        const outsider = await prisma.owner.create({
          data: {
            externalId: `${runTag}-outsider`,
            displayName: 'Externo E2E',
          },
        });
        createdOwnerIds.push(owner.id, outsider.id);

        const subject = `${runTag}-subject`;
        const period = `${runTag}-period`;

        const readyMaterial = await prisma.studyMaterial.create({
          data: {
            ownerId: owner.id,
            subjectId: subject,
            periodId: period,
            title: 'Notas E2E de Compilación',
            visibility: MaterialVisibility.PRIVATE,
            status: MaterialStatus.ACTIVE,
            sources: {
              create: {
                sourceType: SourceType.EXTERNAL_REFERENCE,
                reference: `${runTag}-doc-1`,
                label: 'pdf',
              },
            },
            versions: {
              create: {
                versionNumber: 1,
                status: MaterialVersionStatus.READY,
                blocks: {
                  create: [
                    {
                      ordinal: 0,
                      blockType: ContentBlockType.TEXT,
                      text: 'El analizador sintáctico construye un árbol de derivación a partir de la secuencia de tokens.',
                      sourceLocator: {
                        format: 'pdf',
                        page: 1,
                        blockIndexOnPage: 1,
                        localizer: 'page:1#block:1',
                        kind: 'paragraph',
                      },
                    },
                  ],
                },
              },
            },
          },
        });

        const failedMaterial = await prisma.studyMaterial.create({
          data: {
            ownerId: owner.id,
            subjectId: subject,
            periodId: period,
            title: 'Práctica E2E No Disponible',
            visibility: MaterialVisibility.PRIVATE,
            status: MaterialStatus.ACTIVE,
            versions: {
              create: {
                versionNumber: 1,
                status: MaterialVersionStatus.FAILED,
              },
            },
            operations: {
              create: {
                operationType: OperationType.EXTRACT,
                status: OperationStatus.FAILED,
                errorCode: 'PDF_DOCUMENT_UNAVAILABLE',
                errorMessage: 'Document stream unavailable',
              },
            },
          },
        });
        createdMaterialIds.push(readyMaterial.id, failedMaterial.id);

        // Partial coverage (READY + FAILED in same subject) -> 200 answered + citation + explicit limitation
        const partialRes = await request(app.getHttpServer())
          .post('/api/v1/syncnotes/consultas')
          .set('x-owner-id', owner.id)
          .send({
            question: '¿Qué construye el analizador sintáctico?',
            subjectId: subject,
          })
          .expect(200);
        expect(partialRes.body.data.answerStatus).toBe('answered');
        expect(partialRes.body.data.citations).toHaveLength(1);
        expect(partialRes.body.data.limitations.length).toBeGreaterThanOrEqual(1);
        expect(partialRes.body.data.limitations[0]).toContain('Cobertura parcial');
        expect(partialRes.body.data.limitations[0]).toContain(
          'Práctica E2E No Disponible',
        );

        // No support -> 200 insufficient_evidence + empty citations + limitations
        const noSupportRes = await request(app.getHttpServer())
          .post('/api/v1/syncnotes/consultas')
          .set('x-owner-id', owner.id)
          .send({
            question: '¿Cuáles son las capas del manto terrestre?',
            subjectId: subject,
          })
          .expect(200);
        expect(noSupportRes.body.data.answerStatus).toBe('insufficient_evidence');
        expect(noSupportRes.body.data.citations).toEqual([]);
        expect(noSupportRes.body.data.limitations.length).toBeGreaterThanOrEqual(2);

        // Targeted unavailable source -> 503 SOURCE_UNAVAILABLE
        await request(app.getHttpServer())
          .post('/api/v1/syncnotes/consultas')
          .set('x-owner-id', owner.id)
          .send({
            question: '¿Qué contiene la práctica?',
            materialId: failedMaterial.id,
          })
          .expect(503)
          .expect((res) => {
            expect(res.body.code).toBe('SOURCE_UNAVAILABLE');
          });

        // Unauthorized outsider targeting unavailable material -> 403 (never 503)
        await request(app.getHttpServer())
          .post('/api/v1/syncnotes/consultas')
          .set('x-owner-id', outsider.id)
          .send({
            question: '¿Qué contiene la práctica?',
            materialId: failedMaterial.id,
          })
          .expect(403)
          .expect((res) => {
            expect(res.body.code).toBe('MATERIAL_NOT_AUTHORIZED');
          });

        // Technical DB failure propagation -> 503 DEPENDENCY_UNAVAILABLE
        const spy = vi
          .spyOn(prisma.studyMaterial, 'findMany')
          .mockRejectedValueOnce(
            new Prisma.PrismaClientKnownRequestError('Connection closed', {
              code: 'P1017',
              clientVersion: '6.19.1',
            }),
          );
        await request(app.getHttpServer())
          .post('/api/v1/syncnotes/consultas')
          .set('x-owner-id', owner.id)
          .send({
            question: '¿Qué construye el analizador sintáctico?',
            subjectId: subject,
          })
          .expect(503)
          .expect((res) => {
            expect(res.body.code).toBe('DEPENDENCY_UNAVAILABLE');
          });
        spy.mockRestore();
      } finally {
        await worker.waitForIdle();
        for (const id of createdMaterialIds) {
          await prisma.studyMaterial
            .delete({ where: { id } })
            .catch(() => undefined);
        }
        for (const id of createdOwnerIds) {
          await prisma.owner.delete({ where: { id } }).catch(() => undefined);
        }
        await app.close();
      }
    },
    15_000,
  );
});
