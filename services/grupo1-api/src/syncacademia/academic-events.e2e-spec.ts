import { type INestApplication, Logger } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { AcademicEventOutboxStatus } from '@prisma/client';
import { Ajv } from 'ajv';
import * as addFormatsModule from 'ajv-formats';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { vi } from 'vitest';
import { AppModule } from '../app.module.js';
import { PrismaService } from '../prisma/prisma.service.js';
import {
  AcademicEventFailureCode,
  AcademicEventType,
  DELIVERY_WINDOW_MS,
  EVENT_RETENTION_MS,
  RETRY_MAX_DELAY_MS,
} from './academic-event.constants.js';
import { AcademicEventDispatcherService } from './application/academic-event-dispatcher.service.js';
import {
  ACADEMIC_EVENT_TRANSPORT_PORT,
  type AcademicEventTransportPort,
} from './application/ports/academic-event-transport.port.js';
import type { AcademicEventEnvelope } from './domain/academic-event.types.js';
import {
  AcademicEvaluationState,
  AcademicResourceKind,
  ReferenceKind,
  ResourceValidationScope,
  ScheduleClassModality,
} from './domain/syncacademia.enums.js';
import { ACADEMIC_TIMEZONE } from './syncacademia.constants.js';

const databaseSuite = process.env.DATABASE_URL ? describe : describe.skip;

const ASYNCAPI_PATH = resolve(
  import.meta.dirname,
  '../../../../contracts/grupo1/grupo1.asyncapi.json',
);
const BASE_PATH = '/api/v1/syncacademia';
const ADMIN_TOKEN = 'Bearer local-admin-001';
const STUDENT_TOKEN = 'Bearer local-student-001';
const STUDENT_ID = 'fixture-student-001';
const SYNTHETIC_JWT = 'eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiJzeW50aCJ9.c2lnbmF0dXJl';
const PRIVATE_TEXT = 'Contenido sintético que no debe viajar';
const SUBJECT_ID = 'subject-sa16';
const EVALUATION_ID = 'eval-sa16-01';
const DATE_ID = 'date-sa16-01';
const RESOURCE_ID = 'lab-sa16-01';
const PERIOD_ID = 'period-sa16-01';

/** In-memory transport: it proves the port, not a real broker. */
class SyntheticTransport implements AcademicEventTransportPort {
  readonly messages: AcademicEventEnvelope[] = [];
  isAvailable = true;

  async publish(envelope: AcademicEventEnvelope): Promise<void> {
    if (!this.isAvailable) {
      throw new Error('Synthetic broker outage');
    }
    this.messages.push(JSON.parse(JSON.stringify(envelope)) as AcademicEventEnvelope);
  }
}

/** Synthetic ChronoStudy consumer: an event only marks its snapshot as stale. */
class SyntheticChronoStudyConsumer {
  invalidations = 0;
  isSnapshotStale = false;
  private readonly seenEventIds = new Set<string>();
  private readonly latestVersions = new Map<string, number>();

  receive(event: AcademicEventEnvelope): 'invalidated' | 'duplicate' | 'outdated' {
    if (this.seenEventIds.has(event.eventId)) {
      return 'duplicate';
    }
    this.seenEventIds.add(event.eventId);

    const key = `${event.type}:${event.resourceId}`;
    if (event.resourceVersion < (this.latestVersions.get(key) ?? 0)) {
      return 'outdated';
    }
    this.latestVersions.set(key, event.resourceVersion);
    this.isSnapshotStale = true;
    this.invalidations += 1;
    return 'invalidated';
  }
}

function buildSource() {
  return {
    sourceId: 'src-sa16',
    title: PRIVATE_TEXT,
    documentId: null,
    version: 1,
    reviewedAt: '2020-01-01T00:00:00.000Z',
    validFrom: '2026-01-01',
    validUntil: null,
    validationScope: ResourceValidationScope.PROJECT_REVIEW,
  };
}

function buildEvaluation(expectedVersion = 0) {
  return {
    expectedVersion,
    kind: ReferenceKind.EVALUATION,
    record: {
      evaluationId: EVALUATION_ID,
      subjectId: SUBJECT_ID,
      courseOfferingId: 'off-sa16',
      periodId: PERIOD_ID,
      title: PRIVATE_TEXT,
      dueAt: '2026-02-10T14:00:00.000Z',
      kind: 'exam',
      weightPercent: 25,
      state: AcademicEvaluationState.SCHEDULED,
      version: expectedVersion + 1,
      source: buildSource(),
    },
  };
}

function buildAcademicDate() {
  return {
    expectedVersion: 0,
    kind: ReferenceKind.ACADEMIC_DATE,
    record: {
      academicDateId: DATE_ID,
      title: PRIVATE_TEXT,
      startAt: '2026-02-01T00:00:00.000Z',
      endAt: '2026-02-02T00:00:00.000Z',
      campus: 'Guayana',
      nonTeaching: true,
      source: buildSource(),
    },
  };
}

function buildResource() {
  return {
    expectedVersion: 0,
    kind: ReferenceKind.RESOURCE,
    record: {
      resourceId: RESOURCE_ID,
      kind: AcademicResourceKind.LABORATORY,
      name: PRIVATE_TEXT,
      campus: 'Guayana',
      location: 'Edificio sintético',
      capacity: 10,
      capabilities: [],
      weeklyWindows: [
        {
          dayOfWeek: 1,
          startLocalTime: '08:00',
          endLocalTime: '10:00',
          timeZone: ACADEMIC_TIMEZONE,
        },
      ],
      conditions: [],
      knownExceptions: [],
      requiresOnSiteConfirmation: true,
      source: buildSource(),
    },
  };
}

function buildSchedule() {
  return {
    expectedVersion: 1,
    classes: [
      {
        subjectId: SUBJECT_ID,
        courseOfferingId: 'off-sa16',
        title: PRIVATE_TEXT,
        dayOfWeek: 1,
        startLocalTime: '08:00',
        endLocalTime: '10:00',
        timeZone: ACADEMIC_TIMEZONE,
        startsOn: '2026-01-12',
        endsOn: '2026-02-15',
        room: 'Aula 1',
        teacher: PRIVATE_TEXT,
        modality: ScheduleClassModality.IN_PERSON,
      },
    ],
  };
}

function compileContractValidators() {
  const contract = JSON.parse(readFileSync(ASYNCAPI_PATH, 'utf8')) as {
    components: {
      schemas: Record<string, { properties: { type: { const: string } } }>;
    };
  };
  const ajv = new Ajv({ strict: false, allErrors: true });
  // ajv-formats is CommonJS, so its callable lives under `default`.
  (addFormatsModule.default as unknown as (instance: Ajv) => void)(ajv);
  return new Map(
    Object.values(contract.components.schemas).map((schema) => [
      schema.properties.type.const,
      ajv.compile(schema),
    ]),
  );
}

databaseSuite('SyncAcademia versioned academic events E2E (SA-16)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let dispatcher: AcademicEventDispatcherService;
  let transport: SyntheticTransport;
  const validators = compileContractValidators();

  const putReference = (
    referenceId: string,
    payload: object,
    headers: Record<string, string> = {},
  ) =>
    request(app.getHttpServer())
      .put(`${BASE_PATH}/referencias/${referenceId}`)
      .set({
        Authorization: ADMIN_TOKEN,
        'Idempotency-Key': randomUUID(),
        'X-Confirmation-Id': `conf-${randomUUID()}`,
        ...headers,
      })
      .send(payload);

  async function cleanup(): Promise<void> {
    const referenceIds = [EVALUATION_ID, DATE_ID, RESOURCE_ID];
    const period = { externalId: PERIOD_ID };
    await prisma.academicEventOutbox.deleteMany();
    await prisma.referenceIdempotencyKey.deleteMany({
      where: { referenceId: { in: referenceIds } },
    });
    await prisma.academicEvaluation.deleteMany({
      where: { externalId: EVALUATION_ID },
    });
    await prisma.academicDateReference.deleteMany({
      where: { externalId: DATE_ID },
    });
    await prisma.institutionalResource.deleteMany({
      where: { externalId: RESOURCE_ID },
    });
    await prisma.scheduleConfirmationIdempotencyKey.deleteMany({
      where: { periodExternalId: PERIOD_ID },
    });
    await prisma.academicLoad.deleteMany({ where: { period } });
    await prisma.importOperation.deleteMany({ where: { period } });
    await prisma.academicPeriod.deleteMany({ where: period });
  }

  async function seedScheduleImport(): Promise<string> {
    const operation = await prisma.importOperation.create({
      data: {
        operationType: 'SCHEDULE_IMPORT',
        status: 'NEEDS_INPUT',
        purpose: 'academic_schedule_import',
        declaredFormat: 'application/pdf',
        requestId: 'req-sa16-import',
        metadata: {},
        completedAt: new Date(),
        source: {
          create: { sourceType: 'PDF', documentId: 'doc-sa16', uploadedBy: STUDENT_ID },
        },
        owner: {
          connectOrCreate: {
            where: { externalId: STUDENT_ID },
            create: { externalId: STUDENT_ID },
          },
        },
        period: {
          create: {
            externalId: PERIOD_ID,
            name: PERIOD_ID,
            startsAt: new Date('2026-01-12T00:00:00.000Z'),
            endsAt: new Date('2026-02-15T23:59:59.000Z'),
            status: 'ACTIVE',
          },
        },
      },
    });
    return operation.id;
  }

  const confirmSchedule = (importId: string) =>
    request(app.getHttpServer())
      .post(`${BASE_PATH}/importaciones/${importId}/confirmacion`)
      .set('Authorization', STUDENT_TOKEN)
      .set('Idempotency-Key', randomUUID())
      .set('X-Confirmation-Id', `conf-${randomUUID()}`)
      .set('X-Correlation-Id', 'req-sa16-load')
      .send(buildSchedule());

  beforeAll(async () => {
    transport = new SyntheticTransport();
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(ACADEMIC_EVENT_TRANSPORT_PORT)
      .useValue(transport)
      .compile();
    app = moduleRef.createNestApplication();
    await app.init();
    prisma = moduleRef.get(PrismaService);
    dispatcher = moduleRef.get(AcademicEventDispatcherService);
  });

  beforeEach(async () => {
    vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    transport.messages.length = 0;
    transport.isAvailable = true;
    await cleanup();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  afterAll(async () => {
    await cleanup();
    await app.close();
  });

  it('should publish one contract event per persisted change when it is dispatched', async () => {
    const importId = await seedScheduleImport();
    const load = await confirmSchedule(importId).expect(200);
    await putReference(EVALUATION_ID, buildEvaluation(), {
      'X-Correlation-Id': 'req-sa16-eval',
    }).expect(200);
    await putReference(DATE_ID, buildAcademicDate()).expect(200);
    await putReference(RESOURCE_ID, buildResource()).expect(200);
    expect(transport.messages).toHaveLength(0);

    const published = await dispatcher.dispatchDueEvents();

    expect(published).toBe(4);
    expect(transport.messages).toMatchObject([
      {
        type: AcademicEventType.LOAD_UPDATED,
        resourceId: load.body.data.loadId,
        resourceVersion: 1,
        correlationId: 'req-sa16-load',
        data: { ownerId: STUDENT_ID, operationId: importId },
      },
      {
        type: AcademicEventType.EVALUATION_UPDATED,
        resourceId: EVALUATION_ID,
        resourceVersion: 1,
        correlationId: 'req-sa16-eval',
        data: { ownerId: null, operationId: null },
      },
      { type: AcademicEventType.CALENDAR_UPDATED, resourceId: DATE_ID },
      { type: AcademicEventType.RESOURCE_UPDATED, resourceId: RESOURCE_ID },
    ]);
    for (const message of transport.messages) {
      const validate = validators.get(message.type);
      expect(validate?.(message), JSON.stringify(validate?.errors)).toBe(true);
    }
    expect(JSON.stringify(transport.messages)).not.toContain(PRIVATE_TEXT);
    expect(await dispatcher.dispatchDueEvents()).toBe(0);
  });

  it('should let ChronoStudy detect duplicates and old versions, then recover by HTTP', async () => {
    await confirmSchedule(await seedScheduleImport()).expect(200);
    await putReference(EVALUATION_ID, buildEvaluation()).expect(200);
    await putReference(EVALUATION_ID, buildEvaluation(1)).expect(200);
    await dispatcher.dispatchDueEvents();
    const [versionOne, versionTwo] = transport.messages.filter(
      (message) => message.type === AcademicEventType.EVALUATION_UPDATED,
    );
    const consumer = new SyntheticChronoStudyConsumer();

    expect(consumer.receive(versionTwo)).toBe('invalidated');
    expect(consumer.receive(versionTwo)).toBe('duplicate');
    expect(consumer.receive(versionOne)).toBe('outdated');

    expect(consumer.invalidations).toBe(1);
    expect(consumer.isSnapshotStale).toBe(true);
    const current = await request(app.getHttpServer())
      .get(`${BASE_PATH}/evaluaciones/${versionTwo.resourceId}`)
      .set('Authorization', STUDENT_TOKEN)
      .expect(200);
    expect(current.body.data.version).toBe(versionTwo.resourceVersion);
  });

  it('should not record events when a write is rejected or replayed', async () => {
    const idempotent = {
      'Idempotency-Key': randomUUID(),
      'X-Confirmation-Id': 'conf-sa16-replay',
    };
    await putReference(EVALUATION_ID, buildEvaluation(), idempotent).expect(200);
    await putReference(EVALUATION_ID, buildEvaluation(), idempotent).expect(200);
    await putReference(EVALUATION_ID, buildEvaluation()).expect(409);

    expect(await prisma.academicEventOutbox.count()).toBe(1);
  });

  it('should roll back the change when its event cannot be recorded', async () => {
    await prisma.$executeRawUnsafe(
      'ALTER TABLE academic_event_outbox ADD CONSTRAINT sa16_reject CHECK (false) NOT VALID',
    );
    try {
      await putReference(EVALUATION_ID, buildEvaluation()).expect(500);
    } finally {
      await prisma.$executeRawUnsafe(
        'ALTER TABLE academic_event_outbox DROP CONSTRAINT sa16_reject',
      );
    }

    const saved = await prisma.academicEvaluation.count({
      where: { externalId: EVALUATION_ID },
    });
    expect(saved).toBe(0);
  });

  it('should keep the change and deliver the same event later when the broker is down', async () => {
    transport.isAvailable = false;
    await putReference(EVALUATION_ID, buildEvaluation()).expect(200);
    expect(await dispatcher.dispatchDueEvents()).toBe(0);
    const pending = await prisma.academicEventOutbox.findFirstOrThrow();
    expect(pending).toMatchObject({
      status: AcademicEventOutboxStatus.PENDING,
      attempts: 1,
      failureCode: AcademicEventFailureCode.TRANSPORT_ERROR,
    });

    transport.isAvailable = true;
    const retryAt = new Date(Date.now() + RETRY_MAX_DELAY_MS);
    expect(await dispatcher.dispatchDueEvents(retryAt)).toBe(1);

    expect(transport.messages[0]?.eventId).toBe(pending.eventId);
  });

  it('should send each event once when two dispatchers run at the same time', async () => {
    await putReference(EVALUATION_ID, buildEvaluation()).expect(200);
    await putReference(DATE_ID, buildAcademicDate()).expect(200);

    await Promise.all([dispatcher.dispatchDueEvents(), dispatcher.dispatchDueEvents()]);

    expect(transport.messages).toHaveLength(2);
  });

  it('should never publish a token received as correlation id', async () => {
    await putReference(EVALUATION_ID, buildEvaluation(), {
      'X-Correlation-Id': SYNTHETIC_JWT,
    }).expect(200);

    await dispatcher.dispatchDueEvents();

    expect(transport.messages).toHaveLength(1);
    expect(JSON.stringify(transport.messages)).not.toContain(SYNTHETIC_JWT);
  });

  it('should fail undelivered events after a day and purge the log after a week', async () => {
    await putReference(EVALUATION_ID, buildEvaluation()).expect(200);

    await dispatcher.runMaintenance(new Date(Date.now() + DELIVERY_WINDOW_MS + 1_000));
    expect(await prisma.academicEventOutbox.findFirstOrThrow()).toMatchObject({
      status: AcademicEventOutboxStatus.FAILED,
      failureCode: AcademicEventFailureCode.DELIVERY_WINDOW_EXPIRED,
    });

    await dispatcher.runMaintenance(new Date(Date.now() + EVENT_RETENTION_MS + 1_000));
    expect(await prisma.academicEventOutbox.count()).toBe(0);
  });
});
