import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();
const SEEDED_RESOURCE_VERSION = 1;

const TEST_PERIOD_START = new Date('2026-01-12T00:00:00.000Z');
const TEST_PERIOD_END = new Date('2027-06-30T23:59:59.000Z');
const RENEWED_VALID_FROM = new Date('2026-01-01T00:00:00.000Z');
const RENEWED_VALID_UNTIL = new Date('2027-12-31T23:59:59.000Z');
const EXPIRED_VALID_FROM = new Date('2025-01-01T00:00:00.000Z');
const EXPIRED_VALID_UNTIL = new Date('2025-12-31T23:59:59.000Z');
const EXPIRED_RESOURCE_ID = '00000000-0000-4000-8000-000000000112';
const EXPIRED_AVAILABILITY_ID = '00000000-0000-4000-8000-000000000113';

const owner = await prisma.owner.upsert({
  where: { externalId: 'fixture-owner-001' },
  update: {},
  create: {
    externalId: 'fixture-owner-001',
    displayName: 'Fixture Owner',
  },
});

const material = await prisma.studyMaterial.upsert({
  where: { id: '00000000-0000-4000-8000-000000000001' },
  update: {
    subjectId: 'subject-calculo-1',
    periodId: 'period-2026-1',
    visibility: 'PRIVATE',
  },
  create: {
    id: '00000000-0000-4000-8000-000000000001',
    ownerId: owner.id,
    subjectId: 'subject-calculo-1',
    periodId: 'period-2026-1',
    title: 'Apuntes sintéticos de Cálculo I',
    visibility: 'PRIVATE',
    sources: {
      create: {
        sourceType: 'UPLOAD',
        label: 'fixture-synthetic',
        reference: 'fixture-document-001',
      },
    },
    versions: {
      create: {
        versionNumber: 1,
        status: 'READY',
        blocks: {
          create: {
            ordinal: 0,
            blockType: 'TEXT',
            text: 'Límite de una función...',
            sourceLocator: { page: 2 },
          },
        },
      },
    },
  },
});

console.log(`Seeded private material ${material.id} for owner ${owner.id}`);

const academicOwner = await prisma.academicOwner.upsert({
  where: { externalId: 'fixture-student-001' },
  update: { displayName: 'Fixture Student' },
  create: {
    externalId: 'fixture-student-001',
    displayName: 'Fixture Student',
  },
});

const academicPeriod = await prisma.academicPeriod.upsert({
  where: { externalId: 'period-2026-1' },
  update: {
    name: '2026-1',
    startsAt: TEST_PERIOD_START,
    endsAt: TEST_PERIOD_END,
    status: 'ACTIVE',
  },
  create: {
    externalId: 'period-2026-1',
    name: '2026-1',
    startsAt: TEST_PERIOD_START,
    endsAt: TEST_PERIOD_END,
    status: 'ACTIVE',
  },
});

const academicSource = await prisma.academicSource.upsert({
  where: { id: '00000000-0000-4000-8000-000000000101' },
  update: {
    sourceType: 'PDF',
    documentId: 'fixture-schedule-001',
    uploadedBy: academicOwner.externalId,
  },
  create: {
    id: '00000000-0000-4000-8000-000000000101',
    sourceType: 'PDF',
    documentId: 'fixture-schedule-001',
    uploadedBy: academicOwner.externalId,
    metadata: { pages: 1, synthetic: true },
  },
});

const course = await prisma.course.upsert({
  where: { id: '00000000-0000-4000-8000-000000000102' },
  update: {
    subjectId: 'subject-calculo-1',
    courseOfferingId: 'offering-calculo-1-2026-1-a',
    name: 'Cálculo I',
    section: 'A',
    periodId: academicPeriod.id,
    ownerId: academicOwner.id,
  },
  create: {
    id: '00000000-0000-4000-8000-000000000102',
    subjectId: 'subject-calculo-1',
    courseOfferingId: 'offering-calculo-1-2026-1-a',
    name: 'Cálculo I',
    section: 'A',
    periodId: academicPeriod.id,
    ownerId: academicOwner.id,
  },
});

await prisma.academicEvent.upsert({
  where: { id: '00000000-0000-4000-8000-000000000103' },
  update: {
    ownerId: academicOwner.id,
    periodId: academicPeriod.id,
    courseId: course.id,
    eventType: 'CLASS',
    title: 'Cálculo I',
    startsAt: new Date('2026-01-12T08:00:00.000Z'),
    endsAt: new Date('2026-01-12T10:00:00.000Z'),
    location: 'Aula 201',
    sourceId: academicSource.id,
    status: 'ACTIVE',
  },
  create: {
    id: '00000000-0000-4000-8000-000000000103',
    ownerId: academicOwner.id,
    periodId: academicPeriod.id,
    courseId: course.id,
    eventType: 'CLASS',
    title: 'Cálculo I',
    startsAt: new Date('2026-01-12T08:00:00.000Z'),
    endsAt: new Date('2026-01-12T10:00:00.000Z'),
    location: 'Aula 201',
    sourceId: academicSource.id,
    dedupeKey: 'fixture-student-001|period-2026-1|calculo-2026-01-12-0800',
  },
});

const manualSource = await prisma.academicSource.upsert({
  where: { id: '00000000-0000-4000-8000-000000000105' },
  update: {
    sourceType: 'MANUAL',
    documentId: 'fixture-library-manual-001',
    metadata: { synthetic: true, scope: 'project_review' },
  },
  create: {
    id: '00000000-0000-4000-8000-000000000105',
    sourceType: 'MANUAL',
    documentId: 'fixture-library-manual-001',
    metadata: { synthetic: true, scope: 'project_review' },
  },
});

/** Returns true when an administrator already edited a seeded resource. */
async function isMaintainedByAdmin(resourceId) {
  const current = await prisma.institutionalResource.findUnique({
    where: { id: resourceId },
    select: { version: true },
  });
  return current !== null && current.version > SEEDED_RESOURCE_VERSION;
}

/** Seeds a resource without overwriting later administrative changes. */
async function seedResource(args) {
  const { id } = args.where;
  return (await isMaintainedByAdmin(id))
    ? { id }
    : prisma.institutionalResource.upsert(args);
}

/** Seeds a weekly window unless an administrator owns the resource schedule. */
async function seedAvailability(args) {
  if (!(await isMaintainedByAdmin(args.create.resourceId))) {
    await prisma.resourceAvailability.upsert(args);
  }
}

const resource = await seedResource({
  where: { id: '00000000-0000-4000-8000-000000000104' },
  update: {
    resourceType: 'LIBRARY',
    name: 'Biblioteca Central',
    campus: 'Guayana',
    location: 'Edificio de Biblioteca, Campus Principal',
    capacity: 120,
    capabilities: ['consulta_sala', 'prestamo_libros', 'wifi'],
    conditions: [
      'Presentar carnet institucional vigente.',
      'Confirmar horario presencialmente antes de asistir.',
    ],
    knownExceptions: [],
    requiresOnSiteConfirmation: true,
    version: 1,
    sourceId: manualSource.id,
    sourceTitle: 'Guía referencial de servicios de biblioteca (fixture)',
    validationScope: 'project_review',
    reviewedAt: new Date('2026-01-10T14:00:00.000Z'),
    reviewedBy: 'equipo-aura',
    validFrom: RENEWED_VALID_FROM,
    validUntil: RENEWED_VALID_UNTIL,
    status: 'REQUIRES_CONFIRMATION',
  },
  create: {
    id: '00000000-0000-4000-8000-000000000104',
    resourceType: 'LIBRARY',
    name: 'Biblioteca Central',
    campus: 'Guayana',
    location: 'Edificio de Biblioteca, Campus Principal',
    capacity: 120,
    capabilities: ['consulta_sala', 'prestamo_libros', 'wifi'],
    conditions: [
      'Presentar carnet institucional vigente.',
      'Confirmar horario presencialmente antes de asistir.',
    ],
    knownExceptions: [],
    requiresOnSiteConfirmation: true,
    version: 1,
    sourceId: manualSource.id,
    sourceTitle: 'Guía referencial de servicios de biblioteca (fixture)',
    validationScope: 'project_review',
    reviewedAt: new Date('2026-01-10T14:00:00.000Z'),
    reviewedBy: 'equipo-aura',
    validFrom: RENEWED_VALID_FROM,
    validUntil: RENEWED_VALID_UNTIL,
    status: 'REQUIRES_CONFIRMATION',
  },
});

await seedAvailability({
  where: { id: '00000000-0000-4000-8000-000000000106' },
  update: {
    resourceId: resource.id,
    dayOfWeek: 1,
    opensAt: new Date('1970-01-01T08:00:00.000Z'),
    closesAt: new Date('1970-01-01T18:00:00.000Z'),
    timeZone: 'America/Caracas',
    validFrom: new Date('2026-01-01T00:00:00.000Z'),
    validUntil: null,
    extraordinaryWarning: true,
    status: 'ACTIVE',
    sourceId: manualSource.id,
  },
  create: {
    id: '00000000-0000-4000-8000-000000000106',
    resourceId: resource.id,
    dayOfWeek: 1,
    opensAt: new Date('1970-01-01T08:00:00.000Z'),
    closesAt: new Date('1970-01-01T18:00:00.000Z'),
    timeZone: 'America/Caracas',
    validFrom: new Date('2026-01-01T00:00:00.000Z'),
    extraordinaryWarning: true,
    status: 'ACTIVE',
    sourceId: manualSource.id,
  },
});

const labResource = await seedResource({
  where: { id: '00000000-0000-4000-8000-000000000108' },
  update: {
    resourceType: 'LABORATORY',
    name: 'Laboratorio de Computación 1',
    campus: 'Guayana',
    location: 'Módulo B, Piso 1',
    capacity: 30,
    capabilities: ['pc_linux', 'compiladores', 'proyector'],
    conditions: [
      'Confirmar disponibilidad presencialmente con el encargado del laboratorio.',
    ],
    knownExceptions: [],
    requiresOnSiteConfirmation: true,
    version: 1,
    sourceId: manualSource.id,
    sourceTitle: 'Guía referencial de laboratorios (fixture)',
    validationScope: 'project_review',
    reviewedAt: new Date('2026-01-10T14:00:00.000Z'),
    reviewedBy: 'equipo-aura',
    validFrom: RENEWED_VALID_FROM,
    validUntil: RENEWED_VALID_UNTIL,
    status: 'ACTIVE',
  },
  create: {
    id: '00000000-0000-4000-8000-000000000108',
    resourceType: 'LABORATORY',
    name: 'Laboratorio de Computación 1',
    campus: 'Guayana',
    location: 'Módulo B, Piso 1',
    capacity: 30,
    capabilities: ['pc_linux', 'compiladores', 'proyector'],
    conditions: [
      'Confirmar disponibilidad presencialmente con el encargado del laboratorio.',
    ],
    knownExceptions: [],
    requiresOnSiteConfirmation: true,
    version: 1,
    sourceId: manualSource.id,
    sourceTitle: 'Guía referencial de laboratorios (fixture)',
    validationScope: 'project_review',
    reviewedAt: new Date('2026-01-10T14:00:00.000Z'),
    reviewedBy: 'equipo-aura',
    validFrom: RENEWED_VALID_FROM,
    validUntil: RENEWED_VALID_UNTIL,
    status: 'ACTIVE',
  },
});

await seedAvailability({
  where: { id: '00000000-0000-4000-8000-000000000109' },
  update: {
    resourceId: labResource.id,
    dayOfWeek: 2,
    opensAt: new Date('1970-01-01T14:00:00.000Z'),
    closesAt: new Date('1970-01-01T16:00:00.000Z'),
    timeZone: 'America/Caracas',
    validFrom: new Date('2026-01-01T00:00:00.000Z'),
    validUntil: null,
    extraordinaryWarning: false,
    status: 'ACTIVE',
    sourceId: manualSource.id,
  },
  create: {
    id: '00000000-0000-4000-8000-000000000109',
    resourceId: labResource.id,
    dayOfWeek: 2,
    opensAt: new Date('1970-01-01T14:00:00.000Z'),
    closesAt: new Date('1970-01-01T16:00:00.000Z'),
    timeZone: 'America/Caracas',
    validFrom: new Date('2026-01-01T00:00:00.000Z'),
    extraordinaryWarning: false,
    status: 'ACTIVE',
    sourceId: manualSource.id,
  },
});

const studyRoomResource = await seedResource({
  where: { id: '00000000-0000-4000-8000-000000000110' },
  update: {
    resourceType: 'STUDY_ROOM',
    name: 'Sala de Estudio Grupal A',
    campus: 'Guayana',
    location: 'Biblioteca, Nivel 2',
    capacity: 8,
    capabilities: ['pizarra', 'wifi', 'tomas_corriente'],
    conditions: [
      'Uso grupal sujeto a verificación presencial en mostrador de biblioteca.',
    ],
    knownExceptions: [],
    requiresOnSiteConfirmation: true,
    version: 1,
    sourceId: manualSource.id,
    sourceTitle: 'Guía referencial de servicios de biblioteca (fixture)',
    validationScope: 'project_review',
    reviewedAt: new Date('2026-01-10T14:00:00.000Z'),
    reviewedBy: 'equipo-aura',
    validFrom: RENEWED_VALID_FROM,
    validUntil: RENEWED_VALID_UNTIL,
    status: 'ACTIVE',
  },
  create: {
    id: '00000000-0000-4000-8000-000000000110',
    resourceType: 'STUDY_ROOM',
    name: 'Sala de Estudio Grupal A',
    campus: 'Guayana',
    location: 'Biblioteca, Nivel 2',
    capacity: 8,
    capabilities: ['pizarra', 'wifi', 'tomas_corriente'],
    conditions: [
      'Uso grupal sujeto a verificación presencial en mostrador de biblioteca.',
    ],
    knownExceptions: [],
    requiresOnSiteConfirmation: true,
    version: 1,
    sourceId: manualSource.id,
    sourceTitle: 'Guía referencial de servicios de biblioteca (fixture)',
    validationScope: 'project_review',
    reviewedAt: new Date('2026-01-10T14:00:00.000Z'),
    reviewedBy: 'equipo-aura',
    validFrom: RENEWED_VALID_FROM,
    validUntil: RENEWED_VALID_UNTIL,
    status: 'ACTIVE',
  },
});

await seedAvailability({
  where: { id: '00000000-0000-4000-8000-000000000111' },
  update: {
    resourceId: studyRoomResource.id,
    dayOfWeek: 3,
    opensAt: new Date('1970-01-01T09:00:00.000Z'),
    closesAt: new Date('1970-01-01T17:00:00.000Z'),
    timeZone: 'America/Caracas',
    validFrom: new Date('2026-01-01T00:00:00.000Z'),
    validUntil: null,
    extraordinaryWarning: false,
    status: 'ACTIVE',
    sourceId: manualSource.id,
  },
  create: {
    id: '00000000-0000-4000-8000-000000000111',
    resourceId: studyRoomResource.id,
    dayOfWeek: 3,
    opensAt: new Date('1970-01-01T09:00:00.000Z'),
    closesAt: new Date('1970-01-01T17:00:00.000Z'),
    timeZone: 'America/Caracas',
    validFrom: new Date('2026-01-01T00:00:00.000Z'),
    extraordinaryWarning: false,
    status: 'ACTIVE',
    sourceId: manualSource.id,
  },
});

// Expired by validity dates, not by status: INACTIVE rows are hidden from the resources
// endpoint, so SA-14 could not verify its expiration warning against them.
const expiredResource = await seedResource({
  where: { id: EXPIRED_RESOURCE_ID },
  update: {
    resourceType: 'STUDY_ROOM',
    name: 'Sala de Estudio Histórica (Vencida)',
    campus: 'Guayana',
    location: 'Módulo C, Nivel 1',
    capacity: 6,
    capabilities: ['wifi'],
    conditions: ['Recurso vencido conservado para pruebas de vigencia.'],
    knownExceptions: [],
    requiresOnSiteConfirmation: true,
    version: 1,
    sourceId: manualSource.id,
    sourceTitle: 'Guía referencial de servicios de biblioteca (fixture)',
    validationScope: 'project_review',
    reviewedAt: new Date('2025-01-10T14:00:00.000Z'),
    reviewedBy: 'equipo-aura',
    validFrom: EXPIRED_VALID_FROM,
    validUntil: EXPIRED_VALID_UNTIL,
    status: 'REQUIRES_CONFIRMATION',
  },
  create: {
    id: EXPIRED_RESOURCE_ID,
    resourceType: 'STUDY_ROOM',
    name: 'Sala de Estudio Histórica (Vencida)',
    campus: 'Guayana',
    location: 'Módulo C, Nivel 1',
    capacity: 6,
    capabilities: ['wifi'],
    conditions: ['Recurso vencido conservado para pruebas de vigencia.'],
    knownExceptions: [],
    requiresOnSiteConfirmation: true,
    version: 1,
    sourceId: manualSource.id,
    sourceTitle: 'Guía referencial de servicios de biblioteca (fixture)',
    validationScope: 'project_review',
    reviewedAt: new Date('2025-01-10T14:00:00.000Z'),
    reviewedBy: 'equipo-aura',
    validFrom: EXPIRED_VALID_FROM,
    validUntil: EXPIRED_VALID_UNTIL,
    status: 'REQUIRES_CONFIRMATION',
  },
});

await seedAvailability({
  where: { id: EXPIRED_AVAILABILITY_ID },
  update: {
    resourceId: expiredResource.id,
    dayOfWeek: 4,
    opensAt: new Date('1970-01-01T08:00:00.000Z'),
    closesAt: new Date('1970-01-01T12:00:00.000Z'),
    timeZone: 'America/Caracas',
    validFrom: EXPIRED_VALID_FROM,
    validUntil: EXPIRED_VALID_UNTIL,
    extraordinaryWarning: true,
    status: 'ACTIVE',
    sourceId: manualSource.id,
  },
  create: {
    id: EXPIRED_AVAILABILITY_ID,
    resourceId: expiredResource.id,
    dayOfWeek: 4,
    opensAt: new Date('1970-01-01T08:00:00.000Z'),
    closesAt: new Date('1970-01-01T12:00:00.000Z'),
    timeZone: 'America/Caracas',
    validFrom: EXPIRED_VALID_FROM,
    validUntil: EXPIRED_VALID_UNTIL,
    extraordinaryWarning: true,
    status: 'ACTIVE',
    sourceId: manualSource.id,
  },
});

await prisma.importOperation.upsert({
  where: { id: '00000000-0000-4000-8000-000000000107' },
  update: {
    sourceId: academicSource.id,
    operationType: 'SCHEDULE_IMPORT',
    status: 'SUCCEEDED',
    startedAt: new Date('2026-01-01T12:00:00.000Z'),
    completedAt: new Date('2026-01-01T12:00:05.000Z'),
  },
  create: {
    id: '00000000-0000-4000-8000-000000000107',
    sourceId: academicSource.id,
    operationType: 'SCHEDULE_IMPORT',
    status: 'SUCCEEDED',
    startedAt: new Date('2026-01-01T12:00:00.000Z'),
    completedAt: new Date('2026-01-01T12:00:05.000Z'),
  },
});

console.log(
  `Seeded academic period ${academicPeriod.externalId} for owner ${academicOwner.externalId}`,
);
await prisma.$disconnect();
