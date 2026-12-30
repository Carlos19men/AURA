import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { randomUUID } from 'node:crypto';
import { PrismaService } from './infrastructure/prisma.service.js';
import { SyncnotesImportWorker } from './infrastructure/import-worker.service.js';
import { SyncnotesModule } from './syncnotes.module.js';

const databaseSuite = process.env.DATABASE_URL ? describe : describe.skip;

databaseSuite('SyncNotes document reference import', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  let worker: SyncnotesImportWorker;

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
    fileName: 'apuntes-sinteticos.pdf',
    fileSize: 4096,
    mediaType: 'application/pdf',
    extension: '.pdf',
    metadata: { title: 'Apuntes sintéticos' },
  });

  beforeAll(async () => {
    const moduleFixture = await Test.createTestingModule({
      imports: [SyncnotesModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    await app.init();
    prisma = moduleFixture.get(PrismaService);
    worker = moduleFixture.get(SyncnotesImportWorker);
  });

  afterEach(async () => {
    await worker.waitForIdle();
    delete process.env.SYNCNOTES_MAX_FILE_SIZE_BYTES;
    delete process.env.SYNCNOTES_MAX_PDF_SIZE_BYTES;
    delete process.env.SYNCNOTES_MIN_FILE_SIZE_BYTES;
  });

  afterAll(async () => {
    await app.close();
  });

  it('should accept a PDF reference and queue a private import when payload is valid', async () => {
    const owner = await createOwner();
    const payload = validPayload(owner.id);

    const response = await request(app.getHttpServer())
      .post('/api/v1/syncnotes/materials/import')
      .send(payload)
      .expect(202);

    expect(response.body.data).toMatchObject({ status: 'queued' });
    expect(response.body.data.operationId).toEqual(expect.any(String));
    expect(response.body.data.statusUrl).toBe(
      `/api/v1/syncnotes/operations/${response.body.data.operationId}`,
    );
    expect(response.body.data.materialId).toEqual(expect.any(String));
    expect(response.body.data.expiresAt).toEqual(expect.any(String));

    await worker.waitForOperation(response.body.data.operationId);

    const material = await prisma.studyMaterial.findUnique({
      where: { id: response.body.data.materialId },
      include: { sources: true, operations: true, versions: true },
    });
    expect(material?.ownerId).toBe(owner.id);
    expect(material?.visibility).toBe('PRIVATE');
    expect(material?.sources[0]?.reference).toBe(payload.documentId);
    expect(material?.sources[0]?.metadata).toMatchObject({
      fileName: 'apuntes-sinteticos.pdf',
      fileSize: 4096,
      format: 'pdf',
      mediaType: 'application/pdf',
      extension: '.pdf',
    });
    expect(material?.operations[0]?.status).toBe('FAILED');
    expect(material?.operations[0]?.errorCode).toBe('PDF_DOCUMENT_UNAVAILABLE');
    expect(material?.operations[0]?.retentionUntil).toBeInstanceOf(Date);
    expect(material?.versions).toHaveLength(1);
    expect(material?.versions[0]?.status).toBe('FAILED');
  });

  it('should accept an XLSX reference when using only its extension', async () => {
    const owner = await createOwner();

    const response = await request(app.getHttpServer())
      .post('/api/v1/syncnotes/materials/import')
      .send({
        ...validPayload(owner.id, `spreadsheet-${randomUUID()}`),
        fileName: 'ejercicios-calculo.xlsx',
        fileSize: 8192,
        mediaType: undefined,
        extension: '.xlsx',
        metadata: {
          title: 'Ejercicios de Cálculo',
          sheetCount: 2,
          sheetNames: ['Hoja1', 'Hoja2'],
        },
      })
      .expect(202);

    expect(response.body.data.status).toBe('queued');
    expect(response.body.data.statusUrl).toBe(
      `/api/v1/syncnotes/operations/${response.body.data.operationId}`,
    );
    expect(response.body.data.expiresAt).toEqual(expect.any(String));
    await worker.waitForOperation(response.body.data.operationId);
  });

  it.each([
    ['empty documentId', { documentId: '   ' }],
    ['missing subjectId', { subjectId: undefined }],
    ['missing periodId', { periodId: undefined }],
    ['missing fileName', { fileName: undefined }],
    ['missing fileSize', { fileSize: undefined }],
  ])('should reject with 422 when payload has %s', async (_label, override) => {
    const owner = await createOwner();

    await request(app.getHttpServer())
      .post('/api/v1/syncnotes/materials/import')
      .send({ ...validPayload(owner.id), ...override })
      .expect(422)
      .expect((response) => {
        expect(response.body.code).toBe('INVALID_INPUT');
      });
  });

  it.each(['.xls', '.xlsm', '.docx', 'application/octet-stream'])(
    'should reject with 415 when format %s is unsupported',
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

  it('should reject with 422 without creating material when MIME and extension mismatch', async () => {
    const owner = await createOwner();
    const documentId = `mismatch-${randomUUID()}`;

    await request(app.getHttpServer())
      .post('/api/v1/syncnotes/materials/import')
      .send({
        ...validPayload(owner.id, documentId),
        mediaType: 'application/pdf',
        extension: '.xlsx',
      })
      .expect(422)
      .expect((response) => {
        expect(response.body.code).toBe('MEDIA_TYPE_EXTENSION_MISMATCH');
      });

    const persisted = await prisma.source.findFirst({
      where: { reference: documentId },
    });
    expect(persisted).toBeNull();
  });

  it('should reject with 413 without creating material when file exceeds configurable max size', async () => {
    process.env.SYNCNOTES_MAX_FILE_SIZE_BYTES = '4096';
    process.env.SYNCNOTES_MAX_PDF_SIZE_BYTES = '4096';
    const owner = await createOwner();
    const documentId = `oversized-${randomUUID()}`;

    await request(app.getHttpServer())
      .post('/api/v1/syncnotes/materials/import')
      .send({
        ...validPayload(owner.id, documentId),
        fileSize: 4097,
      })
      .expect(413)
      .expect((response) => {
        expect(response.body.code).toBe('FILE_TOO_LARGE');
      });

    const persisted = await prisma.source.findFirst({
      where: { reference: documentId },
    });
    expect(persisted).toBeNull();
  });

  it('should reject with 422 FILE_TOO_SMALL when file is below minimum size', async () => {
    const owner = await createOwner();

    await request(app.getHttpServer())
      .post('/api/v1/syncnotes/materials/import')
      .send({
        ...validPayload(owner.id),
        fileSize: 512,
      })
      .expect(422)
      .expect((response) => {
        expect(response.body.code).toBe('FILE_TOO_SMALL');
      });
  });

  it('should reject with 422 when documentId is an arbitrary URL', async () => {
    const owner = await createOwner();

    await request(app.getHttpServer())
      .post('/api/v1/syncnotes/materials/import')
      .send(validPayload(owner.id, 'https://example.com/private.pdf'))
      .expect(422)
      .expect((response) => {
        expect(response.body.code).toBe('INVALID_DOCUMENT_REFERENCE');
      });
  });

  it('should reject with 422 when metadata is corrupted, protected, or has macros', async () => {
    const owner = await createOwner();

    await request(app.getHttpServer())
      .post('/api/v1/syncnotes/materials/import')
      .send({
        ...validPayload(owner.id),
        metadata: { corrupted: true },
      })
      .expect(422)
      .expect((response) => {
        expect(response.body.code).toBe('CORRUPTED_DOCUMENT');
      });

    await request(app.getHttpServer())
      .post('/api/v1/syncnotes/materials/import')
      .send({
        ...validPayload(owner.id),
        metadata: { encrypted: true },
      })
      .expect(422)
      .expect((response) => {
        expect(response.body.code).toBe('DOCUMENT_PROTECTED');
      });

    await request(app.getHttpServer())
      .post('/api/v1/syncnotes/materials/import')
      .send({
        ...validPayload(owner.id),
        fileName: 'libro.xlsx',
        mediaType:
          'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        extension: '.xlsx',
        metadata: { hasMacros: true },
      })
      .expect(422)
      .expect((response) => {
        expect(response.body.code).toBe('MACROS_NOT_ALLOWED');
      });
  });

  it('should reject with 403 when document is already associated with another owner', async () => {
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
        expect(response.headers['content-type']).toContain(
          'application/problem+json',
        );
        expect(response.body).toMatchObject({
          type: 'urn:aura:syncnotes:problem:authorization',
          title: 'Access Denied',
          status: 403,
          code: 'DOCUMENT_NOT_AUTHORIZED',
          detail: 'The document does not belong to the requesting user',
          message: 'The document does not belong to the requesting user',
          category: 'authorization',
          retryable: false,
        });
      });
  });
});
