import { PrismaService } from './infrastructure/prisma.service.js';

const databaseSuite = process.env.DATABASE_URL ? describe : describe.skip;

databaseSuite('SyncNotes persistence', () => {
  let prisma: PrismaService;

  beforeAll(async () => {
    prisma = new PrismaService();
    await prisma.$connect();
  });

  beforeEach(async () => {
    await prisma.materialPermission.deleteMany();
    await prisma.processingOperation.deleteMany();
    await prisma.contentBlock.deleteMany();
    await prisma.materialVersion.deleteMany();
    await prisma.source.deleteMany();
    await prisma.studyMaterial.deleteMany();
    await prisma.owner.deleteMany();
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it('should persist material, version, block, source, and operation when saved to PostgreSQL', async () => {
    const owner = await prisma.owner.create({
      data: { externalId: 'owner-persistence-001' },
    });

    const material = await prisma.studyMaterial.create({
      data: {
        ownerId: owner.id,
        subjectId: 'subject-calculo-1',
        periodId: 'period-2026-1',
        title: 'Apuntes de Cálculo I',
        sources: {
          create: {
            sourceType: 'UPLOAD',
            reference: 'document-synthetic-001',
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
        operations: {
          create: {
            operationType: 'NORMALIZE',
            status: 'SUCCEEDED',
          },
        },
      },
      include: {
        versions: { include: { blocks: true } },
        sources: true,
        operations: true,
      },
    });

    expect(material.visibility).toBe('PRIVATE');
    expect(material.ownerId).toBe(owner.id);
    expect(material.subjectId).toBe('subject-calculo-1');
    expect(material.periodId).toBe('period-2026-1');
    expect(material.versions[0]?.blocks[0]?.sourceLocator).toEqual({
      page: 2,
    });
    expect(material.sources[0]?.reference).toBe('document-synthetic-001');
    expect(material.operations[0]?.status).toBe('SUCCEEDED');

    await prisma.$disconnect();
    prisma = new PrismaService();
    await prisma.$connect();

    const persisted = await prisma.studyMaterial.findUnique({
      where: { id: material.id },
      include: { versions: { include: { blocks: true } } },
    });

    expect(persisted?.versions[0]?.blocks[0]?.sourceLocator).toEqual({
      page: 2,
    });
  });

  it('should return null when another owner queries a private material', async () => {
    const owner = await prisma.owner.create({
      data: { externalId: 'owner-private-001' },
    });
    const otherOwner = await prisma.owner.create({
      data: { externalId: 'owner-private-002' },
    });
    const material = await prisma.studyMaterial.create({
      data: {
        ownerId: owner.id,
        subjectId: 'subject-calculo-1',
        periodId: 'period-2026-1',
        title: 'Material privado',
      },
    });

    const ownerResult = await prisma.studyMaterial.findFirst({
      where: { id: material.id, ownerId: owner.id },
    });
    const otherOwnerResult = await prisma.studyMaterial.findFirst({
      where: { id: material.id, ownerId: otherOwner.id },
    });

    expect(ownerResult?.id).toBe(material.id);
    expect(otherOwnerResult).toBeNull();
  });
});
