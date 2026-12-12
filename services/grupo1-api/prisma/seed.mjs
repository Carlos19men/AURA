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
await prisma.$disconnect();
