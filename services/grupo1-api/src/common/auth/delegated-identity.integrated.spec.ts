import { createHmac, randomUUID } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import {
  AcademicImportOperationStatus,
  AcademicPeriodStatus,
  MaterialStatus,
  MaterialVisibility,
} from '@prisma/client';
import request from 'supertest';
import { HttpHeader, MimeType } from '../constants/http.constants.js';
import {
  DelegatedAudience,
  DelegatedAuthDefaults,
  DelegatedAuthEnv,
  DelegatedScope,
  DelegatedUserRole,
  G1AuthMode,
} from './delegated-auth.constants.js';
import { PlatformDelegatedTokenVerifierService } from './platform-delegated-token-verifier.service.js';
import { ImportOperationRunnerService } from '../../syncacademia/application/import-operation-runner.service.js';
import { PdfValidationService } from '../../syncacademia/application/pdf-validation.service.js';
import { ACTOR_CONTEXT_PORT } from '../../syncacademia/application/ports/actor-context.port.js';
import {
  DOCUMENT_STORAGE_PORT,
  type DocumentStoragePort,
} from '../../syncacademia/application/ports/document-storage.port.js';
import {
  IMPORT_JOB_EXECUTOR_PORT,
  type ImportJobExecutorPort,
} from '../../syncacademia/application/ports/import-job-executor.port.js';
import {
  SCHEDULE_IMPORT_REPOSITORY_PORT,
  type ScheduleImportRepositoryPort,
} from '../../syncacademia/application/ports/schedule-import-repository.port.js';
import { SyncacademiaService } from '../../syncacademia/application/syncacademia.service.js';
import {
  ImportExecutionOutcome,
  ScheduleImportPurpose,
  StorageMode,
} from '../../syncacademia/domain/syncacademia.enums.js';
import { LocalActorContextAdapter } from '../../syncacademia/infrastructure/adapters/local-actor-context.adapter.js';
import { PlatformActorContextAdapter } from '../../syncacademia/infrastructure/adapters/platform-actor-context.adapter.js';
import { PdfValidationConfig } from '../../syncacademia/infrastructure/config/pdf-validation.config.js';
import { ActorContextGuard } from '../../syncacademia/presentation/guards/actor-context.guard.js';
import { SyncacademiaController } from '../../syncacademia/presentation/syncacademia.controller.js';
import { MaterialAccessService } from '../../syncnotes/application/material-access.service.js';
import { MaterialPermissionsService } from '../../syncnotes/application/material-permissions.service.js';
import { SyncnotesService } from '../../syncnotes/application/syncnotes.service.js';
import { SyncnotesImportWorker } from '../../syncnotes/infrastructure/import-worker.service.js';
import { MaterialAccessRepository } from '../../syncnotes/infrastructure/persistence/material-access.repository.js';
import { MaterialPermissionsRepository } from '../../syncnotes/infrastructure/persistence/material-permissions.repository.js';
import { PrismaService as SyncnotesPrismaService } from '../../syncnotes/infrastructure/prisma.service.js';
import { SyncnotesController } from '../../syncnotes/presentation/syncnotes.controller.js';
import {
  SyncnotesErrorCode,
  SyncnotesHeader,
} from '../../syncnotes/syncnotes.constants.js';

const SHARED_SECRET = 'aura-chat-09-integrated-shared-secret-2026-verify';
const WRONG_SECRET = 'wrong-secret-that-must-be-rejected-in-g1-verifier';
const ISSUER = DelegatedAuthDefaults.ISSUER;
const SYNTHETIC_LOCAL_TOKEN = 'Bearer local-student-001';

const STUDENT_A = {
  id: '11111111-1111-4111-8111-111111111111',
  externalId: '550e8400-e29b-41d4-a716-446655440001',
  displayName: 'Estudiante A',
};

const STUDENT_B = {
  id: '22222222-2222-4222-8222-222222222222',
  externalId: '550e8400-e29b-41d4-a716-446655440002',
  displayName: 'Estudiante B',
};

const MATERIAL_A_ID = '33333333-3333-4333-8333-333333333331';
const CREATED_MATERIAL_ID = '33333333-3333-4333-8333-333333333332';
const CREATED_OPERATION_ID = '88888888-8888-4888-8888-888888888881';
const DOC_A_ID = 'doc-schedule-student-a-001';

function mintDelegatedJwt(params: {
  sub: string;
  aud: string;
  scope: string;
  secret?: string;
  iss?: string;
  expOffsetSeconds?: number;
}): string {
  const nowSec = Math.floor(
    Date.now() / DelegatedAuthDefaults.MILLISECONDS_PER_SECOND,
  );
  const header = {
    alg: DelegatedAuthDefaults.EXPECTED_ALG,
    typ: DelegatedAuthDefaults.EXPECTED_TYP,
    kid: 'aura-delegated-v1',
  };
  const payload = {
    iss: params.iss ?? ISSUER,
    sub: params.sub,
    aud: params.aud,
    azp: params.iss ?? ISSUER,
    role: DelegatedUserRole.USER,
    scope: params.scope,
    iat: nowSec,
    nbf: nowSec,
    exp: nowSec + (params.expOffsetSeconds ?? 120),
    jti: '99999999-9999-4999-8999-999999999999',
  };
  const encodedHeader = Buffer.from(JSON.stringify(header), 'utf8').toString(
    'base64url',
  );
  const encodedPayload = Buffer.from(JSON.stringify(payload), 'utf8').toString(
    'base64url',
  );
  const signature = createHmac(
    DelegatedAuthDefaults.HMAC_ALGORITHM,
    params.secret ?? SHARED_SECRET,
  )
    .update(`${encodedHeader}.${encodedPayload}`)
    .digest('base64url');
  return `${encodedHeader}.${encodedPayload}.${signature}`;
}

describe('CHAT-09 — Delegated Identity Integrated Mode (SyncAcademia + SyncNotes)', () => {
  let app: INestApplication;
  let delegatedOwners: Map<string, typeof STUDENT_A>;
  const originalMode = process.env[DelegatedAuthEnv.G1_AUTH_MODE];
  const originalSecret =
    process.env[DelegatedAuthEnv.AURA_DELEGATED_TOKEN_SECRET];
  const originalIssuer =
    process.env[DelegatedAuthEnv.AURA_DELEGATED_TOKEN_ISSUER];

  beforeAll(async () => {
    process.env[DelegatedAuthEnv.G1_AUTH_MODE] = G1AuthMode.INTEGRATED;
    process.env[DelegatedAuthEnv.AURA_DELEGATED_TOKEN_SECRET] = SHARED_SECRET;
    process.env[DelegatedAuthEnv.AURA_DELEGATED_TOKEN_ISSUER] = ISSUER;

    const ownersByExternal = new Map([
      [STUDENT_A.externalId, STUDENT_A],
      [STUDENT_B.externalId, STUDENT_B],
    ]);
    const ownersById = new Map([
      [STUDENT_A.id, STUDENT_A],
      [STUDENT_B.id, STUDENT_B],
    ]);
    delegatedOwners = ownersByExternal;

    const materialA = {
      id: MATERIAL_A_ID,
      ownerId: STUDENT_A.id,
      subjectId: '44444444-4444-4444-8444-444444444444',
      periodId: '55555555-5555-4555-8555-555555555555',
      title: 'Apuntes Privados Estudiante A',
      visibility: MaterialVisibility.PRIVATE,
      status: MaterialStatus.ACTIVE,
      retentionUntil: null,
      createdAt: new Date('2026-12-27T18:00:00.000Z'),
      updatedAt: new Date('2026-12-27T18:00:00.000Z'),
      owner: STUDENT_A,
      permissions: [],
      versions: [],
      sources: [],
    };

    const syncnotesPrismaMock = {
      owner: {
        findUnique: async ({
          where,
        }: {
          where: { id?: string; externalId?: string };
        }) => {
          if (where.id) return ownersById.get(where.id) ?? null;
          if (where.externalId)
            return ownersByExternal.get(where.externalId) ?? null;
          return null;
        },
        upsert: async ({
          where,
        }: {
          where: { externalId: string };
        }) => {
          const existing = ownersByExternal.get(where.externalId);
          if (existing) return existing;
          const created = {
            id: randomUUID(),
            externalId: where.externalId,
            displayName: 'Delegated Student',
          };
          ownersByExternal.set(created.externalId, created);
          ownersById.set(created.id, created);
          return created;
        },
      },
      studyMaterial: {
        findMany: async ({
          where,
        }: {
          where?: { AND?: Array<Record<string, unknown>> };
        }) => {
          const serialized = JSON.stringify(where ?? {});
          if (serialized.includes(STUDENT_A.id)) {
            return [materialA];
          }
          return [];
        },
        findUnique: async ({ where }: { where: { id: string } }) =>
          where.id === MATERIAL_A_ID ? materialA : null,
        create: async () => ({
          id: CREATED_MATERIAL_ID,
          operations: [
            {
              id: CREATED_OPERATION_ID,
              retentionUntil: new Date('2027-01-03T18:00:00.000Z'),
            },
          ],
        }),
      },
      source: {
        findFirst: async () => null,
        findMany: async () => [],
      },
      materialVersion: {
        findMany: async () => [],
      },
    } as unknown as SyncnotesPrismaService;

    const syncacademiaStorageMock: DocumentStoragePort = {
      storageMode: StorageMode.PLATFORM_STORAGE,
      getDocumentDescriptor: async (documentId: string) => {
        if (documentId !== DOC_A_ID) {
          return null;
        }
        return {
          documentId: DOC_A_ID,
          ownerExternalId: STUDENT_A.externalId,
          allowedPurposes: [ScheduleImportPurpose.ACADEMIC_SCHEDULE_IMPORT],
          periodId: '2026-25',
          mimeType: MimeType.APPLICATION_PDF,
          extension: '.pdf',
          fileName: 'horario-student-a.pdf',
          sizeBytes: 2048,
          checksumSha256: 'a'.repeat(64),
          storageMode: StorageMode.PLATFORM_STORAGE,
          uploadedAt: '2026-12-27T19:00:00.000Z',
        };
      },
    };

    const syncacademiaRepoMock: ScheduleImportRepositoryPort = {
      findAcademicPeriodByIdentifier: async () => ({
        id: '66666666-6666-4666-8666-666666666666',
        externalId: '2026-25',
        name: '2026-25',
        status: AcademicPeriodStatus.ACTIVE,
      }),
      findImportOperationByIdempotencyKey: async () => null,
      findImportOperationById: async () => null,
      createQueuedScheduleImport: async () => ({
        id: '77777777-7777-4777-8777-777777777777',
        status: AcademicImportOperationStatus.QUEUED,
      }),
      markOperationProcessing: async () => {
        throw new Error('Not expected in queued acceptance test');
      },
      updateOperationProgress: async () => {
        throw new Error('Not expected in queued acceptance test');
      },
      completeOperation: async () => {
        throw new Error('Not expected in queued acceptance test');
      },
    };

    const importExecutorMock: ImportJobExecutorPort = {
      execute: async () => ({
        outcome: ImportExecutionOutcome.SUCCEEDED,
        resultRefs: [],
        warnings: [],
        missingFields: [],
      }),
    };

    const moduleRef = await Test.createTestingModule({
      controllers: [SyncacademiaController, SyncnotesController],
      providers: [
        PlatformDelegatedTokenVerifierService,
        LocalActorContextAdapter,
        PlatformActorContextAdapter,
        ActorContextGuard,
        PdfValidationConfig,
        PdfValidationService,
        ImportOperationRunnerService,
        SyncacademiaService,
        { provide: ACTOR_CONTEXT_PORT, useExisting: PlatformActorContextAdapter },
        { provide: DOCUMENT_STORAGE_PORT, useValue: syncacademiaStorageMock },
        {
          provide: SCHEDULE_IMPORT_REPOSITORY_PORT,
          useValue: syncacademiaRepoMock,
        },
        { provide: IMPORT_JOB_EXECUTOR_PORT, useValue: importExecutorMock },
        { provide: SyncnotesPrismaService, useValue: syncnotesPrismaMock },
        { provide: SyncnotesImportWorker, useValue: { enqueue: () => undefined } },
        MaterialAccessRepository,
        MaterialAccessService,
        MaterialPermissionsRepository,
        MaterialPermissionsService,
        SyncnotesService,
      ],
    }).compile();

    app = moduleRef.createNestApplication();
    await app.init();
  });

  afterAll(async () => {
    await app.close();
    if (originalMode === undefined) {
      delete process.env[DelegatedAuthEnv.G1_AUTH_MODE];
    } else {
      process.env[DelegatedAuthEnv.G1_AUTH_MODE] = originalMode;
    }
    if (originalSecret === undefined) {
      delete process.env[DelegatedAuthEnv.AURA_DELEGATED_TOKEN_SECRET];
    } else {
      process.env[DelegatedAuthEnv.AURA_DELEGATED_TOKEN_SECRET] =
        originalSecret;
    }
    if (originalIssuer === undefined) {
      delete process.env[DelegatedAuthEnv.AURA_DELEGATED_TOKEN_ISSUER];
    } else {
      process.env[DelegatedAuthEnv.AURA_DELEGATED_TOKEN_ISSUER] =
        originalIssuer;
    }
  });

  describe('SyncNotes integrated verification', () => {
    it('should provision one owner and accept import when a new verified subject retries', async () => {
      const subject = randomUUID();
      const token = mintDelegatedJwt({
        sub: subject,
        aud: DelegatedAudience.SYNCNOTES,
        scope: DelegatedScope.SYNCNOTES_WRITE,
      });
      const importBody = {
        documentId: 'doc-new-student-001',
        ownerId: subject,
        subjectId: 'subject-calculo-1',
        periodId: 'period-2026-1',
        purpose: 'study',
        fileName: 'notes.pdf',
        fileSize: 4096,
        mediaType: MimeType.APPLICATION_PDF,
        extension: '.pdf',
      };

      await request(app.getHttpServer())
        .post('/api/v1/syncnotes/materials/import')
        .set(HttpHeader.AUTHORIZATION, `Bearer ${token}`)
        .send(importBody)
        .expect(202);
      const owner = delegatedOwners.get(subject);
      expect(owner?.externalId).toBe(subject);

      await request(app.getHttpServer())
        .post('/api/v1/syncnotes/materials/import')
        .set(HttpHeader.AUTHORIZATION, `Bearer ${token}`)
        .send(importBody)
        .expect(202);
      expect(delegatedOwners.get(subject)).toBe(owner);
    });

    it('should not provision when token, scope or claimed owner is invalid', async () => {
      const subject = randomUUID();
      const readToken = mintDelegatedJwt({
        sub: subject,
        aud: DelegatedAudience.SYNCNOTES,
        scope: DelegatedScope.SYNCNOTES_READ,
      });
      const invalidToken = mintDelegatedJwt({
        sub: subject,
        aud: DelegatedAudience.SYNCNOTES,
        scope: DelegatedScope.SYNCNOTES_WRITE,
        secret: WRONG_SECRET,
      });
      const writeToken = mintDelegatedJwt({
        sub: subject,
        aud: DelegatedAudience.SYNCNOTES,
        scope: DelegatedScope.SYNCNOTES_WRITE,
      });
      const importBody = {
        documentId: 'doc-new-student-002',
        ownerId: STUDENT_A.externalId,
        subjectId: 'subject-calculo-1',
        periodId: 'period-2026-1',
        purpose: 'study',
        fileName: 'notes.pdf',
        fileSize: 4096,
        mediaType: MimeType.APPLICATION_PDF,
        extension: '.pdf',
      };

      await request(app.getHttpServer())
        .post('/api/v1/syncnotes/materials/import')
        .set(HttpHeader.AUTHORIZATION, `Bearer ${invalidToken}`)
        .send(importBody)
        .expect(401);
      await request(app.getHttpServer())
        .post('/api/v1/syncnotes/materials/import')
        .set(HttpHeader.AUTHORIZATION, `Bearer ${readToken}`)
        .send(importBody)
        .expect(403);
      await request(app.getHttpServer())
        .post('/api/v1/syncnotes/materials/import')
        .set(HttpHeader.AUTHORIZATION, `Bearer ${writeToken}`)
        .send(importBody)
        .expect(403);
      expect(delegatedOwners.has(subject)).toBe(false);
    });

    it('should keep a newly provisioned student away from another owner material', async () => {
      const subject = randomUUID();
      const token = mintDelegatedJwt({
        sub: subject,
        aud: DelegatedAudience.SYNCNOTES,
        scope: DelegatedScope.SYNCNOTES_READ,
      });

      await request(app.getHttpServer())
        .get('/api/v1/syncnotes/materials')
        .set(HttpHeader.AUTHORIZATION, `Bearer ${token}`)
        .expect(200)
        .expect((response) => {
          expect(response.body.data.items).toHaveLength(0);
        });
      await request(app.getHttpServer())
        .get(`/api/v1/syncnotes/materials/${MATERIAL_A_ID}`)
        .set(HttpHeader.AUTHORIZATION, `Bearer ${token}`)
        .expect(403);
      expect(delegatedOwners.has(subject)).toBe(true);
    });

    it('should identify Student A from Bearer JWT without x-owner-id when authorizing their materials', async () => {
      const tokenA = mintDelegatedJwt({
        sub: STUDENT_A.externalId,
        aud: DelegatedAudience.SYNCNOTES,
        scope: DelegatedScope.SYNCNOTES_READ,
      });

      const listRes = await request(app.getHttpServer())
        .get('/api/v1/syncnotes/materials')
        .set(HttpHeader.AUTHORIZATION, `Bearer ${tokenA}`)
        .expect(200);

      expect(listRes.body.data.items).toHaveLength(1);
      expect(listRes.body.data.items[0].materialId).toBe(MATERIAL_A_ID);

      const detailRes = await request(app.getHttpServer())
        .get(`/api/v1/syncnotes/materials/${MATERIAL_A_ID}`)
        .set(HttpHeader.AUTHORIZATION, `Bearer ${tokenA}`)
        .expect(200);

      expect(detailRes.body.data.materialId).toBe(MATERIAL_A_ID);
    });

    it('should reject x-owner-id alone with 401 when running in integrated mode', async () => {
      const res = await request(app.getHttpServer())
        .get('/api/v1/syncnotes/materials')
        .set(SyncnotesHeader.OWNER_ID, STUDENT_A.externalId)
        .expect(401);

      expect(res.body.code).toBe(SyncnotesErrorCode.AUTHENTICATION_REQUIRED);
    });

    it('should reject missing, synthetic, expired, badly signed, and wrong-audience tokens with 401 when verifying', async () => {
      await request(app.getHttpServer())
        .get('/api/v1/syncnotes/materials')
        .expect(401);

      await request(app.getHttpServer())
        .get('/api/v1/syncnotes/materials')
        .set(HttpHeader.AUTHORIZATION, SYNTHETIC_LOCAL_TOKEN)
        .expect(401);

      const expired = mintDelegatedJwt({
        sub: STUDENT_A.externalId,
        aud: DelegatedAudience.SYNCNOTES,
        scope: DelegatedScope.SYNCNOTES_READ,
        expOffsetSeconds: -60,
      });
      await request(app.getHttpServer())
        .get('/api/v1/syncnotes/materials')
        .set(HttpHeader.AUTHORIZATION, `Bearer ${expired}`)
        .expect(401);

      const badSig = mintDelegatedJwt({
        sub: STUDENT_A.externalId,
        aud: DelegatedAudience.SYNCNOTES,
        scope: DelegatedScope.SYNCNOTES_READ,
        secret: WRONG_SECRET,
      });
      await request(app.getHttpServer())
        .get('/api/v1/syncnotes/materials')
        .set(HttpHeader.AUTHORIZATION, `Bearer ${badSig}`)
        .expect(401);

      const wrongAud = mintDelegatedJwt({
        sub: STUDENT_A.externalId,
        aud: DelegatedAudience.SYNCACADEMIA,
        scope: DelegatedScope.SYNCNOTES_READ,
      });
      await request(app.getHttpServer())
        .get('/api/v1/syncnotes/materials')
        .set(HttpHeader.AUTHORIZATION, `Bearer ${wrongAud}`)
        .expect(401);
    });

    it('should reject Student B on Student A material and mismatched x-owner-id with 403 when isolated', async () => {
      const tokenB = mintDelegatedJwt({
        sub: STUDENT_B.externalId,
        aud: DelegatedAudience.SYNCNOTES,
        scope: DelegatedScope.SYNCNOTES_READ,
      });

      await request(app.getHttpServer())
        .get(`/api/v1/syncnotes/materials/${MATERIAL_A_ID}`)
        .set(HttpHeader.AUTHORIZATION, `Bearer ${tokenB}`)
        .expect(403);

      const tokenA = mintDelegatedJwt({
        sub: STUDENT_A.externalId,
        aud: DelegatedAudience.SYNCNOTES,
        scope: DelegatedScope.SYNCNOTES_READ,
      });

      await request(app.getHttpServer())
        .get('/api/v1/syncnotes/materials')
        .set(HttpHeader.AUTHORIZATION, `Bearer ${tokenA}`)
        .set(SyncnotesHeader.OWNER_ID, STUDENT_B.externalId)
        .expect(403);
    });

    it('should enforce syncnotes:write scope on import and retirement when token only has read scope', async () => {
      const readOnlyTokenA = mintDelegatedJwt({
        sub: STUDENT_A.externalId,
        aud: DelegatedAudience.SYNCNOTES,
        scope: DelegatedScope.SYNCNOTES_READ,
      });
      const writeTokenA = mintDelegatedJwt({
        sub: STUDENT_A.externalId,
        aud: DelegatedAudience.SYNCNOTES,
        scope: DelegatedScope.SYNCNOTES_WRITE,
      });

      const importBody = {
        documentId: 'doc-notes-student-a-001',
        ownerId: STUDENT_A.externalId,
        subjectId: '44444444-4444-4444-8444-444444444444',
        periodId: '55555555-5555-4555-8555-555555555555',
        purpose: 'study',
        fileName: 'apuntes-a.pdf',
        fileSize: 4096,
        mediaType: MimeType.APPLICATION_PDF,
        extension: '.pdf',
      };

      await request(app.getHttpServer())
        .post('/api/v1/syncnotes/materials/import')
        .set(HttpHeader.AUTHORIZATION, `Bearer ${readOnlyTokenA}`)
        .send(importBody)
        .expect(403);

      await request(app.getHttpServer())
        .delete(`/api/v1/syncnotes/materials/${MATERIAL_A_ID}?expectedVersion=1`)
        .set(HttpHeader.AUTHORIZATION, `Bearer ${readOnlyTokenA}`)
        .expect(403);

      await request(app.getHttpServer())
        .post('/api/v1/syncnotes/materials/import')
        .set(HttpHeader.AUTHORIZATION, `Bearer ${writeTokenA}`)
        .send({ ...importBody, ownerId: STUDENT_B.externalId })
        .expect(403);

      await request(app.getHttpServer())
        .post('/api/v1/syncnotes/materials/import')
        .set(HttpHeader.AUTHORIZATION, `Bearer ${writeTokenA}`)
        .send(importBody)
        .expect(202);
    });
  });

  describe('SyncAcademia integrated verification', () => {
    const validBody = {
      documentId: DOC_A_ID,
      periodId: '2026-25',
      purpose: ScheduleImportPurpose.ACADEMIC_SCHEDULE_IMPORT,
      declaredFormat: MimeType.APPLICATION_PDF,
    };

    it('should accept valid delegated JWT for Student A with 202 and reject Student B on Student A document with 403', async () => {
      const tokenA = mintDelegatedJwt({
        sub: STUDENT_A.externalId,
        aud: DelegatedAudience.SYNCACADEMIA,
        scope: DelegatedScope.SYNCACADEMIA_WRITE,
      });

      await request(app.getHttpServer())
        .post('/api/v1/syncacademia/importaciones/horario')
        .set(HttpHeader.AUTHORIZATION, `Bearer ${tokenA}`)
        .send(validBody)
        .expect(202);

      const tokenB = mintDelegatedJwt({
        sub: STUDENT_B.externalId,
        aud: DelegatedAudience.SYNCACADEMIA,
        scope: DelegatedScope.SYNCACADEMIA_WRITE,
      });

      await request(app.getHttpServer())
        .post('/api/v1/syncacademia/importaciones/horario')
        .set(HttpHeader.AUTHORIZATION, `Bearer ${tokenB}`)
        .send(validBody)
        .expect(403);
    });

    it('should reject x-owner-id alone, synthetic local token, expired, bad-signature, wrong-audience, and insufficient scope when verifying', async () => {
      await request(app.getHttpServer())
        .post('/api/v1/syncacademia/importaciones/horario')
        .set(SyncnotesHeader.OWNER_ID, STUDENT_A.externalId)
        .send(validBody)
        .expect(401);

      await request(app.getHttpServer())
        .post('/api/v1/syncacademia/importaciones/horario')
        .set(HttpHeader.AUTHORIZATION, SYNTHETIC_LOCAL_TOKEN)
        .send(validBody)
        .expect(401);

      const expired = mintDelegatedJwt({
        sub: STUDENT_A.externalId,
        aud: DelegatedAudience.SYNCACADEMIA,
        scope: DelegatedScope.SYNCACADEMIA_WRITE,
        expOffsetSeconds: -60,
      });
      await request(app.getHttpServer())
        .post('/api/v1/syncacademia/importaciones/horario')
        .set(HttpHeader.AUTHORIZATION, `Bearer ${expired}`)
        .send(validBody)
        .expect(401);

      const badSig = mintDelegatedJwt({
        sub: STUDENT_A.externalId,
        aud: DelegatedAudience.SYNCACADEMIA,
        scope: DelegatedScope.SYNCACADEMIA_WRITE,
        secret: WRONG_SECRET,
      });
      await request(app.getHttpServer())
        .post('/api/v1/syncacademia/importaciones/horario')
        .set(HttpHeader.AUTHORIZATION, `Bearer ${badSig}`)
        .send(validBody)
        .expect(401);

      const wrongAud = mintDelegatedJwt({
        sub: STUDENT_A.externalId,
        aud: DelegatedAudience.SYNCNOTES,
        scope: DelegatedScope.SYNCACADEMIA_WRITE,
      });
      await request(app.getHttpServer())
        .post('/api/v1/syncacademia/importaciones/horario')
        .set(HttpHeader.AUTHORIZATION, `Bearer ${wrongAud}`)
        .send(validBody)
        .expect(401);

      const readOnlyToken = mintDelegatedJwt({
        sub: STUDENT_A.externalId,
        aud: DelegatedAudience.SYNCACADEMIA,
        scope: DelegatedScope.SYNCACADEMIA_READ,
      });
      await request(app.getHttpServer())
        .post('/api/v1/syncacademia/importaciones/horario')
        .set(HttpHeader.AUTHORIZATION, `Bearer ${readOnlyToken}`)
        .send(validBody)
        .expect(403);
    });
  });
});
