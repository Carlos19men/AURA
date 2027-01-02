import 'reflect-metadata';
import { HttpStatus, type INestApplication } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import {
  HttpHeader,
  SWAGGER_BEARER_AUTH_NAME,
} from '../common/constants/http.constants.js';
import { PlatformDelegatedTokenVerifierService } from '../common/auth/platform-delegated-token-verifier.service.js';
import { ACTOR_CONTEXT_PORT } from './application/ports/actor-context.port.js';
import { CONFIRMATION_VERIFIER_PORT } from './application/ports/confirmation-verifier.port.js';
import { DOCUMENT_STORAGE_PORT } from './application/ports/document-storage.port.js';
import {
  RESOURCE_CATALOG_REPOSITORY_PORT,
  type ReferenceIdempotencyRecord,
  type ResourceCatalogRepositoryPort,
  type ResourceVersionRecord,
  type UpsertResourcePersistenceInput,
  type UpsertResourcePersistenceResult,
} from './application/ports/resource-catalog-repository.port.js';
import { AcademicReferencesService } from './application/academic-references.service.js';
import { ResourceCatalogService } from './application/resource-catalog.service.js';
import {
  ReferenceKind,
  AcademicResourceKind,
  ResourceValidationScope,
} from './domain/syncacademia.enums.js';
import { LocalActorContextAdapter } from './infrastructure/adapters/local-actor-context.adapter.js';
import { LocalConfirmationVerifierAdapter } from './infrastructure/adapters/local-confirmation-verifier.adapter.js';
import { LocalDocumentStorageAdapter } from './infrastructure/adapters/local-document-storage.adapter.js';
import { ActorContextGuard } from './presentation/guards/actor-context.guard.js';
import { ResourceCatalogController } from './presentation/resource-catalog.controller.js';
import {
  ResourceCatalogErrorDetail,
  ResourceCatalogWarning,
} from './resource-catalog.constants.js';
import { ACADEMIC_TIMEZONE, ErrorCode } from './syncacademia.constants.js';

const ADMIN_AUTH = 'Bearer local-admin-001';
const STUDENT_AUTH = 'Bearer local-student-001';
const VALID_CONFIRMATION_ID = 'conf-sa13-001';
const BASE_PATH = '/api/v1/syncacademia';

class InMemoryResourceCatalogRepository implements ResourceCatalogRepositoryPort {
  private readonly resources = new Map<string, ResourceVersionRecord>();
  private readonly idempotency = new Map<string, ReferenceIdempotencyRecord>();

  clear(): void {
    this.resources.clear();
    this.idempotency.clear();
  }

  findByReferenceId(referenceId: string): Promise<ResourceVersionRecord | null> {
    return Promise.resolve(this.resources.get(referenceId) ?? null);
  }

  findIdempotencyRecord(
    idempotencyKey: string,
  ): Promise<ReferenceIdempotencyRecord | null> {
    const entry = this.idempotency.get(idempotencyKey);
    if (!entry || entry.expiresAt.getTime() <= Date.now()) {
      return Promise.resolve(null);
    }
    return Promise.resolve(entry);
  }

  upsertResourceReference(
    input: UpsertResourcePersistenceInput,
  ): Promise<UpsertResourcePersistenceResult> {
    const existing = this.resources.get(input.referenceId);
    if (input.expectedVersion === 0 && existing) {
      return Promise.resolve({ status: 'conflict' });
    }
    if (input.expectedVersion > 0 && !existing) {
      return Promise.resolve({ status: 'not_found' });
    }
    if (existing && existing.version !== input.expectedVersion) {
      return Promise.resolve({ status: 'conflict' });
    }

    const updatedAt = new Date();
    this.resources.set(input.referenceId, {
      id: existing?.id ?? `uuid-${input.referenceId}`,
      version: input.nextVersion,
    });

    this.idempotency.set(input.idempotencyKey, {
      idempotencyKey: input.idempotencyKey,
      referenceId: input.referenceId,
      actorId: input.reviewedBy,
      requestHash: input.requestHash,
      responseVersion: input.nextVersion,
      responseUpdatedAt: updatedAt,
      expiresAt: input.idempotencyExpiresAt,
    });

    return Promise.resolve({
      status: 'saved',
      version: input.nextVersion,
      updatedAt,
    });
  }
}

function buildResourcePayload(overrides?: {
  resourceId?: string;
  kind?: AcademicResourceKind;
  campus?: string;
  capacity?: number;
  capabilities?: string[];
  validFrom?: string;
  validUntil?: string | null;
  requiresOnSiteConfirmation?: boolean;
  startLocalTime?: string;
  endLocalTime?: string;
  validationScope?: ResourceValidationScope;
  documentId?: string | null;
}) {
  const resourceId = overrides?.resourceId ?? 'lab-001';
  return {
    resourceId,
    kind: overrides?.kind ?? AcademicResourceKind.LABORATORY,
    name: 'Laboratorio de Computación 1',
    campus: overrides?.campus ?? 'Guayana',
    location: 'Edificio de Ingeniería, Piso 2',
    capacity: overrides?.capacity ?? 30,
    capabilities: overrides?.capabilities ?? ['pc-linux', 'proyector'],
    weeklyWindows: [
      {
        dayOfWeek: 1,
        startLocalTime: overrides?.startLocalTime ?? '08:00',
        endLocalTime: overrides?.endLocalTime ?? '16:00',
        timeZone: ACADEMIC_TIMEZONE,
      },
    ],
    conditions: ['Confirmar con el encargado antes de ingresar.'],
    requiresOnSiteConfirmation: overrides?.requiresOnSiteConfirmation ?? true,
    knownExceptions: [],
    source: {
      sourceId: `src-${resourceId}`,
      title: 'Catálogo semilla Laboratorios',
      documentId:
        overrides?.documentId === undefined
          ? 'doc-lab-seed'
          : overrides.documentId,
      version: 1,
      reviewedAt: '2026-12-20T10:00:00.000Z',
      validFrom: overrides?.validFrom ?? '2026-01-01',
      validUntil:
        overrides?.validUntil === undefined
          ? '2027-12-31'
          : overrides.validUntil,
      validationScope:
        overrides?.validationScope ?? ResourceValidationScope.PROJECT_REVIEW,
    },
  };
}

describe('SyncAcademia resource catalog HTTP endpoints (SA-13)', () => {
  let app: INestApplication<App>;
  let repository: InMemoryResourceCatalogRepository;

  beforeAll(async () => {
    repository = new InMemoryResourceCatalogRepository();

    const moduleRef = await Test.createTestingModule({
      controllers: [ResourceCatalogController],
      providers: [
        Reflector,
        ActorContextGuard,
        ResourceCatalogService,
        {
          provide: AcademicReferencesService,
          useValue: {},
        },
        LocalActorContextAdapter,
        LocalConfirmationVerifierAdapter,
        PlatformDelegatedTokenVerifierService,
        LocalDocumentStorageAdapter,
        {
          provide: ACTOR_CONTEXT_PORT,
          useExisting: LocalActorContextAdapter,
        },
        {
          provide: CONFIRMATION_VERIFIER_PORT,
          useExisting: LocalConfirmationVerifierAdapter,
        },
        {
          provide: DOCUMENT_STORAGE_PORT,
          useExisting: LocalDocumentStorageAdapter,
        },
        {
          provide: RESOURCE_CATALOG_REPOSITORY_PORT,
          useValue: repository,
        },
      ],
    }).compile();

    app = moduleRef.createNestApplication();
    await app.init();
  });

  beforeEach(() => {
    repository.clear();
  });

  afterAll(async () => {
    await app.close();
  });

  it('should create and update a resource reference when called by an authorized admin', async () => {
    const createResponse = await request(app.getHttpServer())
      .put(`${BASE_PATH}/referencias/lab-001`)
      .set(HttpHeader.AUTHORIZATION, ADMIN_AUTH)
      .set(HttpHeader.IDEMPOTENCY_KEY, 'idem-sa13-create-1')
      .set(HttpHeader.CONFIRMATION_ID, VALID_CONFIRMATION_ID)
      .send({
        expectedVersion: 0,
        kind: ReferenceKind.RESOURCE,
        record: buildResourcePayload(),
      })
      .expect(HttpStatus.OK);

    expect(createResponse.body.data).toMatchObject({
      referenceId: 'lab-001',
      kind: ReferenceKind.RESOURCE,
      version: 1,
    });
    expect(createResponse.body.meta.warnings).toContain(
      ResourceCatalogWarning.EXTRAORDINARY_ACTIVITIES,
    );

    const updateResponse = await request(app.getHttpServer())
      .put(`${BASE_PATH}/referencias/lab-001`)
      .set(HttpHeader.AUTHORIZATION, ADMIN_AUTH)
      .set(HttpHeader.IDEMPOTENCY_KEY, 'idem-sa13-update-2')
      .set(HttpHeader.CONFIRMATION_ID, VALID_CONFIRMATION_ID)
      .send({
        expectedVersion: 1,
        kind: ReferenceKind.RESOURCE,
        record: buildResourcePayload({ capacity: 35 }),
      })
      .expect(HttpStatus.OK);

    expect(updateResponse.body.data.version).toBe(2);
  });

  it('should reject unauthorized or non-admin requests when updating references', async () => {
    await request(app.getHttpServer())
      .put(`${BASE_PATH}/referencias/lab-001`)
      .set(HttpHeader.IDEMPOTENCY_KEY, 'idem-no-auth')
      .set(HttpHeader.CONFIRMATION_ID, VALID_CONFIRMATION_ID)
      .send({
        expectedVersion: 0,
        kind: ReferenceKind.RESOURCE,
        record: buildResourcePayload(),
      })
      .expect(HttpStatus.UNAUTHORIZED);

    const forbidden = await request(app.getHttpServer())
      .put(`${BASE_PATH}/referencias/lab-001`)
      .set(HttpHeader.AUTHORIZATION, STUDENT_AUTH)
      .set(HttpHeader.IDEMPOTENCY_KEY, 'idem-student')
      .set(HttpHeader.CONFIRMATION_ID, VALID_CONFIRMATION_ID)
      .send({
        expectedVersion: 0,
        kind: ReferenceKind.RESOURCE,
        record: buildResourcePayload(),
      })
      .expect(HttpStatus.FORBIDDEN);

    expect(forbidden.body.code).toBe(ErrorCode.ACCESS_DENIED);
  });

  it('should reject missing Idempotency-Key or unverifiable X-Confirmation-Id', async () => {
    const missingIdem = await request(app.getHttpServer())
      .put(`${BASE_PATH}/referencias/lab-001`)
      .set(HttpHeader.AUTHORIZATION, ADMIN_AUTH)
      .set(HttpHeader.CONFIRMATION_ID, VALID_CONFIRMATION_ID)
      .send({
        expectedVersion: 0,
        kind: ReferenceKind.RESOURCE,
        record: buildResourcePayload(),
      })
      .expect(HttpStatus.BAD_REQUEST);

    expect(missingIdem.body.detail).toBe(
      ResourceCatalogErrorDetail.MISSING_IDEMPOTENCY_KEY,
    );

    const invalidConfirm = await request(app.getHttpServer())
      .put(`${BASE_PATH}/referencias/lab-001`)
      .set(HttpHeader.AUTHORIZATION, ADMIN_AUTH)
      .set(HttpHeader.IDEMPOTENCY_KEY, 'idem-bad-conf')
      .set(HttpHeader.CONFIRMATION_ID, 'invalid-token')
      .send({
        expectedVersion: 0,
        kind: ReferenceKind.RESOURCE,
        record: buildResourcePayload(),
      })
      .expect(HttpStatus.FORBIDDEN);

    expect(invalidConfirm.body.detail).toBe(
      ResourceCatalogErrorDetail.INVALID_CONFIRMATION_ID,
    );
  });

  it('should replay identical idempotent writes and reject conflicts on payload or version mismatch', async () => {
    const body = {
      expectedVersion: 0,
      kind: ReferenceKind.RESOURCE,
      record: buildResourcePayload(),
    };

    const first = await request(app.getHttpServer())
      .put(`${BASE_PATH}/referencias/lab-001`)
      .set(HttpHeader.AUTHORIZATION, ADMIN_AUTH)
      .set(HttpHeader.IDEMPOTENCY_KEY, 'idem-replay')
      .set(HttpHeader.CONFIRMATION_ID, VALID_CONFIRMATION_ID)
      .send(body)
      .expect(HttpStatus.OK);

    const replay = await request(app.getHttpServer())
      .put(`${BASE_PATH}/referencias/lab-001`)
      .set(HttpHeader.AUTHORIZATION, ADMIN_AUTH)
      .set(HttpHeader.IDEMPOTENCY_KEY, 'idem-replay')
      .set(HttpHeader.CONFIRMATION_ID, VALID_CONFIRMATION_ID)
      .send(body)
      .expect(HttpStatus.OK);

    expect(replay.body.data.version).toBe(first.body.data.version);
    expect(replay.body.data.updatedAt).toBe(first.body.data.updatedAt);

    await request(app.getHttpServer())
      .put(`${BASE_PATH}/referencias/lab-001`)
      .set(HttpHeader.AUTHORIZATION, ADMIN_AUTH)
      .set(HttpHeader.IDEMPOTENCY_KEY, 'idem-replay')
      .set(HttpHeader.CONFIRMATION_ID, VALID_CONFIRMATION_ID)
      .send({
        expectedVersion: 0,
        kind: ReferenceKind.RESOURCE,
        record: buildResourcePayload({ capacity: 99 }),
      })
      .expect(HttpStatus.CONFLICT);

    await request(app.getHttpServer())
      .put(`${BASE_PATH}/referencias/lab-001`)
      .set(HttpHeader.AUTHORIZATION, ADMIN_AUTH)
      .set(HttpHeader.IDEMPOTENCY_KEY, 'idem-stale-ver')
      .set(HttpHeader.CONFIRMATION_ID, VALID_CONFIRMATION_ID)
      .send({
        expectedVersion: 5,
        kind: ReferenceKind.RESOURCE,
        record: buildResourcePayload({ capacity: 40 }),
      })
      .expect(HttpStatus.CONFLICT);
  });

  it('should reject invalid domain values and out-of-scope reservation fields', async () => {
    await request(app.getHttpServer())
      .put(`${BASE_PATH}/referencias/lab-001`)
      .set(HttpHeader.AUTHORIZATION, ADMIN_AUTH)
      .set(HttpHeader.IDEMPOTENCY_KEY, 'idem-out-of-scope')
      .set(HttpHeader.CONFIRMATION_ID, VALID_CONFIRMATION_ID)
      .send({
        expectedVersion: 0,
        kind: ReferenceKind.RESOURCE,
        record: {
          ...buildResourcePayload(),
          currentOccupancy: 10,
        },
      })
      .expect(HttpStatus.BAD_REQUEST);

    await request(app.getHttpServer())
      .put(`${BASE_PATH}/referencias/lab-001`)
      .set(HttpHeader.AUTHORIZATION, ADMIN_AUTH)
      .set(HttpHeader.IDEMPOTENCY_KEY, 'idem-no-confirm-flag')
      .set(HttpHeader.CONFIRMATION_ID, VALID_CONFIRMATION_ID)
      .send({
        expectedVersion: 0,
        kind: ReferenceKind.RESOURCE,
        record: buildResourcePayload({ requiresOnSiteConfirmation: false }),
      })
      .expect(HttpStatus.UNPROCESSABLE_ENTITY);

    await request(app.getHttpServer())
      .put(`${BASE_PATH}/referencias/lab-001`)
      .set(HttpHeader.AUTHORIZATION, ADMIN_AUTH)
      .set(HttpHeader.IDEMPOTENCY_KEY, 'idem-bad-dates')
      .set(HttpHeader.CONFIRMATION_ID, VALID_CONFIRMATION_ID)
      .send({
        expectedVersion: 0,
        kind: ReferenceKind.RESOURCE,
        record: buildResourcePayload({
          validFrom: '2027-01-01',
          validUntil: '2026-01-01',
        }),
      })
      .expect(HttpStatus.UNPROCESSABLE_ENTITY);

    await request(app.getHttpServer())
      .put(`${BASE_PATH}/referencias/lab-001`)
      .set(HttpHeader.AUTHORIZATION, ADMIN_AUTH)
      .set(HttpHeader.IDEMPOTENCY_KEY, 'idem-unverified-doc')
      .set(HttpHeader.CONFIRMATION_ID, VALID_CONFIRMATION_ID)
      .send({
        expectedVersion: 0,
        kind: ReferenceKind.RESOURCE,
        record: buildResourcePayload({
          validationScope: ResourceValidationScope.INSTITUTIONAL_DOCUMENT,
          documentId: 'missing-doc-999',
        }),
      })
      .expect(HttpStatus.UNPROCESSABLE_ENTITY);
  });

  it('should document resource catalog routes and error responses in Swagger', () => {
    const config = new DocumentBuilder()
      .setTitle('Grupo 1 API')
      .setVersion('0.0.1')
      .addBearerAuth({ type: 'http', scheme: 'bearer' }, SWAGGER_BEARER_AUTH_NAME)
      .build();
    const document = SwaggerModule.createDocument(app, config);

    const upsertOp =
      document.paths[`${BASE_PATH}/referencias/{referenceId}`]?.put;

    expect(upsertOp).toBeDefined();
    expect(upsertOp?.responses?.['200']).toBeDefined();
    expect(upsertOp?.responses?.['403']).toBeDefined();
    expect(upsertOp?.responses?.['409']).toBeDefined();
    expect(upsertOp?.responses?.['422']).toBeDefined();
  });
});
