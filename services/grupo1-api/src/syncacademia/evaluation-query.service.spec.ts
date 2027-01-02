import type { INestApplication } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { Prisma } from '@prisma/client';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { ResponseCompleteness } from '../common/constants/http.constants.js';
import { EvaluationQueryService } from './application/evaluation-query.service.js';
import { ACTOR_CONTEXT_PORT } from './application/ports/actor-context.port.js';
import {
  EVALUATION_QUERY_REPOSITORY_PORT,
  type EvaluationQueryRepositoryPort,
} from './application/ports/evaluation-query-repository.port.js';
import type { PersistedAcademicEvaluation } from './domain/evaluation-query.types.js';
import {
  AcademicEvaluationState,
  ResourceValidationScope,
} from './domain/syncacademia.enums.js';
import {
  EvaluationMissingField,
  EvaluationWarning,
} from './evaluation-query.constants.js';
import { LocalActorContextAdapter } from './infrastructure/adapters/local-actor-context.adapter.js';
import { PlatformDelegatedTokenVerifierService } from '../common/auth/platform-delegated-token-verifier.service.js';
import { EvaluationQueryController } from './presentation/evaluation-query.controller.js';
import { ActorContextGuard } from './presentation/guards/actor-context.guard.js';
import { ErrorCode } from './syncacademia.constants.js';

const EVALUATIONS_PATH = '/api/v1/syncacademia/evaluaciones';
const STUDENT_TOKEN = 'Bearer local-student-001';
const ADMIN_TOKEN = 'Bearer local-admin-001';

function makeEvaluation(
  overrides: Partial<PersistedAcademicEvaluation> = {},
): PersistedAcademicEvaluation {
  return {
    externalId: 'eval-sa12-unit-01',
    subjectId: 'subj-own',
    courseOfferingId: 'off-own-a',
    periodId: 'period-2026-1',
    title: 'Parcial 1',
    dueAt: new Date('2026-01-15T14:00:00.000Z'),
    kind: 'exam',
    weightPercent: null,
    state: AcademicEvaluationState.SCHEDULED,
    version: 2,
    sourceExternalId: 'src-eval-01',
    sourceTitle: 'Carga manual',
    sourceDocumentId: null,
    sourceVersion: 1,
    validationScope: ResourceValidationScope.PROJECT_REVIEW,
    reviewedAt: new Date('2026-01-10T10:00:00.000Z'),
    validFrom: new Date('2026-01-01T00:00:00.000Z'),
    validUntil: null,
    ...overrides,
  };
}

describe('EvaluationQueryController & Service (SA-12)', () => {
  let app: INestApplication<App>;
  let findEvaluationByExternalId: ReturnType<
    typeof vi.fn<EvaluationQueryRepositoryPort['findEvaluationByExternalId']>
  >;
  let hasConfirmedEnrollment: ReturnType<
    typeof vi.fn<EvaluationQueryRepositoryPort['hasConfirmedEnrollment']>
  >;

  beforeAll(async () => {
    findEvaluationByExternalId = vi.fn();
    hasConfirmedEnrollment = vi.fn();

    const moduleRef = await Test.createTestingModule({
      controllers: [EvaluationQueryController],
      providers: [
        Reflector,
        ActorContextGuard,
        EvaluationQueryService,
        LocalActorContextAdapter,
        PlatformDelegatedTokenVerifierService,
        { provide: ACTOR_CONTEXT_PORT, useExisting: LocalActorContextAdapter },
        {
          provide: EVALUATION_QUERY_REPOSITORY_PORT,
          useValue: {
            findEvaluationByExternalId,
            hasConfirmedEnrollment,
          } satisfies EvaluationQueryRepositoryPort,
        },
      ],
    }).compile();

    app = moduleRef.createNestApplication();
    await app.init();
  });

  beforeEach(() => {
    findEvaluationByExternalId.mockReset();
    hasConfirmedEnrollment.mockReset();
  });

  afterAll(async () => {
    await app.close();
  });

  it('returns evaluation with source, version, missingFields, and uncertified warning for an authorized student', async () => {
    findEvaluationByExternalId.mockResolvedValue(makeEvaluation());
    hasConfirmedEnrollment.mockResolvedValue(true);

    const res = await request(app.getHttpServer())
      .get(`${EVALUATIONS_PATH}/eval-sa12-unit-01`)
      .set('Authorization', STUDENT_TOKEN)
      .expect(200);

    expect(res.body.data).toMatchObject({
      evaluationId: 'eval-sa12-unit-01',
      version: 2,
      weightPercent: null,
      source: {
        sourceId: 'src-eval-01',
        validationScope: ResourceValidationScope.PROJECT_REVIEW,
      },
    });
    expect(res.body.meta.completeness).toBe(ResponseCompleteness.PARTIAL);
    expect(res.body.meta.missingFields).toEqual([
      EvaluationMissingField.WEIGHT_PERCENT,
      EvaluationMissingField.SOURCE_DOCUMENT_ID,
      EvaluationMissingField.SOURCE_VALID_UNTIL,
    ]);
    expect(res.body.meta.warnings).toContain(
      EvaluationWarning.UNVERIFIED_MANUAL_SOURCE,
    );
  });

  it('allows an admin to view any evaluation without checking enrollment', async () => {
    findEvaluationByExternalId.mockResolvedValue(
      makeEvaluation({ subjectId: 'subj-other' }),
    );

    const res = await request(app.getHttpServer())
      .get(`${EVALUATIONS_PATH}/eval-sa12-unit-01`)
      .set('Authorization', ADMIN_TOKEN)
      .expect(200);

    expect(res.body.data.subjectId).toBe('subj-other');
    expect(hasConfirmedEnrollment).not.toHaveBeenCalled();
  });

  it('returns the exact same 404 response for unauthorized student and nonexistent evaluationId', async () => {
    findEvaluationByExternalId.mockResolvedValueOnce(null);
    const missing = await request(app.getHttpServer())
      .get(`${EVALUATIONS_PATH}/eval-does-not-exist`)
      .set('Authorization', STUDENT_TOKEN)
      .expect(404);

    findEvaluationByExternalId.mockResolvedValueOnce(
      makeEvaluation({ subjectId: 'subj-foreign' }),
    );
    hasConfirmedEnrollment.mockResolvedValueOnce(false);
    const unauthorized = await request(app.getHttpServer())
      .get(`${EVALUATIONS_PATH}/eval-sa12-unit-01`)
      .set('Authorization', STUDENT_TOKEN)
      .expect(404);

    expect(unauthorized.body.status).toBe(missing.body.status);
    expect(unauthorized.body.code).toBe(missing.body.code);
    expect(unauthorized.body.title).toBe(missing.body.title);
    expect(unauthorized.body.detail).toBe(missing.body.detail);
    expect(unauthorized.body.retryable).toBe(false);
  });

  it('returns 503 DEPENDENCY_UNAVAILABLE (retryable) when storage is down', async () => {
    findEvaluationByExternalId.mockRejectedValueOnce(
      new Prisma.PrismaClientInitializationError('Can\'t reach database server', '6.19.1'),
    );

    const res = await request(app.getHttpServer())
      .get(`${EVALUATIONS_PATH}/eval-sa12-unit-01`)
      .set('Authorization', STUDENT_TOKEN)
      .expect(503);

    expect(res.body.code).toBe(ErrorCode.DEPENDENCY_UNAVAILABLE);
    expect(res.body.retryable).toBe(true);
  });

  it('marks an evaluation without dueAt as partial and never confirmed', async () => {
    findEvaluationByExternalId.mockResolvedValueOnce(
      makeEvaluation({ dueAt: null }),
    );
    hasConfirmedEnrollment.mockResolvedValueOnce(true);

    const res = await request(app.getHttpServer())
      .get(`${EVALUATIONS_PATH}/eval-sa12-unit-01`)
      .set('Authorization', STUDENT_TOKEN)
      .expect(200);

    expect(res.body.data.dueAt).toBeNull();
    expect(res.body.meta.completeness).toBe(ResponseCompleteness.PARTIAL);
    expect(res.body.meta.missingFields).toContain(EvaluationMissingField.DUE_AT);
    expect(res.body.meta.warnings).toContain(
      EvaluationWarning.EVALUATION_DATE_MISSING,
    );
  });
});
