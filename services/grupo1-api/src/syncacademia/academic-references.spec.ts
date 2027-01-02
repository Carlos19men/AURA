import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { INestApplication } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { PlatformDelegatedTokenVerifierService } from '../common/auth/platform-delegated-token-verifier.service.js';
import { ChatApiConfirmationVerifierAdapter } from '../common/confirmation/chat-api-confirmation-verifier.adapter.js';
import { computeConfirmationParametersHash } from '../common/confirmation/confirmation-parameters.hash.js';
import { CONFIRMATION_PARAMETERS_VERSION_V1 } from '../common/confirmation/confirmation.constants.js';
import { ResponseCompleteness } from '../common/constants/http.constants.js';
import {
  AcademicReferenceWarning,
  ReferenceMissingField,
} from './academic-reference.constants.js';
import { AcademicReferencesService } from './application/academic-references.service.js';
import {
  ACADEMIC_REFERENCE_REPOSITORY_PORT,
  AcademicReferenceWriteStatus,
  type AcademicReferenceRepositoryPort,
  type AcademicReferenceVersionRecord,
  type UpsertAcademicDatePersistenceInput,
  type UpsertAcademicReferencePersistenceResult,
  type UpsertEvaluationPersistenceInput,
} from './application/ports/academic-reference-repository.port.js';
import { ACTOR_CONTEXT_PORT } from './application/ports/actor-context.port.js';
import {
  CONFIRMATION_VERIFIER_PORT,
  type ConfirmationVerificationResult,
  type VerifyConfirmationParams,
} from './application/ports/confirmation-verifier.port.js';
import {
  DOCUMENT_STORAGE_PORT,
  type DocumentStoragePort,
} from './application/ports/document-storage.port.js';
import type { ReferenceIdempotencyRecord } from './application/ports/resource-catalog-repository.port.js';
import { ResourceCatalogService } from './application/resource-catalog.service.js';
import {
  AcademicEvaluationState,
  AuthContextMode,
  ReferenceKind,
  ResourceValidationScope,
} from './domain/syncacademia.enums.js';
import { LocalActorContextAdapter } from './infrastructure/adapters/local-actor-context.adapter.js';
import { LocalConfirmationVerifierAdapter } from './infrastructure/adapters/local-confirmation-verifier.adapter.js';
import { SyncacademiaConfirmationVerifierAdapter } from './infrastructure/adapters/syncacademia-confirmation-verifier.adapter.js';
import { ActorContextGuard } from './presentation/guards/actor-context.guard.js';
import { ResourceCatalogController } from './presentation/resource-catalog.controller.js';
import { ResourceCatalogOperationId } from './resource-catalog.constants.js';
import { ErrorCode } from './syncacademia.constants.js';

const REFERENCES_PATH = '/api/v1/syncacademia/referencias';
const ADMIN_TOKEN = 'Bearer local-admin-001';
const STUDENT_TOKEN = 'Bearer local-student-001';
const EVAL_ID = 'eval-sa11-unit-01';
const DATE_ID = 'date-sa11-unit-01';
const VALID_DOC_ID = 'doc-sa11-verified-01';

class InMemoryAcademicReferenceRepository
  implements AcademicReferenceRepositoryPort
{
  readonly evaluations = new Map<string, UpsertEvaluationPersistenceInput>();
  readonly dates = new Map<string, UpsertAcademicDatePersistenceInput>();
  readonly idempotency = new Map<string, ReferenceIdempotencyRecord>();

  clear(): void {
    this.evaluations.clear();
    this.dates.clear();
    this.idempotency.clear();
  }

  findEvaluationByReferenceId(
    referenceId: string,
  ): Promise<AcademicReferenceVersionRecord | null> {
    const row = this.evaluations.get(referenceId);
    return Promise.resolve(row ? { id: referenceId, version: row.nextVersion } : null);
  }

  findAcademicDateByReferenceId(
    referenceId: string,
  ): Promise<AcademicReferenceVersionRecord | null> {
    const row = this.dates.get(referenceId);
    return Promise.resolve(row ? { id: referenceId, version: row.nextVersion } : null);
  }

  findIdempotencyRecord(
    idempotencyKey: string,
  ): Promise<ReferenceIdempotencyRecord | null> {
    const row = this.idempotency.get(idempotencyKey);
    if (!row || row.expiresAt.getTime() <= Date.now()) {
      return Promise.resolve(null);
    }
    return Promise.resolve(row);
  }

  upsertEvaluationReference(
    input: UpsertEvaluationPersistenceInput,
  ): Promise<UpsertAcademicReferencePersistenceResult> {
    const current = this.evaluations.get(input.referenceId);
    if (input.expectedVersion === 0 && current) {
      return Promise.resolve({ status: AcademicReferenceWriteStatus.CONFLICT });
    }
    if (input.expectedVersion > 0 && !current) {
      return Promise.resolve({ status: AcademicReferenceWriteStatus.NOT_FOUND });
    }
    if (current && current.nextVersion !== input.expectedVersion) {
      return Promise.resolve({ status: AcademicReferenceWriteStatus.CONFLICT });
    }

    const updatedAt = new Date('2026-12-30T18:00:00.000Z');
    this.evaluations.set(input.referenceId, input);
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
      status: AcademicReferenceWriteStatus.SAVED,
      version: input.nextVersion,
      updatedAt,
    });
  }

  upsertAcademicDateReference(
    input: UpsertAcademicDatePersistenceInput,
  ): Promise<UpsertAcademicReferencePersistenceResult> {
    const current = this.dates.get(input.referenceId);
    if (input.expectedVersion === 0 && current) {
      return Promise.resolve({ status: AcademicReferenceWriteStatus.CONFLICT });
    }
    if (input.expectedVersion > 0 && !current) {
      return Promise.resolve({ status: AcademicReferenceWriteStatus.NOT_FOUND });
    }
    if (current && current.nextVersion !== input.expectedVersion) {
      return Promise.resolve({ status: AcademicReferenceWriteStatus.CONFLICT });
    }

    const updatedAt = new Date('2026-12-30T18:00:00.000Z');
    this.dates.set(input.referenceId, input);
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
      status: AcademicReferenceWriteStatus.SAVED,
      version: input.nextVersion,
      updatedAt,
    });
  }
}

function buildEvaluationPayload(overrides: {
  expectedVersion?: number;
  title?: string;
  version?: number;
  weightPercent?: number | null;
  documentId?: string | null;
  validUntil?: string | null;
  validationScope?: ResourceValidationScope;
} = {}) {
  const expectedVersion = overrides.expectedVersion ?? 0;
  return {
    expectedVersion,
    kind: ReferenceKind.EVALUATION,
    record: {
      evaluationId: EVAL_ID,
      subjectId: 'subj-101',
      courseOfferingId: 'off-101-a',
      periodId: '2026-2',
      title: overrides.title ?? 'Parcial 1',
      dueAt: '2026-11-15T14:00:00.000Z',
      kind: 'exam',
      weightPercent:
        overrides.weightPercent !== undefined ? overrides.weightPercent : 25,
      state: AcademicEvaluationState.SCHEDULED,
      version: overrides.version ?? expectedVersion + 1,
      source: {
        sourceId: 'src-eval-01',
        title: 'Plan de evaluación oficial',
        documentId:
          overrides.documentId !== undefined ? overrides.documentId : VALID_DOC_ID,
        version: 1,
        reviewedAt: '2020-01-01T00:00:00.000Z',
        validFrom: '2026-09-01',
        validUntil:
          overrides.validUntil !== undefined ? overrides.validUntil : '2027-02-28',
        validationScope:
          overrides.validationScope ??
          ResourceValidationScope.INSTITUTIONAL_DOCUMENT,
      },
    },
  };
}

function buildAcademicDatePayload(overrides: {
  expectedVersion?: number;
  title?: string;
  nonTeaching?: boolean;
  documentId?: string | null;
  validUntil?: string | null;
  validationScope?: ResourceValidationScope;
} = {}) {
  return {
    expectedVersion: overrides.expectedVersion ?? 0,
    kind: ReferenceKind.ACADEMIC_DATE,
    record: {
      academicDateId: DATE_ID,
      title: overrides.title ?? 'Asueto institucional',
      startAt: '2026-12-24T00:00:00.000Z',
      endAt: '2026-12-25T23:59:59.000Z',
      campus: 'Guayana',
      nonTeaching: overrides.nonTeaching ?? true,
      source: {
        sourceId: 'src-date-01',
        title: 'Calendario académico',
        documentId:
          overrides.documentId !== undefined ? overrides.documentId : VALID_DOC_ID,
        version: 1,
        reviewedAt: '2020-01-01T00:00:00.000Z',
        validFrom: '2026-09-01',
        validUntil:
          overrides.validUntil !== undefined ? overrides.validUntil : '2027-02-28',
        validationScope:
          overrides.validationScope ??
          ResourceValidationScope.INSTITUTIONAL_DOCUMENT,
      },
    },
  };
}

describe('SyncAcademia evaluations and academic dates (SA-11)', () => {
  let app: INestApplication<App>;
  let repository: InMemoryAcademicReferenceRepository;
  let documentStorage: DocumentStoragePort;

  beforeAll(async () => {
    repository = new InMemoryAcademicReferenceRepository();
    documentStorage = {
      getDocumentDescriptor: (documentId: string) =>
        Promise.resolve(
          documentId === VALID_DOC_ID
            ? ({ documentId } as Awaited<
                ReturnType<DocumentStoragePort['getDocumentDescriptor']>
              >)
            : null,
        ),
      readDocumentContent: () => Promise.resolve(null),
    };

    const moduleRef = await Test.createTestingModule({
      controllers: [ResourceCatalogController],
      providers: [
        Reflector,
        ActorContextGuard,
        AcademicReferencesService,
        { provide: ResourceCatalogService, useValue: {} },
        LocalActorContextAdapter,
        LocalConfirmationVerifierAdapter,
        PlatformDelegatedTokenVerifierService,
        { provide: DOCUMENT_STORAGE_PORT, useValue: documentStorage },
        { provide: ACTOR_CONTEXT_PORT, useExisting: LocalActorContextAdapter },
        {
          provide: CONFIRMATION_VERIFIER_PORT,
          useExisting: LocalConfirmationVerifierAdapter,
        },
        {
          provide: ACADEMIC_REFERENCE_REPOSITORY_PORT,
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

  it('creates and updates an evaluation and an academic date with admin permission and version control', async () => {
    const createEval = await request(app.getHttpServer())
      .put(`${REFERENCES_PATH}/${EVAL_ID}`)
      .set('Authorization', ADMIN_TOKEN)
      .set('Idempotency-Key', 'sa11-eval-v1')
      .set('X-Confirmation-Id', 'conf-sa11-eval-v1')
      .send(buildEvaluationPayload())
      .expect(200);

    expect(createEval.body.data).toMatchObject({
      referenceId: EVAL_ID,
      kind: ReferenceKind.EVALUATION,
      version: 1,
    });
    expect(createEval.body.meta.completeness).toBe(ResponseCompleteness.COMPLETE);
    expect(createEval.body.meta.missingFields).toEqual([]);

    // Client-supplied reviewedAt must be ignored in favor of server clock + actor
    const storedEval = repository.evaluations.get(EVAL_ID);
    expect(storedEval?.reviewedBy).toBe('fixture-admin-001');
    expect(storedEval?.reviewedAt.getUTCFullYear()).toBeGreaterThanOrEqual(2026);

    const updateEval = await request(app.getHttpServer())
      .put(`${REFERENCES_PATH}/${EVAL_ID}`)
      .set('Authorization', ADMIN_TOKEN)
      .set('Idempotency-Key', 'sa11-eval-v2')
      .set('X-Confirmation-Id', 'conf-sa11-eval-v2')
      .send(
        buildEvaluationPayload({
          expectedVersion: 1,
          title: 'Parcial 1 (reprogramado)',
        }),
      )
      .expect(200);

    expect(updateEval.body.data.version).toBe(2);
    expect(repository.evaluations.get(EVAL_ID)?.title).toBe(
      'Parcial 1 (reprogramado)',
    );

    const createDate = await request(app.getHttpServer())
      .put(`${REFERENCES_PATH}/${DATE_ID}`)
      .set('Authorization', ADMIN_TOKEN)
      .set('Idempotency-Key', 'sa11-date-v1')
      .set('X-Confirmation-Id', 'conf-sa11-date-v1')
      .send(buildAcademicDatePayload())
      .expect(200);

    expect(createDate.body.data).toMatchObject({
      referenceId: DATE_ID,
      kind: ReferenceKind.ACADEMIC_DATE,
      version: 1,
    });

    const updateDate = await request(app.getHttpServer())
      .put(`${REFERENCES_PATH}/${DATE_ID}`)
      .set('Authorization', ADMIN_TOKEN)
      .set('Idempotency-Key', 'sa11-date-v2')
      .set('X-Confirmation-Id', 'conf-sa11-date-v2')
      .send(buildAcademicDatePayload({ expectedVersion: 1, nonTeaching: false }))
      .expect(200);

    expect(updateDate.body.data.version).toBe(2);
    expect(repository.dates.get(DATE_ID)?.nonTeaching).toBe(false);
  });

  it('returns 403 for a student and does not modify stored data', async () => {
    const res = await request(app.getHttpServer())
      .put(`${REFERENCES_PATH}/${EVAL_ID}`)
      .set('Authorization', STUDENT_TOKEN)
      .set('Idempotency-Key', 'sa11-student-denied')
      .set('X-Confirmation-Id', 'conf-sa11-student')
      .send(buildEvaluationPayload())
      .expect(403);

    expect(res.body.code).toBe(ErrorCode.ACCESS_DENIED);
    expect(repository.evaluations.size).toBe(0);
  });

  it('returns 409 on stale expectedVersion or duplicate creation without overwriting', async () => {
    await request(app.getHttpServer())
      .put(`${REFERENCES_PATH}/${EVAL_ID}`)
      .set('Authorization', ADMIN_TOKEN)
      .set('Idempotency-Key', 'sa11-conflict-create')
      .set('X-Confirmation-Id', 'conf-sa11-c1')
      .send(buildEvaluationPayload({ title: 'Versión original' }))
      .expect(200);

    await request(app.getHttpServer())
      .put(`${REFERENCES_PATH}/${EVAL_ID}`)
      .set('Authorization', ADMIN_TOKEN)
      .set('Idempotency-Key', 'sa11-conflict-v2')
      .set('X-Confirmation-Id', 'conf-sa11-c2')
      .send(buildEvaluationPayload({ expectedVersion: 1, title: 'Versión 2' }))
      .expect(200);

    const stale = await request(app.getHttpServer())
      .put(`${REFERENCES_PATH}/${EVAL_ID}`)
      .set('Authorization', ADMIN_TOKEN)
      .set('Idempotency-Key', 'sa11-conflict-stale')
      .set('X-Confirmation-Id', 'conf-sa11-c3')
      .send(
        buildEvaluationPayload({
          expectedVersion: 1,
          title: 'Sobrescritura inválida',
        }),
      )
      .expect(409);

    expect(stale.body.code).toBe(ErrorCode.VERSION_OR_IDEMPOTENCY_CONFLICT);
    expect(repository.evaluations.get(EVAL_ID)?.title).toBe('Versión 2');
    expect(repository.evaluations.get(EVAL_ID)?.nextVersion).toBe(2);
  });

  it('preserves missingFields, rejects unbacked institutional_document, and flags manual sources as uncertified', async () => {
    // Claiming institutional_document without documentId -> 422
    const unbacked = await request(app.getHttpServer())
      .put(`${REFERENCES_PATH}/${EVAL_ID}`)
      .set('Authorization', ADMIN_TOKEN)
      .set('Idempotency-Key', 'sa11-unbacked-inst')
      .set('X-Confirmation-Id', 'conf-sa11-unbacked')
      .send(
        buildEvaluationPayload({
          documentId: null,
          validationScope: ResourceValidationScope.INSTITUTIONAL_DOCUMENT,
        }),
      )
      .expect(422);

    expect(unbacked.body.code).toBe(ErrorCode.INVALID_OR_INSUFFICIENT_INPUT);

    // Manual load without backing document -> stored as project_review + warning + missingFields
    const manual = await request(app.getHttpServer())
      .put(`${REFERENCES_PATH}/${EVAL_ID}`)
      .set('Authorization', ADMIN_TOKEN)
      .set('Idempotency-Key', 'sa11-manual-partial')
      .set('X-Confirmation-Id', 'conf-sa11-manual')
      .send(
        buildEvaluationPayload({
          weightPercent: null,
          documentId: null,
          validUntil: null,
          validationScope: ResourceValidationScope.PROJECT_REVIEW,
        }),
      )
      .expect(200);

    expect(manual.body.meta.completeness).toBe(ResponseCompleteness.PARTIAL);
    expect(manual.body.meta.missingFields).toEqual([
      ReferenceMissingField.WEIGHT_PERCENT,
      ReferenceMissingField.SOURCE_DOCUMENT_ID,
      ReferenceMissingField.SOURCE_VALID_UNTIL,
    ]);
    expect(manual.body.meta.warnings).toContain(
      AcademicReferenceWarning.UNVERIFIED_MANUAL_SOURCE,
    );
    expect(repository.evaluations.get(EVAL_ID)?.validationScope).toBe(
      ResourceValidationScope.PROJECT_REVIEW,
    );
  });

  it('rejects missing weightPercent and unknown out-of-scope fields strictly with 400', async () => {
    const payload = buildEvaluationPayload();
    const recordWithoutWeight = {
      ...payload.record,
    } as Record<string, unknown>;
    delete recordWithoutWeight.weightPercent;

    await request(app.getHttpServer())
      .put(`${REFERENCES_PATH}/${EVAL_ID}`)
      .set('Authorization', ADMIN_TOKEN)
      .set('Idempotency-Key', 'sa11-missing-weight')
      .set('X-Confirmation-Id', 'conf-sa11-missing-weight')
      .send({ ...payload, record: recordWithoutWeight })
      .expect(400);

    await request(app.getHttpServer())
      .put(`${REFERENCES_PATH}/${EVAL_ID}`)
      .set('Authorization', ADMIN_TOKEN)
      .set('Idempotency-Key', 'sa11-extra-prop')
      .set('X-Confirmation-Id', 'conf-sa11-extra')
      .send({ ...payload, unexpectedField: true })
      .expect(400);
  });

  it('verifies CHAT-18 confirmations with parametersHash and fails closed in integrated mode', async () => {
    const receivedParams: VerifyConfirmationParams[] = [];
    let nextResult: ConfirmationVerificationResult = {
      verified: true,
      mode: AuthContextMode.PLATFORM_AUTH,
    };

    const fakeTokenVerifier = {
      isIntegratedMode: () => true,
    } as PlatformDelegatedTokenVerifierService;

    const fakeChatVerifier = {
      verifyConfirmation: (params: VerifyConfirmationParams) => {
        receivedParams.push(params);
        return Promise.resolve(nextResult);
      },
    } as unknown as ChatApiConfirmationVerifierAdapter;

    const fakeLocalVerifier = {
      verifyConfirmation: () => {
        throw new Error('Local double must never run in integrated mode');
      },
    } as unknown as LocalConfirmationVerifierAdapter;

    const adapter = new SyncacademiaConfirmationVerifierAdapter(
      fakeTokenVerifier,
      fakeChatVerifier,
      fakeLocalVerifier,
    );

    const localRepo = new InMemoryAcademicReferenceRepository();
    const service = new AcademicReferencesService(
      localRepo,
      adapter,
      documentStorage,
    );
    const payload = buildEvaluationPayload();
    const actor = {
      actorId: '550e8400-e29b-41d4-a716-446655440000',
      scopes: ['syncacademia:admin'],
      authMode: AuthContextMode.PLATFORM_AUTH,
      correlationId: 'corr-sa11-chat18',
    };

    await service.upsertReference(
      EVAL_ID,
      {
        expectedVersion: payload.expectedVersion,
        kind: ReferenceKind.EVALUATION,
        record: payload.record,
      },
      actor,
      {
        requestId: 'req-sa11-chat18',
        idempotencyKey: 'idem-chat18-ok',
        confirmationId: '11111111-1111-4111-8111-111111111111',
      },
    );

    expect(receivedParams).toHaveLength(1);
    expect(receivedParams[0]).toMatchObject({
      confirmationId: '11111111-1111-4111-8111-111111111111',
      actorId: actor.actorId,
      operationId: ResourceCatalogOperationId.UPSERT_REFERENCE,
      parametersVersion: CONFIRMATION_PARAMETERS_VERSION_V1,
      idempotencyKey: 'idem-chat18-ok',
      parametersHash: computeConfirmationParametersHash(
        { referenceId: EVAL_ID, ...payload },
        CONFIRMATION_PARAMETERS_VERSION_V1,
      ),
    });

    // Reject when CHAT-18 fails closed
    nextResult = {
      verified: false,
      mode: AuthContextMode.PLATFORM_AUTH,
      reason: 'CONFIRMATION_NOT_FOUND',
    };

    await expect(
      service.upsertReference(
        EVAL_ID,
        {
          expectedVersion: 1,
          kind: ReferenceKind.EVALUATION,
          record: { ...payload.record, version: 2 },
        },
        actor,
        {
          requestId: 'req-sa11-chat18-fail',
          idempotencyKey: 'idem-chat18-fail',
          confirmationId: '22222222-2222-4222-8222-222222222222',
        },
      ),
    ).rejects.toMatchObject({ status: 403 });
  });

  it('keeps syncacademia_mantener_referencia unexposed to the student agent in OpenAPI', () => {
    const openApiPath = resolve(
      import.meta.dirname,
      '../../../../contracts/grupo1/syncacademia.openapi.json',
    );
    const spec = JSON.parse(readFileSync(openApiPath, 'utf8')) as {
      paths: Record<
        string,
        { put?: { operationId?: string; 'x-agent'?: { exposed?: boolean } } }
      >;
    };
    const operation =
      spec.paths['/api/v1/syncacademia/referencias/{referenceId}']?.put;
    expect(operation?.operationId).toBe(
      ResourceCatalogOperationId.UPSERT_REFERENCE,
    );
    expect(operation?.['x-agent']?.exposed).toBe(false);
  });
});
