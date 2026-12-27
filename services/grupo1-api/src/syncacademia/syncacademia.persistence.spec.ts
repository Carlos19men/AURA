import { PrismaService } from '../prisma/prisma.service.js';
import { LocalConfirmationVerifierAdapter } from './infrastructure/adapters/local-confirmation-verifier.adapter.js';
import { LocalDocumentStorageAdapter } from './infrastructure/adapters/local-document-storage.adapter.js';
import { ResourceCatalogService } from './application/resource-catalog.service.js';
import { SyncacademiaService } from './application/syncacademia.service.js';
import { PrismaResourceCatalogRepository } from './infrastructure/persistence/prisma-resource-catalog.repository.js';
import { PrismaScheduleImportRepository } from './infrastructure/persistence/prisma-schedule-import.repository.js';
import {
  ReferenceKind,
  ResourceKind,
  ValidationScope,
} from './domain/syncacademia.enums.js';
import { CARACAS_TIME_ZONE } from './resource-catalog.constants.js';

const databaseSuite = process.env.DATABASE_URL ? describe : describe.skip;

databaseSuite('SyncAcademia persistence', () => {
  let prisma: PrismaService;

  beforeAll(async () => {
    prisma = new PrismaService();
    await prisma.$connect();
  });

  beforeEach(async () => {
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
        externalId: 'bib-sa03-001',
        resourceType: 'LIBRARY',
        name: 'Biblioteca Central',
        campus: 'Guayana',
        location: 'Campus principal',
        validFrom: new Date('2026-01-01T00:00:00.000Z'),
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
    const service = new SyncacademiaService(
      new PrismaScheduleImportRepository(prisma),
      storageDouble,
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
    expect(accepted.data.statusUrl).toBe(
      `/api/v1/syncacademia/operaciones/${accepted.data.operationId}`,
    );
    expect(accepted.meta.warnings).toEqual([
      expect.stringContaining('local_double'),
    ]);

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

  it('should persist, version, and filter expired resources via ResourceCatalogService when reconnecting to Prisma', async () => {
    const service = new ResourceCatalogService(
      new PrismaResourceCatalogRepository(prisma),
      new LocalConfirmationVerifierAdapter(),
      new LocalDocumentStorageAdapter(),
    );
    const adminActor = {
      actorId: 'fixture-admin-001',
      displayName: 'Fixture Admin',
      scopes: ['syncacademia:admin', 'syncacademia:write', 'syncacademia:read'],
      serviceId: 'platform-local-double',
      authMode: 'local_double' as const,
      correlationId: 'corr-sa13-persistence',
    };

    const created = await service.upsertResourceReference(
      'lab-sa13-001',
      {
        expectedVersion: 0,
        kind: ReferenceKind.RESOURCE,
        record: {
          resourceId: 'lab-sa13-001',
          kind: ResourceKind.LABORATORY,
          name: 'Laboratorio de Redes',
          campus: 'Guayana',
          location: 'Edificio Ingeniería',
          capacity: 24,
          capabilities: ['cisco', 'proyector'],
          weeklyWindows: [
            {
              dayOfWeek: 1,
              startLocalTime: '08:00',
              endLocalTime: '16:00',
              timeZone: CARACAS_TIME_ZONE,
            },
          ],
          conditions: ['Confirmar con el encargado.'],
          requiresOnSiteConfirmation: true,
          knownExceptions: [],
          source: {
            sourceId: 'src-sa13-001',
            title: 'Catálogo semilla',
            documentId: 'doc-sa13-001',
            version: 1,
            reviewedAt: '2026-12-20T10:00:00.000Z',
            validFrom: '2026-01-01',
            validUntil: '2027-12-31',
            validationScope: ValidationScope.PROJECT_REVIEW,
          },
        },
      },
      adminActor,
      {
        requestId: 'req-sa13-p1',
        idempotencyKey: 'idem-sa13-p1',
        confirmationId: 'conf-sa13-p1',
      },
    );

    await service.upsertResourceReference(
      'lab-sa13-expired',
      {
        expectedVersion: 0,
        kind: ReferenceKind.RESOURCE,
        record: {
          resourceId: 'lab-sa13-expired',
          kind: ResourceKind.LABORATORY,
          name: 'Laboratorio Antiguo',
          campus: 'Guayana',
          location: 'Edificio Antiguo',
          capacity: 20,
          capabilities: ['cisco'],
          weeklyWindows: [
            {
              dayOfWeek: 2,
              startLocalTime: '08:00',
              endLocalTime: '12:00',
              timeZone: CARACAS_TIME_ZONE,
            },
          ],
          conditions: [],
          requiresOnSiteConfirmation: true,
          knownExceptions: [],
          source: {
            sourceId: 'src-sa13-expired',
            title: 'Catálogo vencido',
            documentId: null,
            version: 1,
            reviewedAt: '2025-01-01T10:00:00.000Z',
            validFrom: '2025-01-01',
            validUntil: '2025-12-31',
            validationScope: ValidationScope.PROJECT_REVIEW,
          },
        },
      },
      adminActor,
      {
        requestId: 'req-sa13-p2',
        idempotencyKey: 'idem-sa13-p2',
        confirmationId: 'conf-sa13-p2',
      },
    );

    await prisma.$disconnect();
    prisma = new PrismaService();
    await prisma.$connect();

    const reloadedService = new ResourceCatalogService(
      new PrismaResourceCatalogRepository(prisma),
      new LocalConfirmationVerifierAdapter(),
      new LocalDocumentStorageAdapter(),
    );
    const listed = await reloadedService.listResources(
      { kind: ResourceKind.LABORATORY, campus: 'Guayana' },
      'req-sa13-list',
    );

    expect(created.data.version).toBe(1);
    expect(listed.data.items).toHaveLength(1);
    expect(listed.data.items[0]?.resourceId).toBe('lab-sa13-001');
    expect(listed.data.items[0]?.capacity).toBe(24);
    expect(listed.meta.warnings.length).toBeGreaterThanOrEqual(2);
  });
});
