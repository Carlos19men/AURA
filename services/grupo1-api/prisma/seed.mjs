import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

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
    startsAt: new Date('2026-01-12T00:00:00.000Z'),
    endsAt: new Date('2026-07-31T23:59:59.000Z'),
    status: 'ACTIVE',
  },
  create: {
    externalId: 'period-2026-1',
    name: '2026-1',
    startsAt: new Date('2026-01-12T00:00:00.000Z'),
    endsAt: new Date('2026-07-31T23:59:59.000Z'),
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
  update: { sourceType: 'MANUAL', documentId: 'fixture-library-manual-001' },
  create: {
    id: '00000000-0000-4000-8000-000000000105',
    sourceType: 'MANUAL',
    documentId: 'fixture-library-manual-001',
    metadata: { synthetic: true },
  },
});

const resource = await prisma.institutionalResource.upsert({
  where: { id: '00000000-0000-4000-8000-000000000104' },
  update: {
    externalId: 'bib-001',
    resourceType: 'LIBRARY',
    name: 'Biblioteca Central',
    campus: 'Guayana',
    location: 'Campus principal',
    capacity: 120,
    capabilities: ['salas-lectura', 'wifi'],
    conditions: ['Presentar carnet vigente.'],
    knownExceptions: [],
    requiresOnSiteConfirmation: true,
    version: 1,
    sourceId: manualSource.id,
    sourceTitle: 'Catálogo semilla Biblioteca Central',
    validationScope: 'PROJECT_REVIEW',
    reviewedBy: 'seed-admin',
    validFrom: new Date('2026-01-01T00:00:00.000Z'),
    validUntil: new Date('2027-12-31T00:00:00.000Z'),
    status: 'REQUIRES_CONFIRMATION',
  },
  create: {
    id: '00000000-0000-4000-8000-000000000104',
    externalId: 'bib-001',
    resourceType: 'LIBRARY',
    name: 'Biblioteca Central',
    campus: 'Guayana',
    location: 'Campus principal',
    capacity: 120,
    capabilities: ['salas-lectura', 'wifi'],
    conditions: ['Presentar carnet vigente.'],
    knownExceptions: [],
    requiresOnSiteConfirmation: true,
    version: 1,
    sourceId: manualSource.id,
    sourceTitle: 'Catálogo semilla Biblioteca Central',
    validationScope: 'PROJECT_REVIEW',
    reviewedBy: 'seed-admin',
    validFrom: new Date('2026-01-01T00:00:00.000Z'),
    validUntil: new Date('2027-12-31T00:00:00.000Z'),
    status: 'REQUIRES_CONFIRMATION',
  },
});

await prisma.resourceAvailability.upsert({
  where: { id: '00000000-0000-4000-8000-000000000106' },
  update: {
    resourceId: resource.id,
    dayOfWeek: 1,
    opensAt: new Date('1970-01-01T08:00:00.000Z'),
    closesAt: new Date('1970-01-01T18:00:00.000Z'),
    timeZone: 'America/Caracas',
    validFrom: new Date('2026-01-01T00:00:00.000Z'),
    validUntil: new Date('2027-12-31T00:00:00.000Z'),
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
    validUntil: new Date('2027-12-31T00:00:00.000Z'),
    extraordinaryWarning: true,
    status: 'ACTIVE',
    sourceId: manualSource.id,
  },
});

const labSeedSource = await prisma.academicSource.upsert({
  where: { id: '00000000-0000-4000-8000-000000000109' },
  update: { sourceType: 'SEED', documentId: 'fixture-lab-seed-001' },
  create: {
    id: '00000000-0000-4000-8000-000000000109',
    sourceType: 'SEED',
    documentId: 'fixture-lab-seed-001',
    uploadedBy: 'seed-admin',
    metadata: { synthetic: true },
  },
});

const labResource = await prisma.institutionalResource.upsert({
  where: { id: '00000000-0000-4000-8000-000000000108' },
  update: {
    externalId: 'lab-001',
    resourceType: 'LABORATORY',
    name: 'Laboratorio de Computación 1',
    campus: 'Guayana',
    location: 'Edificio de Ingeniería, Piso 2',
    capacity: 30,
    capabilities: ['pc-linux', 'proyector'],
    conditions: ['Confirmar con el encargado del laboratorio antes de ingresar.'],
    knownExceptions: [],
    requiresOnSiteConfirmation: true,
    version: 1,
    sourceId: labSeedSource.id,
    sourceTitle: 'Catálogo semilla Laboratorios',
    validationScope: 'PROJECT_REVIEW',
    reviewedBy: 'seed-admin',
    validFrom: new Date('2026-01-01T00:00:00.000Z'),
    validUntil: new Date('2027-12-31T00:00:00.000Z'),
    status: 'REQUIRES_CONFIRMATION',
  },
  create: {
    id: '00000000-0000-4000-8000-000000000108',
    externalId: 'lab-001',
    resourceType: 'LABORATORY',
    name: 'Laboratorio de Computación 1',
    campus: 'Guayana',
    location: 'Edificio de Ingeniería, Piso 2',
    capacity: 30,
    capabilities: ['pc-linux', 'proyector'],
    conditions: ['Confirmar con el encargado del laboratorio antes de ingresar.'],
    knownExceptions: [],
    requiresOnSiteConfirmation: true,
    version: 1,
    sourceId: labSeedSource.id,
    sourceTitle: 'Catálogo semilla Laboratorios',
    validationScope: 'PROJECT_REVIEW',
    reviewedBy: 'seed-admin',
    validFrom: new Date('2026-01-01T00:00:00.000Z'),
    validUntil: new Date('2027-12-31T00:00:00.000Z'),
    status: 'REQUIRES_CONFIRMATION',
  },
});

await prisma.resourceAvailability.upsert({
  where: { id: '00000000-0000-4000-8000-000000000110' },
  update: {
    resourceId: labResource.id,
    dayOfWeek: 1,
    opensAt: new Date('1970-01-01T08:00:00.000Z'),
    closesAt: new Date('1970-01-01T16:00:00.000Z'),
    timeZone: 'America/Caracas',
    validFrom: new Date('2026-01-01T00:00:00.000Z'),
    validUntil: new Date('2027-12-31T00:00:00.000Z'),
    extraordinaryWarning: true,
    status: 'ACTIVE',
    sourceId: labSeedSource.id,
  },
  create: {
    id: '00000000-0000-4000-8000-000000000110',
    resourceId: labResource.id,
    dayOfWeek: 1,
    opensAt: new Date('1970-01-01T08:00:00.000Z'),
    closesAt: new Date('1970-01-01T16:00:00.000Z'),
    timeZone: 'America/Caracas',
    validFrom: new Date('2026-01-01T00:00:00.000Z'),
    validUntil: new Date('2027-12-31T00:00:00.000Z'),
    extraordinaryWarning: true,
    status: 'ACTIVE',
    sourceId: labSeedSource.id,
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
