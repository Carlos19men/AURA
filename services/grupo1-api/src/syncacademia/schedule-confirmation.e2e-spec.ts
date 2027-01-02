import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { INestApplication } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { Test } from '@nestjs/testing';
import {
  AcademicImportOperationStatus,
  AcademicImportOperationType,
  AcademicLoadStatus,
  AcademicPeriodStatus,
  AcademicSourceType,
  type Prisma,
} from '@prisma/client';
import Ajv from 'ajv';
import addFormats from 'ajv-formats';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { AppModule } from '../app.module.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type { ImportDraft } from './domain/import-draft.types.js';
import {
  DraftBlockingReason,
  ExtractedFieldStatus,
  ExtractionIssueSeverity,
  ImportDraftLifecycle,
  PdfDocumentKind,
  ScheduleClassModality,
} from './domain/syncacademia.enums.js';
import { LocalConfirmationVerifierAdapter } from './infrastructure/adapters/local-confirmation-verifier.adapter.js';
import {
  ACADEMIC_LOAD_RESULT_KIND,
  ScheduleConfirmationErrorDetail,
  ScheduleConfirmationOperationId,
  ScheduleConfirmationWarning,
} from './schedule-confirmation.constants.js';
import { ACADEMIC_TIMEZONE, ErrorCode } from './syncacademia.constants.js';

const OPENAPI_PATH = resolve(
  import.meta.dirname,
  '../../../../contracts/grupo1/syncacademia.openapi.json',
);

const PRIMARY_TOKEN = 'Bearer local-student-001';
const SECONDARY_TOKEN = 'Bearer local-student-002';
const PRIMARY_ACTOR_ID = 'fixture-student-001';
const SECONDARY_ACTOR_ID = 'fixture-student-002';
const IMPORTS_BASE_PATH = '/api/v1/syncacademia/importaciones';
const PERIOD_STARTS_AT = new Date('2026-01-12T00:00:00.000Z');
const PERIOD_ENDS_AT = new Date('2026-06-30T23:59:59.000Z');

interface ConfirmedClassBody {
  subjectId: string;
  courseOfferingId: string | null;
  title: string;
  dayOfWeek: number;
  startLocalTime: string;
  endLocalTime: string;
  timeZone: string;
  startsOn: string;
  endsOn: string;
  room: string | null;
  teacher: string | null;
  modality: ScheduleClassModality;
}

function buildValidClass(
  overrides: Partial<ConfirmedClassBody> = {},
): ConfirmedClassBody {
  return {
    subjectId: 'subject-sa09-calculo-1',
    courseOfferingId: 'offering-sa09-calculo-1-a',
    title: 'Cálculo I',
    dayOfWeek: 2,
    startLocalTime: '10:00',
    endLocalTime: '12:00',
    timeZone: ACADEMIC_TIMEZONE,
    startsOn: '2026-01-12',
    endsOn: '2026-06-30',
    room: 'Aula 201',
    teacher: 'Prof. Méndez',
    modality: ScheduleClassModality.IN_PERSON,
    ...overrides,
  };
}

function buildStoredDraftFixture(documentId: string): ImportDraft {
  return {
    draftId: `draft-${documentId}-v1`,
    lifecycle: ImportDraftLifecycle.NEEDS_INPUT,
    source: {
      documentId,
      version: 1,
      certified: false,
      pdfKind: PdfDocumentKind.DIGITAL,
    },
    timezone: ACADEMIC_TIMEZONE,
    confirmed: false,
    canConfirm: false,
    requiresReview: true,
    items: [
      {
        draftItemId: 'draft-item-1',
        subjectId: null,
        courseOfferingId: null,
        blockingReasons: [DraftBlockingReason.MISSING_SUBJECT_ID],
        canConfirm: false,
        fields: {
          subject: {
            value: 'Cálculo I',
            status: ExtractedFieldStatus.EXTRACTED,
            confidence: 0.92,
            locator: { page: 1, line: 1, offset: 0, length: 9 },
          },
          course: {
            value: 'CALC-101',
            status: ExtractedFieldStatus.EXTRACTED,
            confidence: 0.9,
            locator: { page: 1, line: 1, offset: 10, length: 8 },
          },
          section: {
            value: 'A',
            status: ExtractedFieldStatus.EXTRACTED,
            confidence: 0.85,
            locator: { page: 1, line: 1, offset: 19, length: 1 },
          },
          dayOfWeekIso: {
            value: 2,
            status: ExtractedFieldStatus.EXTRACTED,
            confidence: 0.95,
            locator: { page: 1, line: 1, offset: 21, length: 6 },
          },
          startTime: {
            value: '10:00',
            status: ExtractedFieldStatus.EXTRACTED,
            confidence: 0.95,
            locator: { page: 1, line: 1, offset: 28, length: 5 },
          },
          endTime: {
            value: '12:00',
            status: ExtractedFieldStatus.EXTRACTED,
            confidence: 0.95,
            locator: { page: 1, line: 1, offset: 36, length: 5 },
          },
          period: {
            value: '2026-1',
            status: ExtractedFieldStatus.EXTRACTED,
            confidence: 0.95,
            locator: { page: 1, line: 0, offset: 0, length: 15 },
          },
          classroom: {
            value: 'Aula 201',
            status: ExtractedFieldStatus.EXTRACTED,
            confidence: 0.9,
            locator: { page: 1, line: 1, offset: 42, length: 8 },
          },
          instructor: {
            value: null,
            status: ExtractedFieldStatus.MISSING,
            confidence: 0,
            locator: null,
          },
          timezone: ACADEMIC_TIMEZONE,
          crossesMidnight: false,
        },
      },
    ],
    issues: [
      {
        code: DraftBlockingReason.MISSING_SUBJECT_ID,
        severity: ExtractionIssueSeverity.ERROR,
        blocking: true,
        field: 'subjectId',
        draftItemId: 'draft-item-1',
        message: 'subjectId could not be resolved explicitly and blocks confirmation.',
        locator: { page: 1, line: 1, offset: 0, length: 9 },
      },
    ],
    conflicts: [],
    missingFields: ['subjectId'],
    warnings: ['UNVERIFIED_SOURCE: Synthetic test fixture.'],
  };
}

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
    validateImportDraft: compile('ImportDraft'),
    validateAcademicLoad: compile('AcademicLoad'),
    validateMeta: compile('Meta'),
    validateProblem: compile('Problem'),
  };
}

describe('SyncAcademia schedule review and confirmation (e2e against PostgreSQL)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let confirmationVerifier: LocalConfirmationVerifierAdapter;
  const validators = buildContractValidator();

  const createdOwnerIds: string[] = [];
  const createdPeriodIds: string[] = [];
  const createdSourceIds: string[] = [];

  async function seedScheduleImport(params: {
    ownerExternalId?: string;
    periodId?: string;
    periodExternalId?: string;
    periodStatus?: AcademicPeriodStatus;
    documentId?: string;
    status?: AcademicImportOperationStatus;
    completedAt?: Date;
    metadataOverride?: Record<string, unknown>;
  }) {
    const ownerExternalId = params.ownerExternalId ?? PRIMARY_ACTOR_ID;
    const owner = await prisma.academicOwner.upsert({
      where: { externalId: ownerExternalId },
      update: {},
      create: {
        externalId: ownerExternalId,
        displayName: `Owner ${ownerExternalId}`,
      },
    });
    if (!createdOwnerIds.includes(owner.id)) {
      createdOwnerIds.push(owner.id);
    }

    let periodId = params.periodId;
    let periodExternalId = params.periodExternalId ?? `period-sa09-${randomUUID()}`;
    if (!periodId) {
      const period = await prisma.academicPeriod.create({
        data: {
          externalId: periodExternalId,
          name: `SA-09 ${periodExternalId}`,
          startsAt: PERIOD_STARTS_AT,
          endsAt: PERIOD_ENDS_AT,
          status: params.periodStatus ?? AcademicPeriodStatus.ACTIVE,
        },
      });
      createdPeriodIds.push(period.id);
      periodId = period.id;
      periodExternalId = period.externalId;
    }

    const documentId = params.documentId ?? `doc-sa09-${randomUUID()}`;
    const source = await prisma.academicSource.create({
      data: {
        sourceType: AcademicSourceType.PDF,
        documentId,
        uploadedBy: ownerExternalId,
        checksum: `sha256-${randomUUID()}`,
        metadata: { origin: 'sa09-e2e', certified: false },
      },
    });
    createdSourceIds.push(source.id);

    const draft = buildStoredDraftFixture(documentId);
    const metadata: Record<string, unknown> = {
      channel: 'pdf_schedule',
      sourceVersion: 1,
      progress: 100,
      confirmed: params.status === AcademicImportOperationStatus.SUCCEEDED,
      resultRefs: [],
      warnings: draft.warnings,
      missingFields: draft.missingFields,
      draft,
      ...params.metadataOverride,
    };

    const operation = await prisma.importOperation.create({
      data: {
        sourceId: source.id,
        ownerId: owner.id,
        periodId,
        operationType: AcademicImportOperationType.SCHEDULE_IMPORT,
        status: params.status ?? AcademicImportOperationStatus.NEEDS_INPUT,
        purpose: 'academic_schedule_import',
        declaredFormat: 'application/pdf',
        requestId: `req-sa09-${randomUUID()}`,
        metadata: JSON.parse(JSON.stringify(metadata)) as Prisma.InputJsonValue,
        startedAt: new Date(),
        completedAt: params.completedAt ?? new Date(),
      },
    });

    return { owner, periodId, periodExternalId, source, documentId, operation };
  }

  function registerValidConfirmation(params: {
    confirmationId: string;
    importId: string;
    actorId?: string;
    operationId?: string;
    expiresAt?: Date;
  }): void {
    confirmationVerifier.registerConfirmation({
      confirmationId: params.confirmationId,
      actorId: params.actorId ?? PRIMARY_ACTOR_ID,
      operationId:
        params.operationId ?? ScheduleConfirmationOperationId.CONFIRM_SCHEDULE,
      resourceId: params.importId,
      expiresAt: params.expiresAt ?? new Date(Date.now() + 300_000),
    });
  }

  beforeAll(async () => {
    const moduleFixture = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    const swaggerConfig = new DocumentBuilder()
      .setTitle('Grupo 1 API')
      .setVersion('0.0.1')
      .addBearerAuth(
        { type: 'http', scheme: 'bearer', bearerFormat: 'PlatformToken' },
        'platformBearer',
      )
      .build();
    const document = SwaggerModule.createDocument(app, swaggerConfig);
    SwaggerModule.setup('docs', app, document);
    await app.init();

    prisma = moduleFixture.get(PrismaService);
    confirmationVerifier = moduleFixture.get(LocalConfirmationVerifierAdapter);
  });

  afterEach(async () => {
    confirmationVerifier.reset();
    if (createdOwnerIds.length > 0) {
      await prisma.scheduleConfirmationIdempotencyKey.deleteMany({
        where: { importOperation: { ownerId: { in: createdOwnerIds } } },
      });
      await prisma.academicLoad.deleteMany({
        where: { ownerId: { in: createdOwnerIds } },
      });
      await prisma.importOperation.deleteMany({
        where: { ownerId: { in: createdOwnerIds } },
      });
    }
    if (createdSourceIds.length > 0) {
      await prisma.academicSource.deleteMany({
        where: { id: { in: createdSourceIds } },
      });
    }
    if (createdPeriodIds.length > 0) {
      await prisma.academicPeriod.deleteMany({
        where: { id: { in: createdPeriodIds } },
      });
    }
    createdSourceIds.length = 0;
    createdPeriodIds.length = 0;
    createdOwnerIds.length = 0;
  });

  afterAll(async () => {
    await app.close();
  });

  it('should let only the owner read the draft with classes, issues, and version', async () => {
    const seeded = await seedScheduleImport({});

    const ownerResponse = await request(app.getHttpServer())
      .get(`${IMPORTS_BASE_PATH}/${seeded.operation.id}`)
      .set('Authorization', PRIMARY_TOKEN)
      .expect(200);

    expect(validators.validateImportDraft(ownerResponse.body.data)).toBe(true);
    expect(validators.validateMeta(ownerResponse.body.meta)).toBe(true);
    expect(ownerResponse.body.data).toMatchObject({
      importId: seeded.operation.id,
      version: 1,
      periodId: seeded.periodExternalId,
      documentId: seeded.documentId,
      issues: [
        {
          path: 'classes[0].subjectId',
        },
      ],
    });
    expect(ownerResponse.body.data.classes).toHaveLength(1);
    expect(ownerResponse.body.data.classes[0].subjectId).toBeNull();
    expect(ownerResponse.body.data.classes[0].timeZone).toBe(ACADEMIC_TIMEZONE);

    const foreignResponse = await request(app.getHttpServer())
      .get(`${IMPORTS_BASE_PATH}/${seeded.operation.id}`)
      .set('Authorization', SECONDARY_TOKEN)
      .expect(403);
    expect(validators.validateProblem(foreignResponse.body)).toBe(true);

    const unauthResponse = await request(app.getHttpServer())
      .get(`${IMPORTS_BASE_PATH}/${seeded.operation.id}`)
      .expect(401);
    expect(validators.validateProblem(unauthResponse.body)).toBe(true);
  });

  it('should leave active academic load untouched when reading or sending rejected corrections', async () => {
    const seeded = await seedScheduleImport({});
    const confirmationId = `conf-sa09-invalid-${randomUUID()}`;
    registerValidConfirmation({ confirmationId, importId: seeded.operation.id });

    await request(app.getHttpServer())
      .get(`${IMPORTS_BASE_PATH}/${seeded.operation.id}`)
      .set('Authorization', PRIMARY_TOKEN)
      .expect(200);

    await request(app.getHttpServer())
      .post(`${IMPORTS_BASE_PATH}/${seeded.operation.id}/confirmacion`)
      .set('Authorization', PRIMARY_TOKEN)
      .set('Idempotency-Key', `idem-sa09-invalid-${randomUUID()}`)
      .set('X-Confirmation-Id', confirmationId)
      .send({
        expectedVersion: 1,
        classes: [buildValidClass({ startLocalTime: '14:00', endLocalTime: '12:00' })],
      })
      .expect(422);

    expect(
      await prisma.academicLoad.count({
        where: { ownerId: seeded.owner.id, periodId: seeded.periodId },
      }),
    ).toBe(0);
    const persistedOp = await prisma.importOperation.findUnique({
      where: { id: seeded.operation.id },
    });
    expect(persistedOp?.status).toBe(AcademicImportOperationStatus.NEEDS_INPUT);
  });

  it('should create one academic load and transition the import to succeeded when confirmed', async () => {
    const seeded = await seedScheduleImport({});
    const confirmationId = `conf-sa09-ok-${randomUUID()}`;
    registerValidConfirmation({ confirmationId, importId: seeded.operation.id });

    const response = await request(app.getHttpServer())
      .post(`${IMPORTS_BASE_PATH}/${seeded.operation.id}/confirmacion`)
      .set('Authorization', PRIMARY_TOKEN)
      .set('Idempotency-Key', `idem-sa09-ok-${randomUUID()}`)
      .set('X-Confirmation-Id', confirmationId)
      .send({
        expectedVersion: 1,
        classes: [buildValidClass()],
      })
      .expect(200);

    expect(validators.validateAcademicLoad(response.body.data)).toBe(true);
    expect(validators.validateMeta(response.body.meta)).toBe(true);
    expect(response.body.data).toMatchObject({
      periodId: seeded.periodExternalId,
      version: 1,
    });

    const loads = await prisma.academicLoad.findMany({
      where: { ownerId: seeded.owner.id, periodId: seeded.periodId },
      include: { classes: true },
    });
    expect(loads).toHaveLength(1);
    expect(loads[0]?.id).toBe(response.body.data.loadId);
    expect(loads[0]?.status).toBe(AcademicLoadStatus.ACTIVE);
    expect(loads[0]?.classes).toHaveLength(1);
    expect(loads[0]?.classes[0]).toMatchObject({
      subjectId: 'subject-sa09-calculo-1',
      timeZone: ACADEMIC_TIMEZONE,
    });

    const updatedOp = await prisma.importOperation.findUnique({
      where: { id: seeded.operation.id },
    });
    expect(updatedOp?.status).toBe(AcademicImportOperationStatus.SUCCEEDED);
    expect(updatedOp?.metadata).toMatchObject({
      confirmed: true,
      resultRefs: [
        {
          kind: ACADEMIC_LOAD_RESULT_KIND,
          id: response.body.data.loadId,
          version: 1,
        },
      ],
    });
  });

  it('should replay identical result without duplicating classes when reusing Idempotency-Key', async () => {
    const seeded = await seedScheduleImport({});
    const confirmationId = `conf-sa09-idem-${randomUUID()}`;
    const idempotencyKey = `idem-sa09-replay-${randomUUID()}`;
    registerValidConfirmation({ confirmationId, importId: seeded.operation.id });
    const payload = { expectedVersion: 1, classes: [buildValidClass()] };

    const first = await request(app.getHttpServer())
      .post(`${IMPORTS_BASE_PATH}/${seeded.operation.id}/confirmacion`)
      .set('Authorization', PRIMARY_TOKEN)
      .set('Idempotency-Key', idempotencyKey)
      .set('X-Confirmation-Id', confirmationId)
      .send(payload)
      .expect(200);

    const second = await request(app.getHttpServer())
      .post(`${IMPORTS_BASE_PATH}/${seeded.operation.id}/confirmacion`)
      .set('Authorization', PRIMARY_TOKEN)
      .set('Idempotency-Key', idempotencyKey)
      .set('X-Confirmation-Id', confirmationId)
      .send(payload)
      .expect(200);

    expect(second.body.data).toEqual(first.body.data);
    expect(
      await prisma.academicLoad.count({
        where: { ownerId: seeded.owner.id, periodId: seeded.periodId },
      }),
    ).toBe(1);
    expect(
      await prisma.academicLoadClass.count({
        where: { loadId: first.body.data.loadId },
      }),
    ).toBe(1);

    const conflict = await request(app.getHttpServer())
      .post(`${IMPORTS_BASE_PATH}/${seeded.operation.id}/confirmacion`)
      .set('Authorization', PRIMARY_TOKEN)
      .set('Idempotency-Key', idempotencyKey)
      .set('X-Confirmation-Id', confirmationId)
      .send({
        expectedVersion: 1,
        classes: [buildValidClass({ title: 'Different title' })],
      })
      .expect(409);

    expect(conflict.body.code).toBe(ErrorCode.VERSION_OR_IDEMPOTENCY_CONFLICT);
  });

  it('should return 409 on stale expectedVersion and concurrent race without overwriting active load', async () => {
    const first = await seedScheduleImport({});
    const confFirst = `conf-sa09-v1-${randomUUID()}`;
    registerValidConfirmation({ confirmationId: confFirst, importId: first.operation.id });

    const createdV1 = await request(app.getHttpServer())
      .post(`${IMPORTS_BASE_PATH}/${first.operation.id}/confirmacion`)
      .set('Authorization', PRIMARY_TOKEN)
      .set('Idempotency-Key', `idem-sa09-v1-${randomUUID()}`)
      .set('X-Confirmation-Id', confFirst)
      .send({ expectedVersion: 1, classes: [buildValidClass()] })
      .expect(200);

    const second = await seedScheduleImport({
      periodId: first.periodId,
      periodExternalId: first.periodExternalId,
    });
    const confSecond = `conf-sa09-stale-${randomUUID()}`;
    registerValidConfirmation({ confirmationId: confSecond, importId: second.operation.id });

    const stale = await request(app.getHttpServer())
      .post(`${IMPORTS_BASE_PATH}/${second.operation.id}/confirmacion`)
      .set('Authorization', PRIMARY_TOKEN)
      .set('Idempotency-Key', `idem-sa09-stale-${randomUUID()}`)
      .set('X-Confirmation-Id', confSecond)
      .send({
        expectedVersion: 1,
        classes: [buildValidClass({ title: 'Stale overwrite attempt' })],
      })
      .expect(409);

    expect(stale.body.code).toBe(ErrorCode.VERSION_OR_IDEMPOTENCY_CONFLICT);
    expect(stale.body.detail).toBe(ScheduleConfirmationErrorDetail.VERSION_CONFLICT);

    const third = await seedScheduleImport({
      periodId: first.periodId,
      periodExternalId: first.periodExternalId,
    });
    const confThird = `conf-sa09-race-${randomUUID()}`;
    registerValidConfirmation({ confirmationId: confThird, importId: third.operation.id });

    const raceResponses = await Promise.all([
      request(app.getHttpServer())
        .post(`${IMPORTS_BASE_PATH}/${second.operation.id}/confirmacion`)
        .set('Authorization', PRIMARY_TOKEN)
        .set('Idempotency-Key', `idem-sa09-race-a-${randomUUID()}`)
        .set('X-Confirmation-Id', confSecond)
        .send({ expectedVersion: 2, classes: [buildValidClass({ title: 'Race A' })] }),
      request(app.getHttpServer())
        .post(`${IMPORTS_BASE_PATH}/${third.operation.id}/confirmacion`)
        .set('Authorization', PRIMARY_TOKEN)
        .set('Idempotency-Key', `idem-sa09-race-b-${randomUUID()}`)
        .set('X-Confirmation-Id', confThird)
        .send({ expectedVersion: 2, classes: [buildValidClass({ title: 'Race B' })] }),
    ]);

    expect(raceResponses.map((res) => res.status).sort((a, b) => a - b)).toEqual([
      200,
      409,
    ]);

    const v1Row = await prisma.academicLoad.findUnique({
      where: { id: createdV1.body.data.loadId },
    });
    expect(v1Row?.status).toBe(AcademicLoadStatus.SUPERSEDED);
    expect(
      await prisma.academicLoad.count({
        where: {
          ownerId: first.owner.id,
          periodId: first.periodId,
          status: AcademicLoadStatus.ACTIVE,
        },
      }),
    ).toBe(1);
  });

  it('should replace previous load in the same period, increment version, and include replacement warning', async () => {
    const first = await seedScheduleImport({});
    const confFirst = `conf-sa09-rep1-${randomUUID()}`;
    registerValidConfirmation({ confirmationId: confFirst, importId: first.operation.id });

    const v1 = await request(app.getHttpServer())
      .post(`${IMPORTS_BASE_PATH}/${first.operation.id}/confirmacion`)
      .set('Authorization', PRIMARY_TOKEN)
      .set('Idempotency-Key', `idem-sa09-rep1-${randomUUID()}`)
      .set('X-Confirmation-Id', confFirst)
      .send({ expectedVersion: 1, classes: [buildValidClass()] })
      .expect(200);

    const second = await seedScheduleImport({
      periodId: first.periodId,
      periodExternalId: first.periodExternalId,
    });
    const draftV2 = await request(app.getHttpServer())
      .get(`${IMPORTS_BASE_PATH}/${second.operation.id}`)
      .set('Authorization', PRIMARY_TOKEN)
      .expect(200);
    expect(draftV2.body.data.version).toBe(2);

    const confSecond = `conf-sa09-rep2-${randomUUID()}`;
    registerValidConfirmation({ confirmationId: confSecond, importId: second.operation.id });

    const v2 = await request(app.getHttpServer())
      .post(`${IMPORTS_BASE_PATH}/${second.operation.id}/confirmacion`)
      .set('Authorization', PRIMARY_TOKEN)
      .set('Idempotency-Key', `idem-sa09-rep2-${randomUUID()}`)
      .set('X-Confirmation-Id', confSecond)
      .send({
        expectedVersion: 2,
        classes: [buildValidClass({ title: 'Cálculo I (Actualizado)' })],
      })
      .expect(200);

    expect(v2.body.data.version).toBe(2);
    expect(v2.body.meta.warnings).toContain(
      ScheduleConfirmationWarning.PREVIOUS_LOAD_REPLACED,
    );

    const oldRow = await prisma.academicLoad.findUnique({
      where: { id: v1.body.data.loadId },
    });
    const newRow = await prisma.academicLoad.findUnique({
      where: { id: v2.body.data.loadId },
    });
    expect(oldRow?.status).toBe(AcademicLoadStatus.SUPERSEDED);
    expect(oldRow?.supersededByLoadId).toBe(v2.body.data.loadId);
    expect(newRow?.status).toBe(AcademicLoadStatus.ACTIVE);
  });

  it('should reject missing, expired, foreign-operation, foreign-import, and foreign-actor confirmations', async () => {
    const seeded = await seedScheduleImport({});
    const otherImport = await seedScheduleImport({
      periodId: seeded.periodId,
      periodExternalId: seeded.periodExternalId,
    });
    const expiredId = `conf-sa09-exp-${randomUUID()}`;
    const otherOpId = `conf-sa09-op-${randomUUID()}`;
    const otherImportId = `conf-sa09-res-${randomUUID()}`;
    const otherActorId = `conf-sa09-act-${randomUUID()}`;

    registerValidConfirmation({
      confirmationId: expiredId,
      importId: seeded.operation.id,
      expiresAt: new Date(Date.now() - 60_000),
    });
    registerValidConfirmation({
      confirmationId: otherOpId,
      importId: seeded.operation.id,
      operationId: 'syncacademia_mantener_referencia',
    });
    registerValidConfirmation({
      confirmationId: otherImportId,
      importId: otherImport.operation.id,
    });
    registerValidConfirmation({
      confirmationId: otherActorId,
      importId: seeded.operation.id,
      actorId: SECONDARY_ACTOR_ID,
    });

    const payload = { expectedVersion: 1, classes: [buildValidClass()] };

    await request(app.getHttpServer())
      .post(`${IMPORTS_BASE_PATH}/${seeded.operation.id}/confirmacion`)
      .set('Authorization', PRIMARY_TOKEN)
      .set('Idempotency-Key', `idem-sa09-miss-${randomUUID()}`)
      .send(payload)
      .expect(400);

    for (const [confirmationId, expectedDetail] of [
      [expiredId, ScheduleConfirmationErrorDetail.CONFIRMATION_EXPIRED],
      [otherOpId, ScheduleConfirmationErrorDetail.CONFIRMATION_OPERATION_MISMATCH],
      [otherImportId, ScheduleConfirmationErrorDetail.CONFIRMATION_RESOURCE_MISMATCH],
      [otherActorId, ScheduleConfirmationErrorDetail.CONFIRMATION_ACTOR_MISMATCH],
    ] as const) {
      const response = await request(app.getHttpServer())
        .post(`${IMPORTS_BASE_PATH}/${seeded.operation.id}/confirmacion`)
        .set('Authorization', PRIMARY_TOKEN)
        .set('Idempotency-Key', `idem-sa09-rej-${randomUUID()}`)
        .set('X-Confirmation-Id', confirmationId)
        .send(payload)
        .expect(403);
      expect(response.body.detail).toBe(expectedDetail);
    }

    expect(
      await prisma.academicLoad.count({
        where: { ownerId: seeded.owner.id, periodId: seeded.periodId },
      }),
    ).toBe(0);
  });

  it('should reject confirmation when mandatory fields, time order, timezone, or period bounds are invalid', async () => {
    const seeded = await seedScheduleImport({});
    const confirmationId = `conf-sa09-fields-${randomUUID()}`;
    registerValidConfirmation({ confirmationId, importId: seeded.operation.id });

    await request(app.getHttpServer())
      .post(`${IMPORTS_BASE_PATH}/${seeded.operation.id}/confirmacion`)
      .set('Authorization', PRIMARY_TOKEN)
      .set('Idempotency-Key', `idem-sa09-empty-${randomUUID()}`)
      .set('X-Confirmation-Id', confirmationId)
      .send({ expectedVersion: 1, classes: [] })
      .expect(400);

    await request(app.getHttpServer())
      .post(`${IMPORTS_BASE_PATH}/${seeded.operation.id}/confirmacion`)
      .set('Authorization', PRIMARY_TOKEN)
      .set('Idempotency-Key', `idem-sa09-subj-${randomUUID()}`)
      .set('X-Confirmation-Id', confirmationId)
      .send({ expectedVersion: 1, classes: [buildValidClass({ subjectId: '' })] })
      .expect(400);

    await request(app.getHttpServer())
      .post(`${IMPORTS_BASE_PATH}/${seeded.operation.id}/confirmacion`)
      .set('Authorization', PRIMARY_TOKEN)
      .set('Idempotency-Key', `idem-sa09-tz-${randomUUID()}`)
      .set('X-Confirmation-Id', confirmationId)
      .send({ expectedVersion: 1, classes: [buildValidClass({ timeZone: 'UTC' })] })
      .expect(400);

    await request(app.getHttpServer())
      .post(`${IMPORTS_BASE_PATH}/${seeded.operation.id}/confirmacion`)
      .set('Authorization', PRIMARY_TOKEN)
      .set('Idempotency-Key', `idem-sa09-blank-${randomUUID()}`)
      .set('X-Confirmation-Id', confirmationId)
      .send({ expectedVersion: 1, classes: [buildValidClass({ title: '   ' })] })
      .expect(422);

    await request(app.getHttpServer())
      .post(`${IMPORTS_BASE_PATH}/${seeded.operation.id}/confirmacion`)
      .set('Authorization', PRIMARY_TOKEN)
      .set('Idempotency-Key', `idem-sa09-bounds-${randomUUID()}`)
      .set('X-Confirmation-Id', confirmationId)
      .send({
        expectedVersion: 1,
        classes: [buildValidClass({ endsOn: '2026-12-31' })],
      })
      .expect(422);

    expect(
      await prisma.academicLoad.count({
        where: { ownerId: seeded.owner.id, periodId: seeded.periodId },
      }),
    ).toBe(0);
  });

  it('should document both routes and their error codes in Swagger', async () => {
    const response = await request(app.getHttpServer())
      .get('/docs-json')
      .expect(200);

    const draftRoute =
      response.body.paths['/api/v1/syncacademia/importaciones/{importId}']?.get;
    const confirmRoute =
      response.body.paths[
        '/api/v1/syncacademia/importaciones/{importId}/confirmacion'
      ]?.post;

    expect(draftRoute?.operationId).toBe(
      ScheduleConfirmationOperationId.GET_IMPORT_DRAFT,
    );
    expect(confirmRoute?.operationId).toBe(
      ScheduleConfirmationOperationId.CONFIRM_SCHEDULE,
    );
    for (const status of ['200', '400', '401', '403', '404', '409', '422']) {
      expect(draftRoute?.responses?.[status]).toBeDefined();
      expect(confirmRoute?.responses?.[status]).toBeDefined();
    }
  });
});
