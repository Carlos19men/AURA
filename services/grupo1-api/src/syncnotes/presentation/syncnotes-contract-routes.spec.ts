import { createHmac } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import {
  MaterialStatus,
  MaterialVisibility,
  OperationStatus,
  OperationType,
} from '@prisma/client';
import request from 'supertest';
import {
  DelegatedAudience,
  DelegatedAuthEnv,
  DelegatedScope,
  DelegatedUserRole,
  G1AuthMode,
} from '../../common/auth/delegated-auth.constants.js';
import { PlatformDelegatedTokenVerifierService } from '../../common/auth/platform-delegated-token-verifier.service.js';
import { CONFIRMATION_VERIFIER_PORT } from '../../common/confirmation/confirmation-verifier.port.js';
import { MaterialAccessService } from '../application/material-access.service.js';
import { MaterialPermissionsService } from '../application/material-permissions.service.js';
import { SyncnotesService } from '../application/syncnotes.service.js';
import { SyncnotesImportWorker } from '../infrastructure/import-worker.service.js';
import { MaterialAccessRepository } from '../infrastructure/persistence/material-access.repository.js';
import { MaterialPermissionsRepository } from '../infrastructure/persistence/material-permissions.repository.js';
import { PrismaService as SyncnotesPrismaService } from '../infrastructure/prisma.service.js';
import { SyncnotesController } from './syncnotes.controller.js';

const SHARED_SECRET = 'aura-chat-10-route-alias-secret-2026-verify';
const ISSUER = 'aura.chat-api';

const OWNER = {
  id: '11111111-1111-4111-8111-111111111111',
  externalId: '550e8400-e29b-41d4-a716-446655440010',
  displayName: 'Estudiante Catalogo',
};

const MATERIAL_ID = '33333333-3333-4333-8333-333333333331';
const RETIRE_EN_MATERIAL_ID = '33333333-3333-4333-8333-333333333332';
const RETIRE_ES_MATERIAL_ID = '33333333-3333-4333-8333-333333333333';
const IMPORTED_MATERIAL_ID = '33333333-3333-4333-8333-333333333334';
const OPERATION_ID = '66666666-6666-4666-8666-666666666661';
const IMPORTED_OPERATION_ID = '66666666-6666-4666-8666-666666666662';

function signJwt(scope: string): string {
  const nowSec = Math.floor(Date.now() / 1000);
  const header = Buffer.from(
    JSON.stringify({ alg: 'HS256', typ: 'JWT', kid: 'aura-delegated-v1' }),
    'utf8',
  ).toString('base64url');
  const payload = Buffer.from(
    JSON.stringify({
      iss: ISSUER,
      sub: OWNER.externalId,
      aud: DelegatedAudience.SYNCNOTES,
      azp: ISSUER,
      role: DelegatedUserRole.USER,
      scope,
      iat: nowSec,
      nbf: nowSec,
      exp: nowSec + 120,
      jti: '99999999-9999-4999-8999-999999999991',
    }),
    'utf8',
  ).toString('base64url');
  const sig = createHmac('sha256', SHARED_SECRET)
    .update(`${header}.${payload}`)
    .digest('base64url');
  return `${header}.${payload}.${sig}`;
}

function makeMaterialRecord(id: string) {
  return {
    id,
    ownerId: OWNER.id,
    subjectId: 'INF-101',
    periodId: '2026-1',
    title: 'Apuntes Nube',
    visibility: MaterialVisibility.PRIVATE,
    status: MaterialStatus.ACTIVE,
    retentionUntil: null,
    createdAt: new Date('2026-12-27T18:00:00.000Z'),
    updatedAt: new Date('2026-12-27T18:00:00.000Z'),
    owner: OWNER,
    versions: [
      {
        id: '77777777-7777-4777-8777-777777777771',
        materialId: id,
        versionNumber: 1,
        status: 'READY',
        checksum: 'sha256:test',
        createdAt: new Date('2026-12-27T18:00:00.000Z'),
        _count: { blocks: 0, contentBlocks: 0 },
      },
    ],
    sources: [],
    permissions: [],
    operations: [],
  };
}

describe('CHAT-10 — SyncNotes Spanish contract routes vs English controller routes', () => {
  let app: INestApplication;
  const originalMode = process.env[DelegatedAuthEnv.G1_AUTH_MODE];
  const originalSecret =
    process.env[DelegatedAuthEnv.AURA_DELEGATED_TOKEN_SECRET];
  const originalIssuer =
    process.env[DelegatedAuthEnv.AURA_DELEGATED_TOKEN_ISSUER];

  beforeAll(async () => {
    process.env[DelegatedAuthEnv.G1_AUTH_MODE] = G1AuthMode.INTEGRATED;
    process.env[DelegatedAuthEnv.AURA_DELEGATED_TOKEN_SECRET] = SHARED_SECRET;
    process.env[DelegatedAuthEnv.AURA_DELEGATED_TOKEN_ISSUER] = ISSUER;

    const materials = new Map<string, ReturnType<typeof makeMaterialRecord>>([
      [MATERIAL_ID, makeMaterialRecord(MATERIAL_ID)],
      [RETIRE_EN_MATERIAL_ID, makeMaterialRecord(RETIRE_EN_MATERIAL_ID)],
      [RETIRE_ES_MATERIAL_ID, makeMaterialRecord(RETIRE_ES_MATERIAL_ID)],
    ]);

    const operationRecord = {
      id: OPERATION_ID,
      materialId: MATERIAL_ID,
      operationType: OperationType.INGEST,
      status: OperationStatus.SUCCEEDED,
      idempotencyKey: 'idem-01',
      correlationId: 'corr-01',
      errorCode: null,
      errorMessage: null,
      startedAt: new Date('2026-12-27T18:00:00.000Z'),
      completedAt: new Date('2026-12-27T18:00:01.000Z'),
      retentionUntil: new Date('2027-01-03T18:00:01.000Z'),
      expiresAt: new Date('2027-01-03T18:00:01.000Z'),
      createdAt: new Date('2026-12-27T18:00:00.000Z'),
      updatedAt: new Date('2026-12-27T18:00:01.000Z'),
      material: {
        id: MATERIAL_ID,
        ownerId: OWNER.id,
        status: MaterialStatus.ACTIVE,
        visibility: MaterialVisibility.PRIVATE,
        owner: OWNER,
      },
    };

    const prismaStub = {
      owner: {
        findUnique: async (args: {
          where: { id?: string; externalId?: string };
        }) => {
          if (
            args.where.externalId === OWNER.externalId ||
            args.where.id === OWNER.id
          ) {
            return OWNER;
          }
          return null;
        },
        upsert: async () => OWNER,
      },
      studyMaterial: {
        findMany: async () => [materials.get(MATERIAL_ID)!],
        findUnique: async (args: { where: { id: string } }) =>
          materials.get(args.where.id) ?? null,
        create: async (args: {
          data: {
            operations?: {
              create?: { retentionUntil?: Date };
            };
          };
        }) => ({
          id: IMPORTED_MATERIAL_ID,
          operations: [
            {
              id: IMPORTED_OPERATION_ID,
              status: OperationStatus.QUEUED,
              retentionUntil:
                args.data.operations?.create?.retentionUntil ??
                new Date('2027-01-03T18:00:00.000Z'),
            },
          ],
        }),
        updateMany: async (args: { where: { id: string } }) => {
          const target = materials.get(args.where.id);
          if (!target || target.status === MaterialStatus.REVOKED) {
            return { count: 0 };
          }
          target.status = MaterialStatus.REVOKED;
          return { count: 1 };
        },
      },
      materialPermission: {
        findUnique: async () => null,
        count: async () => 0,
      },
      materialVersion: {
        findFirst: async (args: { where?: { materialId?: string } }) => {
          const record = materials.get(args.where?.materialId ?? MATERIAL_ID);
          return record?.versions[0] ?? null;
        },
        findUnique: async () => materials.get(MATERIAL_ID)!.versions[0],
        findMany: async (args: { where?: { materialId?: string } }) => {
          const record = materials.get(args.where?.materialId ?? MATERIAL_ID);
          return record?.versions ?? [];
        },
      },
      contentBlock: {
        findMany: async () => [],
      },
      source: {
        findFirst: async () => null,
        findMany: async () => [],
      },
      processingOperation: {
        findUnique: async (args: {
          where: { id?: string; idempotencyKey?: string };
        }) => (args.where.id === OPERATION_ID ? operationRecord : null),
        count: async () => 1,
        updateMany: async () => ({ count: 0 }),
      },
    } as unknown as SyncnotesPrismaService;

    const moduleRef = await Test.createTestingModule({
      controllers: [SyncnotesController],
      providers: [
        PlatformDelegatedTokenVerifierService,
        { provide: SyncnotesPrismaService, useValue: prismaStub },
        {
          provide: SyncnotesImportWorker,
          useValue: { enqueue: () => undefined },
        },
        MaterialAccessRepository,
        MaterialAccessService,
        MaterialPermissionsRepository,
        MaterialPermissionsService,
        {
          provide: CONFIRMATION_VERIFIER_PORT,
          useValue: {
            verifyConfirmation: async () => ({
              verified: true,
              mode: 'platform_auth' as const,
            }),
          },
        },
        SyncnotesService,
      ],
    }).compile();

    app = moduleRef.createNestApplication();
    await app.init();
  });

  afterAll(async () => {
    await app.close();
    if (originalMode === undefined)
      delete process.env[DelegatedAuthEnv.G1_AUTH_MODE];
    else process.env[DelegatedAuthEnv.G1_AUTH_MODE] = originalMode;
    if (originalSecret === undefined)
      delete process.env[DelegatedAuthEnv.AURA_DELEGATED_TOKEN_SECRET];
    else
      process.env[DelegatedAuthEnv.AURA_DELEGATED_TOKEN_SECRET] =
        originalSecret;
    if (originalIssuer === undefined)
      delete process.env[DelegatedAuthEnv.AURA_DELEGATED_TOKEN_ISSUER];
    else
      process.env[DelegatedAuthEnv.AURA_DELEGATED_TOKEN_ISSUER] =
        originalIssuer;
  });

  it('should serve both GET /materials and GET /materiales identically with delegated Bearer auth', async () => {
    const token = signJwt(DelegatedScope.SYNCNOTES_READ);

    const englishRes = await request(app.getHttpServer())
      .get('/api/v1/syncnotes/materials')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);

    const spanishRes = await request(app.getHttpServer())
      .get('/api/v1/syncnotes/materiales')
      .set('Authorization', `Bearer ${token}`)
      .expect(200);

    expect(spanishRes.body.data).toEqual(englishRes.body.data);
    expect(spanishRes.body.data.items).toHaveLength(1);

    await request(app.getHttpServer())
      .get('/api/v1/syncnotes/materiales')
      .expect(401);
  });

  it('should serve both GET /materials/:id and GET /materiales/:id identically with delegated Bearer auth', async () => {
    const token = signJwt(DelegatedScope.SYNCNOTES_READ);

    const englishRes = await request(app.getHttpServer())
      .get(`/api/v1/syncnotes/materials/${MATERIAL_ID}`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);

    const spanishRes = await request(app.getHttpServer())
      .get(`/api/v1/syncnotes/materiales/${MATERIAL_ID}`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);

    expect(spanishRes.body.data).toEqual(englishRes.body.data);
    expect(spanishRes.body.data.materialId).toBe(MATERIAL_ID);

    await request(app.getHttpServer())
      .get(`/api/v1/syncnotes/materiales/${MATERIAL_ID}`)
      .expect(401);
  });

  it('should serve both POST /materials/import and POST /materiales identically with delegated Bearer auth', async () => {
    const token = signJwt(DelegatedScope.SYNCNOTES_WRITE);
    const payload = {
      documentId: 'doc-apuntes-alias-01',
      ownerId: OWNER.externalId,
      subjectId: 'INF-101',
      periodId: '2026-1',
      purpose: 'study',
      fileName: 'clase1.pdf',
      fileSize: 4096,
      mediaType: 'application/pdf',
    };

    const englishRes = await request(app.getHttpServer())
      .post('/api/v1/syncnotes/materials/import')
      .set('Authorization', `Bearer ${token}`)
      .set('Idempotency-Key', 'idem-alias-en-01')
      .send(payload)
      .expect(202);

    const spanishRes = await request(app.getHttpServer())
      .post('/api/v1/syncnotes/materiales')
      .set('Authorization', `Bearer ${token}`)
      .set('Idempotency-Key', 'idem-alias-es-01')
      .send(payload)
      .expect(202);

    expect(spanishRes.body.data.operationId).toBe(englishRes.body.data.operationId);
    expect(spanishRes.body.data.materialId).toBe(englishRes.body.data.materialId);
    expect(spanishRes.body.data.status).toBe('queued');

    await request(app.getHttpServer())
      .post('/api/v1/syncnotes/materiales')
      .set('Idempotency-Key', 'idem-alias-unauth-01')
      .send(payload)
      .expect(401);
  });

  it('should serve both DELETE /materials/:id and DELETE /materiales/:id equivalently with delegated Bearer auth', async () => {
    const token = signJwt(DelegatedScope.SYNCNOTES_WRITE);

    const englishRes = await request(app.getHttpServer())
      .delete(`/api/v1/syncnotes/materials/${RETIRE_EN_MATERIAL_ID}`)
      .query({ expectedVersion: 1, confirm: 'true' })
      .set('Authorization', `Bearer ${token}`)
      .set('x-confirmation-id', 'conf-alias-en-01')
      .set('Idempotency-Key', 'idem-retire-en-01')
      .expect(200);

    const spanishRes = await request(app.getHttpServer())
      .delete(`/api/v1/syncnotes/materiales/${RETIRE_ES_MATERIAL_ID}`)
      .query({ expectedVersion: 1, confirm: 'true' })
      .set('Authorization', `Bearer ${token}`)
      .set('x-confirmation-id', 'conf-alias-es-01')
      .set('Idempotency-Key', 'idem-retire-es-01')
      .expect(200);

    expect(englishRes.body.data.status).toBe('REVOKED');
    expect(spanishRes.body.data.status).toBe('REVOKED');
    expect(spanishRes.body.data.state).toBe(englishRes.body.data.state);
    expect(spanishRes.body.data.version).toBe(englishRes.body.data.version);

    await request(app.getHttpServer())
      .delete(`/api/v1/syncnotes/materiales/${MATERIAL_ID}`)
      .query({ expectedVersion: 1, confirm: 'true' })
      .set('x-confirmation-id', 'conf-alias-unauth-01')
      .expect(401);
  });

  it('should serve both GET /operations/:id and GET /operaciones/:id identically with delegated Bearer auth', async () => {
    const token = signJwt(DelegatedScope.SYNCNOTES_READ);

    const englishRes = await request(app.getHttpServer())
      .get(`/api/v1/syncnotes/operations/${OPERATION_ID}`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);

    const spanishRes = await request(app.getHttpServer())
      .get(`/api/v1/syncnotes/operaciones/${OPERATION_ID}`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);

    expect(spanishRes.body.data).toEqual(englishRes.body.data);
    expect(spanishRes.body.data.operationId).toBe(OPERATION_ID);

    await request(app.getHttpServer())
      .get(`/api/v1/syncnotes/operaciones/${OPERATION_ID}`)
      .expect(401);
  });

  it('should serve both GET /materials/:id/content and GET /materiales/:id/contenido and reject unauthenticated requests', async () => {
    const token = signJwt(DelegatedScope.SYNCNOTES_READ);

    const englishRes = await request(app.getHttpServer())
      .get(`/api/v1/syncnotes/materials/${MATERIAL_ID}/content`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);

    const spanishRes = await request(app.getHttpServer())
      .get(`/api/v1/syncnotes/materiales/${MATERIAL_ID}/contenido`)
      .set('Authorization', `Bearer ${token}`)
      .expect(200);

    expect(spanishRes.body.data).toEqual(englishRes.body.data);

    await request(app.getHttpServer())
      .get(`/api/v1/syncnotes/materiales/${MATERIAL_ID}/contenido`)
      .expect(401);
  });
});
