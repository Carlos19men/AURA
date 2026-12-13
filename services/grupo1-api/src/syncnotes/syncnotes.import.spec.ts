import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { randomUUID } from 'node:crypto';
import { PrismaService } from './prisma.service.js';
import { SyncnotesModule } from './syncnotes.module.js';

const databaseSuite = process.env.DATABASE_URL ? describe : describe.skip;

databaseSuite('SyncNotes document reference import', () => {
  let app: INestApplication;
  let prisma: PrismaService;

  const createOwner = () =>
    prisma.owner.create({
      data: { externalId: `sn04-owner-${randomUUID()}` },
    });

  const validPayload = (ownerId: string, documentId = `document-${randomUUID()}`) => ({
    documentId,
    ownerId,
    subjectId: 'subject-calculo-1',
    periodId: 'period-2026-1',
    purpose: 'study',
    mediaType: 'application/pdf',
    metadata: { title: 'Apuntes sintéticos' },
  });

  beforeAll(async () => {
    const moduleFixture = await Test.createTestingModule({
      imports: [SyncnotesModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    await app.init();
    prisma = moduleFixture.get(PrismaService);
  });

  afterAll(async () => {
    await app.close();
  });

  it('accepts a PDF reference and queues the private import', async () => {
    const owner = await createOwner();
    const payload = validPayload(owner.id);

    const response = await request(app.getHttpServer())
      .post('/api/v1/syncnotes/materials/import')
      .send(payload)
      .expect(202);

    expect(response.body).toMatchObject({ status: 'queued' });
    expect(response.body.operationId).toEqual(expect.any(String));
    expect(response.body.materialId).toEqual(expect.any(String));

    const material = await prisma.studyMaterial.findUnique({
      where: { id: response.body.materialId },
      include: { sources: true, operations: true, versions: true },
    });
    expect(material?.ownerId).toBe(owner.id);
    expect(material?.visibility).toBe('PRIVATE');
    expect(material?.sources[0]?.reference).toBe(payload.documentId);
    expect(material?.operations[0]?.status).toBe('QUEUED');
    expect(material?.versions).toHaveLength(0);
  });

  it('accepts an XLSX reference using its extension', async () => {
    const owner = await createOwner();

    const response = await request(app.getHttpServer())
      .post('/api/v1/syncnotes/materials/import')
      .send({
        ...validPayload(owner.id, `spreadsheet-${randomUUID()}`),
        mediaType: undefined,
        extension: '.xlsx',
      })
      .expect(202);

    expect(response.body.status).toBe('queued');
  });

  it.each([
    ['empty documentId', { documentId: '   ' }],
    ['missing subjectId', { subjectId: undefined }],
    ['missing periodId', { periodId: undefined }],
  ])('rejects %s with 422', async (_label, override) => {
    const owner = await createOwner();

    await request(app.getHttpServer())
      .post('/api/v1/syncnotes/materials/import')
      .send({ ...validPayload(owner.id), ...override })
      .expect(422)
      .expect((response) => {
        expect(response.body.code).toBe('INVALID_INPUT');
      });
  });

  it.each(['.xls', '.docx', 'application/octet-stream'])(
    'rejects unsupported format %s with 415',
    async (declaration) => {
      const owner = await createOwner();

      await request(app.getHttpServer())
        .post('/api/v1/syncnotes/materials/import')
        .send({
          ...validPayload(owner.id),
          mediaType: declaration,
          extension: declaration.startsWith('.') ? declaration : undefined,
        })
        .expect(415)
        .expect((response) => {
          expect(response.body.code).toBe('UNSUPPORTED_FORMAT');
        });
    },
  );

  it('rejects an arbitrary URL with 422', async () => {
    const owner = await createOwner();

    await request(app.getHttpServer())
      .post('/api/v1/syncnotes/materials/import')
      .send(validPayload(owner.id, 'https://example.com/private.pdf'))
      .expect(422)
      .expect((response) => {
        expect(response.body.code).toBe('INVALID_DOCUMENT_REFERENCE');
      });
  });

  it('rejects a document already associated with another owner', async () => {
    const documentId = `owned-by-other-${randomUUID()}`;
    const otherOwner = await createOwner();
    await prisma.studyMaterial.create({
      data: {
        ownerId: otherOwner.id,
        subjectId: 'subject-calculo-1',
        periodId: 'period-2026-1',
        title: 'Existing private material',
        sources: {
          create: {
            sourceType: 'EXTERNAL_REFERENCE',
            reference: documentId,
          },
        },
      },
    });
    const requestingOwner = await createOwner();

    await request(app.getHttpServer())
      .post('/api/v1/syncnotes/materials/import')
      .send(validPayload(requestingOwner.id, documentId))
      .expect(403)
      .expect((response) => {
        expect(response.body).toEqual({
          code: 'DOCUMENT_NOT_AUTHORIZED',
          message: 'The document does not belong to the requesting user',
        });
      });
  });
});
