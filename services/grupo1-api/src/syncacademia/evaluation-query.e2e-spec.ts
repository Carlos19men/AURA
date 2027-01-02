import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import {
  AcademicClassModality,
  AcademicEvaluationState as PrismaEvaluationState,
  AcademicLoadStatus,
  AcademicPeriodStatus,
  AcademicSourceType,
} from '@prisma/client';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { AppModule } from '../app.module.js';
import { ResponseCompleteness } from '../common/constants/http.constants.js';
import { PrismaService } from '../prisma/prisma.service.js';
import { ResourceValidationScope } from './domain/syncacademia.enums.js';
import { EvaluationMissingField } from './evaluation-query.constants.js';
import { ErrorCode } from './syncacademia.constants.js';

const databaseSuite = process.env.DATABASE_URL ? describe : describe.skip;

const EVALUATIONS_PATH = '/api/v1/syncacademia/evaluaciones';
const AGENDA_PATH = '/api/v1/syncacademia/agenda';
const PRIMARY_TOKEN = 'Bearer local-student-001';
const SECONDARY_TOKEN = 'Bearer local-student-002';
const ADMIN_TOKEN = 'Bearer local-admin-001';

const PERIOD_EXT_ID = 'period-sa12-e2e';
const OWN_SUBJECT = 'subj-sa12-own';
const FOREIGN_SUBJECT = 'subj-sa12-foreign';
const OWN_EVAL_ID = 'eval-sa12-e2e-own';
const FOREIGN_EVAL_ID = 'eval-sa12-e2e-foreign';
const OUTSIDE_EVAL_ID = 'eval-sa12-e2e-outside';
const DATE_EXT_ID = 'date-sa12-e2e-01';

databaseSuite('SyncAcademia evaluation query & agenda integration (SA-12)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let periodId: string;

  const cleanup = async () => {
    await prisma.academicEvaluation.deleteMany({
      where: {
        externalId: { in: [OWN_EVAL_ID, FOREIGN_EVAL_ID, OUTSIDE_EVAL_ID] },
      },
    });
    await prisma.academicDateReference.deleteMany({
      where: { externalId: DATE_EXT_ID },
    });
    await prisma.academicLoad.deleteMany({
      where: { period: { externalId: PERIOD_EXT_ID } },
    });
    await prisma.academicPeriod.deleteMany({
      where: { externalId: PERIOD_EXT_ID },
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

    const owner = await prisma.academicOwner.upsert({
      where: { externalId: 'fixture-student-001' },
      update: {},
      create: { externalId: 'fixture-student-001', displayName: 'Student 1' },
    });

    const period = await prisma.academicPeriod.create({
      data: {
        externalId: PERIOD_EXT_ID,
        name: 'SA-12 E2E Period',
        startsAt: new Date('2026-01-12T00:00:00.000Z'),
        endsAt: new Date('2026-06-30T23:59:59.000Z'),
        status: AcademicPeriodStatus.ACTIVE,
      },
    });
    periodId = period.id;

    const source = await prisma.academicSource.create({
      data: {
        sourceType: AcademicSourceType.MANUAL,
        documentId: null,
        uploadedBy: 'fixture-admin-001',
      },
    });

    await prisma.academicLoad.create({
      data: {
        ownerId: owner.id,
        periodId,
        sourceId: source.id,
        version: 1,
        status: AcademicLoadStatus.ACTIVE,
        confirmedAt: new Date('2026-01-10T10:00:00.000Z'),
        classes: {
          create: [
            {
              ordinal: 1,
              subjectId: OWN_SUBJECT,
              courseOfferingId: 'off-own-1',
              title: 'Sistemas Distribuidos',
              dayOfWeek: 1,
              startLocalTime: '08:00',
              endLocalTime: '10:00',
              timeZone: 'America/Caracas',
              startsOn: new Date('2026-01-12T00:00:00.000Z'),
              endsOn: new Date('2026-06-30T00:00:00.000Z'),
              modality: AcademicClassModality.IN_PERSON,
            },
          ],
        },
      },
    });

    const commonSource = {
      sourceId: source.id,
      sourceExternalId: 'src-sa12-e2e',
      sourceTitle: 'Plan manual',
      sourceDocumentId: null,
      sourceVersion: 1,
      validationScope: ResourceValidationScope.PROJECT_REVIEW,
      reviewedAt: new Date('2026-01-10T12:00:00.000Z'),
      reviewedBy: 'fixture-admin-001',
      validFrom: new Date('2026-01-01T00:00:00.000Z'),
      validUntil: null,
    };

    await prisma.academicEvaluation.createMany({
      data: [
        {
          externalId: OWN_EVAL_ID,
          subjectId: OWN_SUBJECT,
          courseOfferingId: 'off-own-1',
          periodId: PERIOD_EXT_ID,
          title: 'Parcial 1 Propio',
          dueAt: new Date('2026-01-15T14:00:00.000Z'),
          kind: 'exam',
          weightPercent: null,
          state: PrismaEvaluationState.SCHEDULED,
          version: 2,
          ...commonSource,
        },
        {
          externalId: FOREIGN_EVAL_ID,
          subjectId: FOREIGN_SUBJECT,
          courseOfferingId: 'off-foreign-1',
          periodId: PERIOD_EXT_ID,
          title: 'Parcial Ajeno',
          dueAt: new Date('2026-01-16T14:00:00.000Z'),
          kind: 'exam',
          weightPercent: 20,
          state: PrismaEvaluationState.SCHEDULED,
          version: 1,
          ...commonSource,
        },
        {
          externalId: OUTSIDE_EVAL_ID,
          subjectId: OWN_SUBJECT,
          courseOfferingId: 'off-own-1',
          periodId: PERIOD_EXT_ID,
          title: 'Parcial Fuera de Rango',
          dueAt: new Date('2026-02-15T14:00:00.000Z'),
          kind: 'exam',
          weightPercent: 30,
          state: PrismaEvaluationState.SCHEDULED,
          version: 1,
          ...commonSource,
        },
      ],
    });

    await prisma.academicDateReference.create({
      data: {
        externalId: DATE_EXT_ID,
        title: 'Jornada Académica',
        startAt: new Date('2026-01-14T04:00:00.000Z'),
        endAt: new Date('2026-01-15T03:59:59.000Z'),
        campus: 'Guayana',
        nonTeaching: false,
        version: 1,
        ...commonSource,
      },
    });
  });

  afterAll(async () => {
    await cleanup();
    await app.close();
  });

  it('authorizes enrolled student and admin, and hides foreign evaluations with identical 404', async () => {
    const own = await request(app.getHttpServer())
      .get(`${EVALUATIONS_PATH}/${OWN_EVAL_ID}`)
      .set('Authorization', PRIMARY_TOKEN)
      .expect(200);

    expect(own.body.data).toMatchObject({
      evaluationId: OWN_EVAL_ID,
      version: 2,
      weightPercent: null,
    });
    expect(own.body.meta.completeness).toBe(ResponseCompleteness.PARTIAL);
    expect(own.body.meta.missingFields).toContain(
      EvaluationMissingField.WEIGHT_PERCENT,
    );

    const adminForeign = await request(app.getHttpServer())
      .get(`${EVALUATIONS_PATH}/${FOREIGN_EVAL_ID}`)
      .set('Authorization', ADMIN_TOKEN)
      .expect(200);

    expect(adminForeign.body.data.evaluationId).toBe(FOREIGN_EVAL_ID);

    const missing = await request(app.getHttpServer())
      .get(`${EVALUATIONS_PATH}/nonexistent-sa12`)
      .set('Authorization', PRIMARY_TOKEN)
      .expect(404);

    const forbiddenAsNotFound = await request(app.getHttpServer())
      .get(`${EVALUATIONS_PATH}/${FOREIGN_EVAL_ID}`)
      .set('Authorization', PRIMARY_TOKEN)
      .expect(404);

    expect(forbiddenAsNotFound.body.code).toBe(ErrorCode.RESOURCE_NOT_FOUND);
    expect(forbiddenAsNotFound.body.code).toBe(missing.body.code);
    expect(forbiddenAsNotFound.body.detail).toBe(missing.body.detail);
  });

  it('returns only confirmed-subject evaluations and overlapping academic dates in agenda', async () => {
    const agenda = await request(app.getHttpServer())
      .get(AGENDA_PATH)
      .set('Authorization', PRIMARY_TOKEN)
      .query({
        periodId: PERIOD_EXT_ID,
        from: '2026-01-12T00:00:00-04:00',
        to: '2026-01-19T00:00:00-04:00',
      })
      .expect(200);

    expect(
      agenda.body.data.evaluations.map(
        (item: { evaluationId: string }) => item.evaluationId,
      ),
    ).toEqual([OWN_EVAL_ID]);
    expect(
      agenda.body.data.academicDates.map(
        (item: { academicDateId: string }) => item.academicDateId,
      ),
    ).toEqual([DATE_EXT_ID]);

    // Student without confirmed schedule sees no institutional evaluations, only academic dates
    const noLoadAgenda = await request(app.getHttpServer())
      .get(AGENDA_PATH)
      .set('Authorization', SECONDARY_TOKEN)
      .query({
        periodId: PERIOD_EXT_ID,
        from: '2026-01-12T00:00:00-04:00',
        to: '2026-01-19T00:00:00-04:00',
      })
      .expect(200);

    expect(noLoadAgenda.body.data.evaluations).toEqual([]);
    expect(noLoadAgenda.body.data.academicDates).toHaveLength(1);
    expect(noLoadAgenda.body.meta.completeness).toBe(
      ResponseCompleteness.PARTIAL,
    );
  });
});
