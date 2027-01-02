import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { INestApplication } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { Test } from '@nestjs/testing';
import {
  AcademicClassModality,
  AcademicImportOperationStatus,
  AcademicImportOperationType,
  AcademicLoadStatus,
  AcademicPeriodStatus,
  AcademicSourceType,
} from '@prisma/client';
import Ajv from 'ajv';
import addFormats from 'ajv-formats';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { AppModule } from '../app.module.js';
import {
  ResponseCompleteness,
  SWAGGER_BEARER_AUTH_NAME,
} from '../common/constants/http.constants.js';
import { PrismaService } from '../prisma/prisma.service.js';
import {
  AgendaErrorDetail,
  AgendaMissingField,
  AgendaOperationId,
  AgendaWarning,
} from './agenda.constants.js';
import { ACADEMIC_TIMEZONE, ErrorCode } from './syncacademia.constants.js';

const OPENAPI_PATH = resolve(
  import.meta.dirname,
  '../../../../contracts/grupo1/syncacademia.openapi.json',
);

const AGENDA_PATH = '/api/v1/syncacademia/agenda';
const PRIMARY_TOKEN = 'Bearer local-student-001';
const SECONDARY_TOKEN = 'Bearer local-student-002';
const NO_SCOPE_TOKEN = 'Bearer local:no-scope-user:syncacademia-none';
const PRIMARY_ACTOR_ID = 'fixture-student-001';
const SECONDARY_ACTOR_ID = 'fixture-student-002';
const PERIOD_STARTS_AT = new Date('2026-01-12T00:00:00.000Z');
const PERIOD_ENDS_AT = new Date('2026-02-15T23:59:59.000Z');

function buildContractValidator() {
  const raw = readFileSync(OPENAPI_PATH, 'utf8');
  const spec = JSON.parse(raw) as {
    components: { schemas: Record<string, unknown> };
  };
  const ajv = new Ajv({ strict: false, allErrors: true });
  addFormats(ajv);
  ajv.addSchema({
    $id: 'https://aura.local/syncacademia.openapi.json',
    components: spec.components,
  });
  const compile = (schemaName: string) =>
    ajv.compile({
      $ref: `https://aura.local/syncacademia.openapi.json#/components/schemas/${schemaName}`,
    });
  return {
    validateAgenda: compile('Agenda'),
    validateMeta: compile('Meta'),
    validateProblem: compile('Problem'),
  };
}

interface SeedLoadClassInput {
  subjectId: string;
  courseOfferingId?: string | null;
  title: string;
  dayOfWeek: number;
  startLocalTime: string;
  endLocalTime: string;
  startsOn?: Date;
  endsOn?: Date;
  room?: string | null;
  teacher?: string | null;
  modality?: AcademicClassModality;
}

describe('SyncAcademia agenda endpoint (e2e against PostgreSQL)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  const validators = buildContractValidator();

  const createdOwnerIds: string[] = [];
  const createdPeriodIds: string[] = [];
  const createdSourceIds: string[] = [];

  async function ensureOwner(externalId: string) {
    const owner = await prisma.academicOwner.upsert({
      where: { externalId },
      update: {},
      create: {
        externalId,
        displayName: `Owner ${externalId}`,
      },
    });
    if (!createdOwnerIds.includes(owner.id)) {
      createdOwnerIds.push(owner.id);
    }
    return owner;
  }

  async function createPeriod(prefix: string) {
    const externalId = `period-${prefix}-${randomUUID()}`;
    const period = await prisma.academicPeriod.create({
      data: {
        externalId,
        name: `SA-10 ${externalId}`,
        startsAt: PERIOD_STARTS_AT,
        endsAt: PERIOD_ENDS_AT,
        status: AcademicPeriodStatus.ACTIVE,
      },
    });
    createdPeriodIds.push(period.id);
    return period;
  }

  async function createSource(ownerExternalId: string, documentId: string) {
    const source = await prisma.academicSource.create({
      data: {
        sourceType: AcademicSourceType.PDF,
        documentId,
        uploadedBy: ownerExternalId,
        metadata: { synthetic: true },
      },
    });
    createdSourceIds.push(source.id);
    return source;
  }

  async function createLoad(params: {
    ownerId: string;
    periodId: string;
    sourceId: string;
    version: number;
    status: AcademicLoadStatus;
    classes: readonly SeedLoadClassInput[];
  }) {
    return prisma.academicLoad.create({
      data: {
        ownerId: params.ownerId,
        periodId: params.periodId,
        sourceId: params.sourceId,
        version: params.version,
        status: params.status,
        confirmedAt: new Date('2026-01-10T14:00:00.000Z'),
        supersededAt:
          params.status === AcademicLoadStatus.SUPERSEDED
            ? new Date('2026-01-11T14:00:00.000Z')
            : null,
        classes: {
          create: params.classes.map((entry, index) => ({
            ordinal: index,
            subjectId: entry.subjectId,
            courseOfferingId: entry.courseOfferingId ?? null,
            title: entry.title,
            dayOfWeek: entry.dayOfWeek,
            startLocalTime: entry.startLocalTime,
            endLocalTime: entry.endLocalTime,
            timeZone: ACADEMIC_TIMEZONE,
            startsOn: entry.startsOn ?? new Date('2026-01-12T00:00:00.000Z'),
            endsOn: entry.endsOn ?? new Date('2026-02-15T00:00:00.000Z'),
            room: entry.room ?? null,
            teacher: entry.teacher ?? null,
            modality: entry.modality ?? AcademicClassModality.IN_PERSON,
          })),
        },
      },
    });
  }

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleRef.createNestApplication();
    const swaggerConfig = new DocumentBuilder()
      .setTitle('Grupo 1 API')
      .setVersion('0.0.1')
      .addBearerAuth(
        { type: 'http', scheme: 'bearer' },
        SWAGGER_BEARER_AUTH_NAME,
      )
      .build();
    const document = SwaggerModule.createDocument(app, swaggerConfig);
    SwaggerModule.setup('docs', app, document);

    await app.init();
    prisma = app.get(PrismaService);
  });

  afterAll(async () => {
    if (prisma) {
      if (createdPeriodIds.length > 0) {
        await prisma.academicLoad.deleteMany({
          where: { periodId: { in: createdPeriodIds } },
        });
        await prisma.importOperation.deleteMany({
          where: { periodId: { in: createdPeriodIds } },
        });
        await prisma.academicPeriod.deleteMany({
          where: { id: { in: createdPeriodIds } },
        });
      }
      if (createdSourceIds.length > 0) {
        await prisma.academicSource.deleteMany({
          where: { id: { in: createdSourceIds } },
        });
      }
      if (createdOwnerIds.length > 0) {
        await prisma.academicOwner.deleteMany({
          where: {
            id: { in: createdOwnerIds },
            externalId: { not: PRIMARY_ACTOR_ID },
          },
        });
      }
    }
    if (app) {
      await app.close();
    }
  });

  it('should return three ordered occurrences matching the OpenAPI contract for a confirmed week', async () => {
    const owner = await ensureOwner(PRIMARY_ACTOR_ID);
    const period = await createPeriod('three-classes');
    const source = await createSource(PRIMARY_ACTOR_ID, 'doc-sa10-week-01');
    await createLoad({
      ownerId: owner.id,
      periodId: period.id,
      sourceId: source.id,
      version: 1,
      status: AcademicLoadStatus.ACTIVE,
      classes: [
        {
          subjectId: 'subject-sa10-alg',
          title: 'Álgebra',
          dayOfWeek: 5,
          startLocalTime: '14:00',
          endLocalTime: '16:00',
          room: 'Aula 301',
        },
        {
          subjectId: 'subject-sa10-calc',
          courseOfferingId: 'offering-sa10-calc-a',
          title: 'Cálculo I',
          dayOfWeek: 1,
          startLocalTime: '08:00',
          endLocalTime: '10:00',
          room: 'Aula 201',
          teacher: 'Prof. García',
        },
        {
          subjectId: 'subject-sa10-prog',
          title: 'Programación I',
          dayOfWeek: 3,
          startLocalTime: '10:00',
          endLocalTime: '12:00',
          modality: AcademicClassModality.ONLINE,
        },
      ],
    });

    const response = await request(app.getHttpServer())
      .get(AGENDA_PATH)
      .set('Authorization', PRIMARY_TOKEN)
      .query({
        periodId: period.externalId,
        from: '2026-01-12T00:00:00-04:00',
        to: '2026-01-19T00:00:00-04:00',
      })
      .expect(200);

    expect(validators.validateAgenda(response.body.data)).toBe(true);
    expect(validators.validateMeta(response.body.meta)).toBe(true);
    expect(response.body.data.periodId).toBe(period.externalId);
    expect(response.body.data.evaluations).toEqual([]);
    expect(response.body.data.academicDates).toEqual([]);
    expect(response.body.data.classes).toHaveLength(3);
    expect(
      response.body.data.classes.map(
        (item: { startAt: string }) => item.startAt,
      ),
    ).toEqual([
      '2026-01-12T08:00:00-04:00',
      '2026-01-14T10:00:00-04:00',
      '2026-01-16T14:00:00-04:00',
    ]);
    expect(response.body.data.classes[0].source.version).toBe(1);
    expect(response.body.meta.completeness).toBe(ResponseCompleteness.COMPLETE);
    expect(response.body.meta.missingFields).toEqual([]);
    expect(response.body.meta.warnings).toContain(
      AgendaWarning.PERSONAL_SCHEDULE_SOURCE,
    );
  });

  it('should return 200 with empty list and complete coverage for a valid week with no classes', async () => {
    const owner = await ensureOwner(PRIMARY_ACTOR_ID);
    const period = await createPeriod('empty-week');
    const source = await createSource(PRIMARY_ACTOR_ID, 'doc-sa10-empty-01');
    await createLoad({
      ownerId: owner.id,
      periodId: period.id,
      sourceId: source.id,
      version: 1,
      status: AcademicLoadStatus.ACTIVE,
      classes: [
        {
          subjectId: 'subject-sa10-mon',
          title: 'Física I',
          dayOfWeek: 1,
          startLocalTime: '08:00',
          endLocalTime: '10:00',
        },
      ],
    });

    const response = await request(app.getHttpServer())
      .get(AGENDA_PATH)
      .set('Authorization', PRIMARY_TOKEN)
      .query({
        periodId: period.externalId,
        from: '2026-01-17T00:00:00-04:00',
        to: '2026-01-19T00:00:00-04:00',
      })
      .expect(200);

    expect(validators.validateAgenda(response.body.data)).toBe(true);
    expect(validators.validateMeta(response.body.meta)).toBe(true);
    expect(response.body.data.classes).toEqual([]);
    expect(response.body.meta.completeness).toBe(ResponseCompleteness.COMPLETE);
    expect(response.body.meta.missingFields).toEqual([]);
    expect(response.body.meta.warnings).not.toContain(
      AgendaWarning.NO_CONFIRMED_SCHEDULE,
    );
  });

  it('should return partial coverage and missing-data warning when student has no confirmed schedule', async () => {
    await ensureOwner(SECONDARY_ACTOR_ID);
    const period = await createPeriod('no-load');

    const response = await request(app.getHttpServer())
      .get(AGENDA_PATH)
      .set('Authorization', SECONDARY_TOKEN)
      .query({
        periodId: period.externalId,
        from: '2026-01-12T00:00:00-04:00',
        to: '2026-01-19T00:00:00-04:00',
      })
      .expect(200);

    expect(validators.validateAgenda(response.body.data)).toBe(true);
    expect(validators.validateMeta(response.body.meta)).toBe(true);
    expect(response.body.data.classes).toEqual([]);
    expect(response.body.meta.completeness).toBe(ResponseCompleteness.PARTIAL);
    expect(response.body.meta.missingFields).toEqual([
      AgendaMissingField.CLASSES,
    ]);
    expect(response.body.meta.warnings).toContain(
      AgendaWarning.NO_CONFIRMED_SCHEDULE,
    );
  });

  it('should exclude superseded loads and unconfirmed drafts from agenda results', async () => {
    const owner = await ensureOwner(PRIMARY_ACTOR_ID);
    const period = await createPeriod('no-drafts');
    const sourceV1 = await createSource(PRIMARY_ACTOR_ID, 'doc-sa10-v1');
    const sourceV2 = await createSource(PRIMARY_ACTOR_ID, 'doc-sa10-v2');
    const draftSource = await createSource(PRIMARY_ACTOR_ID, 'doc-sa10-draft');

    await createLoad({
      ownerId: owner.id,
      periodId: period.id,
      sourceId: sourceV1.id,
      version: 1,
      status: AcademicLoadStatus.SUPERSEDED,
      classes: [
        {
          subjectId: 'subject-old-v1',
          title: 'Versión sustituida',
          dayOfWeek: 1,
          startLocalTime: '08:00',
          endLocalTime: '10:00',
        },
      ],
    });
    await createLoad({
      ownerId: owner.id,
      periodId: period.id,
      sourceId: sourceV2.id,
      version: 2,
      status: AcademicLoadStatus.ACTIVE,
      classes: [
        {
          subjectId: 'subject-active-v2',
          title: 'Versión vigente',
          dayOfWeek: 2,
          startLocalTime: '10:00',
          endLocalTime: '12:00',
        },
      ],
    });
    await prisma.importOperation.create({
      data: {
        sourceId: draftSource.id,
        ownerId: owner.id,
        periodId: period.id,
        operationType: AcademicImportOperationType.SCHEDULE_IMPORT,
        status: AcademicImportOperationStatus.NEEDS_INPUT,
        metadata: {
          draft: {
            items: [
              {
                subjectId: 'subject-draft-only',
                title: 'Borrador no confirmado',
                dayOfWeek: 3,
              },
            ],
          },
        },
      },
    });

    const response = await request(app.getHttpServer())
      .get(AGENDA_PATH)
      .set('Authorization', PRIMARY_TOKEN)
      .query({
        periodId: period.externalId,
        from: '2026-01-12T00:00:00-04:00',
        to: '2026-01-19T00:00:00-04:00',
      })
      .expect(200);

    expect(response.body.data.classes).toHaveLength(1);
    expect(response.body.data.classes[0].subjectId).toBe('subject-active-v2');
    expect(response.body.data.classes[0].source.version).toBe(2);
  });

  it('should handle Caracas day boundary and half-open interval endpoints accurately', async () => {
    const owner = await ensureOwner(PRIMARY_ACTOR_ID);
    const period = await createPeriod('day-border');
    const source = await createSource(PRIMARY_ACTOR_ID, 'doc-sa10-border');
    await createLoad({
      ownerId: owner.id,
      periodId: period.id,
      sourceId: source.id,
      version: 1,
      status: AcademicLoadStatus.ACTIVE,
      classes: [
        {
          subjectId: 'subject-night',
          title: 'Seminario Nocturno',
          dayOfWeek: 1,
          startLocalTime: '21:00',
          endLocalTime: '23:00',
        },
        {
          subjectId: 'subject-midnight',
          title: 'Taller Madrugada',
          dayOfWeek: 2,
          startLocalTime: '00:00',
          endLocalTime: '02:00',
        },
      ],
    });

    const monday = await request(app.getHttpServer())
      .get(AGENDA_PATH)
      .set('Authorization', PRIMARY_TOKEN)
      .query({
        periodId: period.externalId,
        from: '2026-01-12T00:00:00-04:00',
        to: '2026-01-13T00:00:00-04:00',
      })
      .expect(200);

    const tuesday = await request(app.getHttpServer())
      .get(AGENDA_PATH)
      .set('Authorization', PRIMARY_TOKEN)
      .query({
        periodId: period.externalId,
        from: '2026-01-13T04:00:00Z',
        to: '2026-01-14T04:00:00Z',
      })
      .expect(200);

    expect(
      monday.body.data.classes.map((item: { subjectId: string }) => item.subjectId),
    ).toEqual(['subject-night']);
    expect(
      tuesday.body.data.classes.map((item: { subjectId: string }) => item.subjectId),
    ).toEqual(['subject-midnight']);
  });

  it('should include classes on period start and end dates while excluding outside occurrences', async () => {
    const owner = await ensureOwner(PRIMARY_ACTOR_ID);
    const period = await createPeriod('period-bounds');
    const source = await createSource(PRIMARY_ACTOR_ID, 'doc-sa10-bounds');
    await createLoad({
      ownerId: owner.id,
      periodId: period.id,
      sourceId: source.id,
      version: 1,
      status: AcademicLoadStatus.ACTIVE,
      classes: [
        {
          subjectId: 'subject-start-day',
          title: 'Inicio de Período',
          dayOfWeek: 1,
          startLocalTime: '08:00',
          endLocalTime: '10:00',
        },
        {
          subjectId: 'subject-end-day',
          title: 'Cierre de Período',
          dayOfWeek: 7,
          startLocalTime: '21:00',
          endLocalTime: '23:00',
        },
      ],
    });

    const startRes = await request(app.getHttpServer())
      .get(AGENDA_PATH)
      .set('Authorization', PRIMARY_TOKEN)
      .query({
        periodId: period.externalId,
        from: '2026-01-01T00:00:00-04:00',
        to: '2026-01-15T00:00:00-04:00',
      })
      .expect(200);

    const endRes = await request(app.getHttpServer())
      .get(AGENDA_PATH)
      .set('Authorization', PRIMARY_TOKEN)
      .query({
        periodId: period.externalId,
        from: '2026-02-10T00:00:00-04:00',
        to: '2026-02-28T00:00:00-04:00',
      })
      .expect(200);

    expect(
      startRes.body.data.classes.map((item: { startAt: string }) => item.startAt),
    ).toEqual(['2026-01-12T08:00:00-04:00']);
    expect(
      endRes.body.data.classes.map((item: { startAt: string }) => item.startAt),
    ).toEqual(['2026-02-15T21:00:00-04:00']);
  });

  it('should reject reversed intervals, missing offsets, intervals over 31 days, and disallowed query params', async () => {
    const period = await createPeriod('invalid-ranges');

    const reversed = await request(app.getHttpServer())
      .get(AGENDA_PATH)
      .set('Authorization', PRIMARY_TOKEN)
      .query({
        periodId: period.externalId,
        from: '2026-01-19T00:00:00-04:00',
        to: '2026-01-12T00:00:00-04:00',
      })
      .expect(422);

    const noOffset = await request(app.getHttpServer())
      .get(AGENDA_PATH)
      .set('Authorization', PRIMARY_TOKEN)
      .query({
        periodId: period.externalId,
        from: '2026-01-12T00:00:00',
        to: '2026-01-19T00:00:00-04:00',
      })
      .expect(422);

    const tooWide = await request(app.getHttpServer())
      .get(AGENDA_PATH)
      .set('Authorization', PRIMARY_TOKEN)
      .query({
        periodId: period.externalId,
        from: '2026-01-12T00:00:00-04:00',
        to: '2026-02-12T00:00:01-04:00',
      })
      .expect(422);

    const extraStudentId = await request(app.getHttpServer())
      .get(AGENDA_PATH)
      .set('Authorization', PRIMARY_TOKEN)
      .query({
        periodId: period.externalId,
        from: '2026-01-12T00:00:00-04:00',
        to: '2026-01-19T00:00:00-04:00',
        studentId: PRIMARY_ACTOR_ID,
      })
      .expect(400);

    expect(validators.validateProblem(reversed.body)).toBe(true);
    expect(reversed.body.code).toBe(ErrorCode.INVALID_OR_INSUFFICIENT_INPUT);
    expect(reversed.body.detail).toBe(AgendaErrorDetail.INVALID_INTERVAL_ORDER);

    expect(validators.validateProblem(noOffset.body)).toBe(true);
    expect(noOffset.body.detail).toBe(AgendaErrorDetail.MISSING_TIMEZONE_OFFSET);

    expect(validators.validateProblem(tooWide.body)).toBe(true);
    expect(tooWide.body.detail).toBe(AgendaErrorDetail.INTERVAL_TOO_WIDE);

    expect(validators.validateProblem(extraStudentId.body)).toBe(true);
    expect(extraStudentId.body.code).toBe(ErrorCode.BAD_REQUEST);
  });

  it('should enforce 401 without session, 403 without read scope, and isolate classes across accounts', async () => {
    const primaryOwner = await ensureOwner(PRIMARY_ACTOR_ID);
    await ensureOwner(SECONDARY_ACTOR_ID);
    const period = await createPeriod('isolation');
    const source = await createSource(PRIMARY_ACTOR_ID, 'doc-sa10-priv');
    await createLoad({
      ownerId: primaryOwner.id,
      periodId: period.id,
      sourceId: source.id,
      version: 1,
      status: AcademicLoadStatus.ACTIVE,
      classes: [
        {
          subjectId: 'subject-private-001',
          title: 'Clase Privada',
          dayOfWeek: 1,
          startLocalTime: '08:00',
          endLocalTime: '10:00',
        },
      ],
    });

    await request(app.getHttpServer())
      .get(AGENDA_PATH)
      .query({
        periodId: period.externalId,
        from: '2026-01-12T00:00:00-04:00',
        to: '2026-01-19T00:00:00-04:00',
      })
      .expect(401);

    await request(app.getHttpServer())
      .get(AGENDA_PATH)
      .set('Authorization', NO_SCOPE_TOKEN)
      .query({
        periodId: period.externalId,
        from: '2026-01-12T00:00:00-04:00',
        to: '2026-01-19T00:00:00-04:00',
      })
      .expect(403);

    const secondaryRes = await request(app.getHttpServer())
      .get(AGENDA_PATH)
      .set('Authorization', SECONDARY_TOKEN)
      .query({
        periodId: period.externalId,
        from: '2026-01-12T00:00:00-04:00',
        to: '2026-01-19T00:00:00-04:00',
      })
      .expect(200);

    expect(secondaryRes.body.data.classes).toEqual([]);
    expect(secondaryRes.body.meta.warnings).toContain(
      AgendaWarning.NO_CONFIRMED_SCHEDULE,
    );
  });

  it('should document GET /api/v1/syncacademia/agenda and its errors in Swagger', async () => {
    const response = await request(app.getHttpServer())
      .get('/docs-json')
      .expect(200);

    const agendaRoute = response.body.paths[AGENDA_PATH]?.get;
    expect(agendaRoute?.operationId).toBe(AgendaOperationId.GET_AGENDA);

    const paramNames = (
      (agendaRoute?.parameters as Array<{ name: string; required?: boolean }>) ??
      []
    ).map((param) => param.name);
    expect(paramNames).toEqual(
      expect.arrayContaining(['periodId', 'from', 'to']),
    );

    for (const status of ['200', '400', '401', '403', '404', '422']) {
      expect(agendaRoute?.responses?.[status]).toBeDefined();
    }
  });
});
