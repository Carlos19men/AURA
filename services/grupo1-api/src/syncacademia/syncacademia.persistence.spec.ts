import { PrismaService } from '../syncnotes/prisma.service.js';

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
    await prisma.course.deleteMany();
    await prisma.institutionalResource.deleteMany();
    await prisma.academicSource.deleteMany();
    await prisma.academicPeriod.deleteMany();
    await prisma.academicOwner.deleteMany();
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it('persists the academic model and its source traceability', async () => {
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

  it('keeps events isolated between academic owners', async () => {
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
});
