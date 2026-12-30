import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { AppModule } from '../app.module.js';
import { ResponseCompleteness } from '../common/constants/http.constants.js';
import { PrismaService } from '../prisma/prisma.service.js';
import {
  AcademicReferenceWarning,
  ReferenceMissingField,
} from './academic-reference.constants.js';
import {
  AcademicEvaluationState,
  ReferenceKind,
  ResourceValidationScope,
} from './domain/syncacademia.enums.js';
import { ErrorCode } from './syncacademia.constants.js';

const databaseSuite = process.env.DATABASE_URL ? describe : describe.skip;

const REFERENCES_PATH = '/api/v1/syncacademia/referencias';
const ADMIN_TOKEN = 'Bearer local-admin-001';
const STUDENT_TOKEN = 'Bearer local-student-001';
const EVAL_ID = 'eval-sa11-e2e-01';
const DATE_ID = 'date-sa11-e2e-01';

function buildEvaluationPayload(overrides: {
  expectedVersion?: number;
  title?: string;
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
      version: expectedVersion + 1,
      source: {
        sourceId: 'src-sa11-e2e-01',
        title: 'Carga manual de administración',
        documentId:
          overrides.documentId !== undefined ? overrides.documentId : null,
        version: 1,
        reviewedAt: '2020-01-01T00:00:00.000Z',
        validFrom: '2026-09-01',
        validUntil:
          overrides.validUntil !== undefined ? overrides.validUntil : null,
        validationScope:
          overrides.validationScope ?? ResourceValidationScope.PROJECT_REVIEW,
      },
    },
  };
}

function buildAcademicDatePayload(overrides: {
  expectedVersion?: number;
  title?: string;
  nonTeaching?: boolean;
} = {}) {
  return {
    expectedVersion: overrides.expectedVersion ?? 0,
    kind: ReferenceKind.ACADEMIC_DATE,
    record: {
      academicDateId: DATE_ID,
      title: overrides.title ?? 'Cierre académico',
      startAt: '2026-12-20T00:00:00.000Z',
      endAt: '2026-12-21T23:59:59.000Z',
      campus: 'Guayana',
      nonTeaching: overrides.nonTeaching ?? true,
      source: {
        sourceId: 'src-sa11-date-e2e-01',
        title: 'Calendario tentativo',
        documentId: null,
        version: 1,
        reviewedAt: '2020-01-01T00:00:00.000Z',
        validFrom: '2026-09-01',
        validUntil: '2027-02-28',
        validationScope: ResourceValidationScope.PROJECT_REVIEW,
      },
    },
  };
}

databaseSuite('SyncAcademia evaluations and academic dates E2E (SA-11)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;

  const cleanup = async () => {
    await prisma.referenceIdempotencyKey.deleteMany({
      where: { referenceId: { in: [EVAL_ID, DATE_ID] } },
    });
    await prisma.academicEvaluation.deleteMany({
      where: { externalId: EVAL_ID },
    });
    await prisma.academicDateReference.deleteMany({
      where: { externalId: DATE_ID },
    });
  };

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleRef.createNestApplication();
    await app.init();
    prisma = moduleRef.get(PrismaService);
  });

  beforeEach(async () => {
    await cleanup();
  });

  afterAll(async () => {
    await cleanup();
    await app.close();
  });

  it('persists evaluation and academic date creation, update, source, validity, missingFields, and uncertified warning', async () => {
    const createEval = await request(app.getHttpServer())
      .put(`${REFERENCES_PATH}/${EVAL_ID}`)
      .set('Authorization', ADMIN_TOKEN)
      .set('Idempotency-Key', 'sa11-e2e-eval-v1')
      .set('X-Confirmation-Id', 'conf-sa11-e2e-eval-v1')
      .send(buildEvaluationPayload({ weightPercent: null }))
      .expect(200);

    expect(createEval.body.data).toMatchObject({
      referenceId: EVAL_ID,
      kind: ReferenceKind.EVALUATION,
      version: 1,
    });
    expect(createEval.body.meta.completeness).toBe(ResponseCompleteness.PARTIAL);
    expect(createEval.body.meta.missingFields).toEqual([
      ReferenceMissingField.WEIGHT_PERCENT,
      ReferenceMissingField.SOURCE_DOCUMENT_ID,
      ReferenceMissingField.SOURCE_VALID_UNTIL,
    ]);
    expect(createEval.body.meta.warnings).toContain(
      AcademicReferenceWarning.UNVERIFIED_MANUAL_SOURCE,
    );

    const storedV1 = await prisma.academicEvaluation.findUnique({
      where: { externalId: EVAL_ID },
    });
    expect(storedV1).not.toBeNull();
    expect(storedV1?.version).toBe(1);
    expect(storedV1?.validationScope).toBe(
      ResourceValidationScope.PROJECT_REVIEW,
    );
    expect(storedV1?.reviewedBy).toBe('fixture-admin-001');
    expect(storedV1?.sourceTitle).toBe('Carga manual de administración');
    expect(storedV1?.weightPercent).toBeNull();
    expect(storedV1?.sourceId).not.toBeNull();

    // Update with current version (1 -> 2)
    const updateEval = await request(app.getHttpServer())
      .put(`${REFERENCES_PATH}/${EVAL_ID}`)
      .set('Authorization', ADMIN_TOKEN)
      .set('Idempotency-Key', 'sa11-e2e-eval-v2')
      .set('X-Confirmation-Id', 'conf-sa11-e2e-eval-v2')
      .send(
        buildEvaluationPayload({
          expectedVersion: 1,
          title: 'Parcial 1 actualizado',
          weightPercent: 30,
          validUntil: '2027-02-28',
        }),
      )
      .expect(200);

    expect(updateEval.body.data.version).toBe(2);

    // Stale version (1) must return 409 and NOT overwrite v2
    const stale = await request(app.getHttpServer())
      .put(`${REFERENCES_PATH}/${EVAL_ID}`)
      .set('Authorization', ADMIN_TOKEN)
      .set('Idempotency-Key', 'sa11-e2e-eval-stale')
      .set('X-Confirmation-Id', 'conf-sa11-e2e-eval-stale')
      .send(
        buildEvaluationPayload({
          expectedVersion: 1,
          title: 'Intento obsoleto',
        }),
      )
      .expect(409);

    expect(stale.body.code).toBe(ErrorCode.VERSION_OR_IDEMPOTENCY_CONFLICT);
    const storedV2 = await prisma.academicEvaluation.findUnique({
      where: { externalId: EVAL_ID },
    });
    expect(storedV2?.version).toBe(2);
    expect(storedV2?.title).toBe('Parcial 1 actualizado');
    expect(storedV2?.weightPercent).toBe(30);

    // Student gets 403 and cannot mutate
    await request(app.getHttpServer())
      .put(`${REFERENCES_PATH}/${DATE_ID}`)
      .set('Authorization', STUDENT_TOKEN)
      .set('Idempotency-Key', 'sa11-e2e-student-date')
      .set('X-Confirmation-Id', 'conf-sa11-e2e-student')
      .send(buildAcademicDatePayload())
      .expect(403);

    expect(
      await prisma.academicDateReference.findUnique({
        where: { externalId: DATE_ID },
      }),
    ).toBeNull();

    // Admin creates and updates academic date
    const createDate = await request(app.getHttpServer())
      .put(`${REFERENCES_PATH}/${DATE_ID}`)
      .set('Authorization', ADMIN_TOKEN)
      .set('Idempotency-Key', 'sa11-e2e-date-v1')
      .set('X-Confirmation-Id', 'conf-sa11-e2e-date-v1')
      .send(buildAcademicDatePayload())
      .expect(200);

    expect(createDate.body.data.version).toBe(1);

    const updateDate = await request(app.getHttpServer())
      .put(`${REFERENCES_PATH}/${DATE_ID}`)
      .set('Authorization', ADMIN_TOKEN)
      .set('Idempotency-Key', 'sa11-e2e-date-v2')
      .set('X-Confirmation-Id', 'conf-sa11-e2e-date-v2')
      .send(
        buildAcademicDatePayload({
          expectedVersion: 1,
          title: 'Cierre definitivo',
          nonTeaching: false,
        }),
      )
      .expect(200);

    expect(updateDate.body.data.version).toBe(2);
    const storedDate = await prisma.academicDateReference.findUnique({
      where: { externalId: DATE_ID },
    });
    expect(storedDate?.title).toBe('Cierre definitivo');
    expect(storedDate?.nonTeaching).toBe(false);
    expect(storedDate?.reviewedBy).toBe('fixture-admin-001');
    expect(storedDate?.validationScope).toBe(
      ResourceValidationScope.PROJECT_REVIEW,
    );
  });
});
