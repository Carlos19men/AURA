import { PrismaService } from '../prisma/prisma.service.js';
import { LocalDocumentStorageAdapter } from './infrastructure/adapters/local-document-storage.adapter.js';
import { SyncacademiaService } from './application/syncacademia.service.js';
import { ImportOperationRunnerService } from './application/import-operation-runner.service.js';
import { PdfValidationService } from './application/pdf-validation.service.js';
import { PdfValidationConfig } from './infrastructure/config/pdf-validation.config.js';
import { PrismaScheduleImportRepository } from './infrastructure/persistence/prisma-schedule-import.repository.js';

const databaseSuite = process.env.DATABASE_URL ? describe : describe.skip;

databaseSuite('SyncAcademia persistence', () => {
  let prisma: PrismaService;

  beforeAll(async () => {
    prisma = new PrismaService();
    await prisma.$connect();
  });

  beforeEach(async () => {
    await prisma.scheduleConfirmationIdempotencyKey.deleteMany();
    await prisma.academicLoadClass.deleteMany();
    await prisma.academicLoad.deleteMany();
    await prisma.importOperation.deleteMany();
    await prisma.academicEvent.deleteMany();
    await prisma.resourceAvailability.deleteMany();
    await prisma.referenceIdempotencyKey.deleteMany();
    await prisma.course.deleteMany();
    await prisma.institutionalResource.deleteMany();
    await prisma.academicSource.deleteMany();
    await prisma.academicPeriod.deleteMany();
    await prisma.academicOwner.deleteMany();
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it('should persist the academic model and its source traceability when reconnecting to Prisma', async () => {
    const owner = await prisma.academicOwner.create({
      data: {
        externalId: 'student-sa03-001',
        displayName: 'Student SA03',
      },
    });
    const period = await prisma.academicPeriod.create({
      data: {
        externalId: 'period-sa03-2026-1',
        name: '2026-1',
        startsAt: new Date('2026-01-12T00:00:00.000Z'),
        endsAt: new Date('2026-07-31T23:59:59.000Z'),
        status: 'ACTIVE',
      },
    });
    const pdfSource = await prisma.academicSource.create({
      data: {
        sourceType: 'PDF',
        documentId: 'schedule-sa03-001',
        uploadedBy: owner.externalId,
        metadata: { pages: 2, synthetic: true },
      },
    });
    const course = await prisma.course.create({
      data: {
        subjectId: 'subject-calculo-1',
        courseOfferingId: 'offering-sa03-001',
        name: 'Cálculo I',
        section: 'A',
        periodId: period.id,
        ownerId: owner.id,
      },
    });
    await prisma.academicEvent.create({
      data: {
        ownerId: owner.id,
        periodId: period.id,
        courseId: course.id,
        eventType: 'CLASS',
        title: 'Cálculo I',
        startsAt: new Date('2026-01-12T08:00:00.000Z'),
        endsAt: new Date('2026-01-12T10:00:00.000Z'),
        location: 'Aula 201',
        sourceId: pdfSource.id,
        dedupeKey: 'student-sa03-001|period-sa03-2026-1|class-2026-01-12-0800',
      },
    });
    const manualSource = await prisma.academicSource.create({
      data: {
        sourceType: 'MANUAL',
        documentId: 'library-manual-sa03-001',
      },
    });
    const resource = await prisma.institutionalResource.create({
      data: {
        resourceType: 'LIBRARY',
        name: 'Biblioteca Central',
        location: 'Campus principal',
        status: 'REQUIRES_CONFIRMATION',
      },
    });
    await prisma.resourceAvailability.create({
      data: {
        resourceId: resource.id,
        dayOfWeek: 1,
        opensAt: new Date('1970-01-01T08:00:00.000Z'),
        closesAt: new Date('1970-01-01T18:00:00.000Z'),
        validFrom: new Date('2026-01-01T00:00:00.000Z'),
        extraordinaryWarning: true,
        sourceId: manualSource.id,
      },
    });
    const operation = await prisma.importOperation.create({
      data: {
        sourceId: pdfSource.id,
        operationType: 'SCHEDULE_IMPORT',
      },
    });
    await prisma.importOperation.update({
      where: { id: operation.id },
      data: {
        status: 'SUCCEEDED',
        startedAt: new Date('2026-01-01T12:00:00.000Z'),
        completedAt: new Date('2026-01-01T12:00:05.000Z'),
      },
    });

    await prisma.$disconnect();
    prisma = new PrismaService();
    await prisma.$connect();

    const persisted = await prisma.academicOwner.findUnique({
      where: { id: owner.id },
      include: {
        courses: { include: { period: true, events: true } },
        events: { include: { source: true, period: true } },
      },
    });
    const persistedAvailability = await prisma.resourceAvailability.findFirst({
      where: { resourceId: resource.id },
      include: { source: true, resource: true },
    });
    const persistedOperation = await prisma.importOperation.findUnique({
      where: { id: operation.id },
    });

    expect(persisted?.courses[0]?.period.externalId).toBe('period-sa03-2026-1');
    expect(persisted?.courses[0]?.events[0]?.eventType).toBe('CLASS');
    expect(persisted?.events[0]?.source?.sourceType).toBe('PDF');
    expect(persistedAvailability?.resource.resourceType).toBe('LIBRARY');
    expect(persistedAvailability?.extraordinaryWarning).toBe(true);
    expect(persistedAvailability?.source?.sourceType).toBe('MANUAL');
    expect(persistedOperation?.status).toBe('SUCCEEDED');
  });

  it('should keep events isolated between academic owners when querying by ownerId', async () => {
    const owner = await prisma.academicOwner.create({
      data: { externalId: 'student-sa03-owner-a' },
    });
    const otherOwner = await prisma.academicOwner.create({
      data: { externalId: 'student-sa03-owner-b' },
    });
    const period = await prisma.academicPeriod.create({
      data: {
        externalId: 'period-sa03-isolation',
        name: '2026-1 isolation',
        startsAt: new Date('2026-01-12T00:00:00.000Z'),
        endsAt: new Date('2026-07-31T23:59:59.000Z'),
        status: 'ACTIVE',
      },
    });

    const event = await prisma.academicEvent.create({
      data: {
        ownerId: owner.id,
        periodId: period.id,
        eventType: 'STUDY',
        title: 'Bloque privado',
        startsAt: new Date('2026-01-13T08:00:00.000Z'),
        endsAt: new Date('2026-01-13T09:00:00.000Z'),
        dedupeKey: 'student-sa03-owner-a|private-study-0800',
      },
    });

    const ownerResult = await prisma.academicEvent.findFirst({
      where: { id: event.id, ownerId: owner.id },
    });
    const otherOwnerResult = await prisma.academicEvent.findFirst({
      where: { id: event.id, ownerId: otherOwner.id },
    });

    expect(ownerResult?.id).toBe(event.id);
    expect(otherOwnerResult).toBeNull();
  });

  it('should persist a schedule import reception via SyncacademiaService when using the local storage double', async () => {
    const period = await prisma.academicPeriod.create({
      data: {
        externalId: 'period-sa04-2026-1',
        name: '2026-1',
        startsAt: new Date('2026-01-12T00:00:00.000Z'),
        endsAt: new Date('2026-07-31T23:59:59.000Z'),
        status: 'ACTIVE',
      },
    });

    const storageDouble = new LocalDocumentStorageAdapter();
    const scheduleJob = vi.fn();
    const runner = {
      scheduleJob,
    } as unknown as ImportOperationRunnerService;
    const service = new SyncacademiaService(
      new PrismaScheduleImportRepository(prisma),
      storageDouble,
      new PdfValidationService(new PdfValidationConfig()),
      runner,
    );

    const accepted = await service.receiveScheduleImport(
      {
        documentId: 'doc-horario-2026-01',
        periodId: period.name,
        purpose: 'academic_schedule_import',
        declaredFormat: 'application/pdf',
        metadata: { originalFileName: 'horario-sa04.pdf' },
      },
      {
        actorId: 'fixture-student-001',
        displayName: 'Student SA04',
        scopes: ['syncacademia:write', 'syncacademia:read'],
        serviceId: 'platform-local-double',
        authMode: 'local_double',
        correlationId: 'corr-sa04-persistence',
      },
      {
        requestId: 'req-sa04-persistence-001',
        idempotencyKey: 'idem-sa04-persistence-001',
      },
    );

    expect(accepted.data.status).toBe('queued');
    expect(scheduleJob).toHaveBeenCalledOnce();
    expect(accepted.data.statusUrl).toBe(
      `/api/v1/syncacademia/operaciones/${accepted.data.operationId}`,
    );
    expect(accepted.meta.warnings).toEqual(
      expect.arrayContaining([
        expect.stringContaining('local_double'),
        expect.stringContaining('UNVERIFIED_SOURCE'),
      ]),
    );

    const replayed = await service.receiveScheduleImport(
      {
        documentId: 'doc-horario-2026-01',
        periodId: period.name,
        purpose: 'academic_schedule_import',
        declaredFormat: 'application/pdf',
      },
      {
        actorId: 'fixture-student-001',
        displayName: 'Student SA04',
        scopes: ['syncacademia:write', 'syncacademia:read'],
        serviceId: 'platform-local-double',
        authMode: 'local_double',
        correlationId: 'corr-sa04-persistence',
      },
      {
        requestId: 'req-sa04-persistence-002',
        idempotencyKey: 'idem-sa04-persistence-001',
      },
    );

    expect(replayed.data.operationId).toBe(accepted.data.operationId);

    await prisma.$disconnect();
    prisma = new PrismaService();
    await prisma.$connect();

    const persistedOperation = await prisma.importOperation.findUnique({
      where: { id: accepted.data.operationId },
      include: {
        source: true,
        owner: true,
        period: true,
      },
    });

    expect(persistedOperation).not.toBeNull();
    expect(persistedOperation?.status).toBe('QUEUED');
    expect(persistedOperation?.operationType).toBe('SCHEDULE_IMPORT');
    expect(persistedOperation?.purpose).toBe('academic_schedule_import');
    expect(persistedOperation?.declaredFormat).toBe('application/pdf');
    expect(persistedOperation?.idempotencyKey).toBe('idem-sa04-persistence-001');
    expect(persistedOperation?.requestId).toBe('req-sa04-persistence-001');
    expect(persistedOperation?.owner?.externalId).toBe('fixture-student-001');
    expect(persistedOperation?.period?.id).toBe(period.id);
    expect(persistedOperation?.source.documentId).toBe('doc-horario-2026-01');
    expect(persistedOperation?.source.metadata).toMatchObject({
      storageMode: 'local_double',
      declaredFormat: 'application/pdf',
      actualMimeType: 'application/pdf',
      declaredMetadata: { originalFileName: 'horario-sa04.pdf' },
    });
  });
});
