import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { App } from 'supertest/types.js';
import { AppModule } from '../app.module.js';
import { SyncnotesChatClient } from './chat-client.service.js';
import {
  SyncnotesChatHttpError,
  SyncnotesChatHttpRequest,
  SyncnotesChatHttpResponse,
  SyncnotesChatHttpTransport,
} from './chat-contract.types.js';
import { SyncnotesImportWorker } from './infrastructure/import-worker.service.js';
import { SYNCNOTES_PDF_DOCUMENT_READER } from './domain/pdf-extraction.types.js';
import { PrismaService } from './infrastructure/prisma.service.js';
import {
  SN19_OWNER_A,
  SN19_OWNER_B,
  SN19_PERIOD_ID,
  SN19_SUBJECT_ID,
  buildSn19NegativePayloads,
  buildSn19PdfFixture,
  buildSn19XlsxFixture,
  createSn19DocumentReaders,
  type Sn19FixturesBundle,
} from './testing/sn19-fixtures.js';
import { SYNCNOTES_XLSX_DOCUMENT_READER } from './domain/xlsx-extraction.types.js';

const platformSuite = process.env.DATABASE_URL ? describe : describe.skip;

function createSupertestTransport(
  app: INestApplication,
): SyncnotesChatHttpTransport {
  return {
    async send(
      req: SyncnotesChatHttpRequest,
    ): Promise<SyncnotesChatHttpResponse> {
      const server = app.getHttpServer() as App;
      let agent: request.Test;

      switch (req.method) {
        case 'GET':
          agent = request(server).get(req.path);
          break;
        case 'POST':
          agent = request(server).post(req.path);
          break;
        case 'DELETE':
          agent = request(server).delete(req.path);
          break;
      }

      for (const [key, value] of Object.entries(req.headers)) {
        agent = agent.set(key, value);
      }

      if (req.body !== undefined) {
        agent = agent.send(req.body as Record<string, unknown>);
      }

      const res = await agent;
      const headers: Record<string, string> = {};
      for (const [key, value] of Object.entries(res.headers)) {
        headers[key.toLowerCase()] = Array.isArray(value)
          ? value.join(', ')
          : String(value);
      }

      return {
        status: res.status,
        headers,
        body: res.body as unknown,
      };
    },
  };
}

platformSuite(
  'SyncNotes SN-19 platform journey (PostgreSQL + HTTP)',
  () => {
    let app: INestApplication;
    let server: App;
    let prisma: PrismaService;
    let worker: SyncnotesImportWorker;
    let client: SyncnotesChatClient;
    let ownerA: { id: string; externalId: string };
    let ownerB: { id: string; externalId: string };
    let fixtures: Sn19FixturesBundle;

    const cleanupSn19Rows = async () => {
      await prisma.materialPermission.deleteMany({
        where: {
          material: {
            owner: {
              externalId: {
                in: [SN19_OWNER_A.externalId, SN19_OWNER_B.externalId],
              },
            },
          },
        },
      });
      await prisma.processingOperation.deleteMany({
        where: {
          material: {
            owner: {
              externalId: {
                in: [SN19_OWNER_A.externalId, SN19_OWNER_B.externalId],
              },
            },
          },
        },
      });
      await prisma.contentBlock.deleteMany({
        where: {
          version: {
            material: {
              owner: {
                externalId: {
                  in: [SN19_OWNER_A.externalId, SN19_OWNER_B.externalId],
                },
              },
            },
          },
        },
      });
      await prisma.materialVersion.deleteMany({
        where: {
          material: {
            owner: {
              externalId: {
                in: [SN19_OWNER_A.externalId, SN19_OWNER_B.externalId],
              },
            },
          },
        },
      });
      await prisma.source.deleteMany({
        where: {
          material: {
            owner: {
              externalId: {
                in: [SN19_OWNER_A.externalId, SN19_OWNER_B.externalId],
              },
            },
          },
        },
      });
      await prisma.studyMaterial.deleteMany({
        where: {
          owner: {
            externalId: {
              in: [SN19_OWNER_A.externalId, SN19_OWNER_B.externalId],
            },
          },
        },
      });
      await prisma.owner.deleteMany({
        where: {
          externalId: {
            in: [SN19_OWNER_A.externalId, SN19_OWNER_B.externalId],
          },
        },
      });
    };

    beforeAll(async () => {
      prisma = new PrismaService();
      await prisma.$connect();
    });

    beforeEach(async () => {
      await cleanupSn19Rows();
      ownerA = await prisma.owner.create({
        data: {
          externalId: SN19_OWNER_A.externalId,
          displayName: SN19_OWNER_A.displayName,
        },
      });
      ownerB = await prisma.owner.create({
        data: {
          externalId: SN19_OWNER_B.externalId,
          displayName: SN19_OWNER_B.displayName,
        },
      });

      fixtures = {
        pdf: buildSn19PdfFixture(ownerA.externalId),
        xlsx: buildSn19XlsxFixture(ownerA.externalId),
      };
      const readers = createSn19DocumentReaders({
        authorizedOwnerId: ownerA.id,
        fixtures,
      });

      const moduleFixture = await Test.createTestingModule({
        imports: [AppModule],
      })
        .overrideProvider(SYNCNOTES_PDF_DOCUMENT_READER)
        .useValue(readers.pdfReader)
        .overrideProvider(SYNCNOTES_XLSX_DOCUMENT_READER)
        .useValue(readers.xlsxReader)
        .compile();

      app = moduleFixture.createNestApplication();
      await app.init();
      server = app.getHttpServer() as App;
      worker = moduleFixture.get(SyncnotesImportWorker);
      client = new SyncnotesChatClient(createSupertestTransport(app));
    });

    afterEach(async () => {
      await worker.waitForIdle();
      await app.close();
    });

    afterAll(async () => {
      await cleanupSn19Rows();
      await prisma.$disconnect();
    });

    async function importAndWait(
      dto: Sn19FixturesBundle['pdf']['dto'],
      idempotencyKey: string,
    ) {
      const res = await request(server)
        .post('/api/v1/syncnotes/materials/import')
        .set('idempotency-key', idempotencyKey)
        .send(dto)
        .expect(202);

      const accepted = res.body.data as {
        operationId: string;
        materialId: string;
        status: string;
        statusUrl: string;
      };
      await worker.waitForOperation(accepted.operationId);

      const status = await client.getOperationStatus(accepted.operationId, {
        actorId: ownerA.externalId,
      });
      expect(status.status).toBe('succeeded');
      return accepted;
    }

    it('keeps SyncAcademia and grupo1-api root healthy alongside SyncNotes', async () => {
      await request(server).get('/').expect(200);
      await request(server).get('/api/v1/syncacademia').expect(200);
      await request(server).get('/api/v1/syncnotes').expect(200);
    });

    it('persists PDF material, versions, blocks and answers with citations in PostgreSQL', async () => {
      const accepted = await importAndWait(
        fixtures.pdf.dto,
        'sn19-plat-pdf-idem-001',
      );

      const dbMaterial = await prisma.studyMaterial.findUnique({
        where: { id: accepted.materialId },
        include: {
          versions: { include: { blocks: true } },
          operations: true,
        },
      });
      expect(dbMaterial).not.toBeNull();
      expect(dbMaterial!.visibility).toBe('PRIVATE');
      expect(dbMaterial!.versions.length).toBeGreaterThanOrEqual(2);
      expect(dbMaterial!.operations.length).toBeGreaterThanOrEqual(3);

      const answered = await client.consultNotes(
        {
          question: '¿Qué relaciona el teorema fundamental del cálculo?',
          subjectId: SN19_SUBJECT_ID,
          periodId: SN19_PERIOD_ID,
        },
        { actorId: ownerA.externalId },
      );

      expect(answered.answerStatus).toBe('answered');
      expect(answered.citations.length).toBeGreaterThanOrEqual(1);
      expect(answered.citations[0]).toMatchObject({
        materialId: accepted.materialId,
        fragmentId: expect.any(String),
        locator: expect.stringContaining('page:1'),
      });
    });

    it('persists ratified .xlsx workbook preserving sheet and cell/range locators in PostgreSQL', async () => {
      const accepted = await importAndWait(
        fixtures.xlsx.dto,
        'sn19-plat-xlsx-idem-001',
      );

      const contentRes = await request(server)
        .get(`/api/v1/syncnotes/materials/${accepted.materialId}/content`)
        .set('x-owner-id', ownerA.externalId)
        .expect(200);

      const blocks = contentRes.body.data.blocks as Array<{
        text: string;
        sourceLocator: Record<string, unknown>;
      }>;
      expect(
        blocks.some(
          (b) =>
            b.sourceLocator.sheetName === 'Notas' &&
            b.text.includes('Lucia Mendoza'),
        ),
      ).toBe(true);
      expect(
        blocks.some(
          (b) =>
            b.sourceLocator.sheetName === 'Ejercicios' &&
            b.text.includes('Limites laterales'),
        ),
      ).toBe(true);

      const answered = await client.consultNotes(
        {
          question: '¿Qué nota obtuvo Lucia Mendoza en el parcial?',
          subjectId: SN19_SUBJECT_ID,
        },
        { actorId: ownerA.externalId },
      );
      expect(answered.answerStatus).toBe('answered');
      expect(answered.citations[0]).toMatchObject({
        materialId: accepted.materialId,
        sourceLocator: expect.objectContaining({
          format: 'xlsx',
          sheetName: 'Notas',
        }),
      });
    });

    it('rejects .xls legacy and invalid/out-of-limit payloads without persisting materials', async () => {
      const negatives = buildSn19NegativePayloads(ownerA.externalId);
      for (const neg of negatives) {
        const res = await request(server)
          .post('/api/v1/syncnotes/materials/import')
          .send(neg.payload)
          .expect(neg.expectedStatus);

        expect(res.body).toMatchObject({
          status: neg.expectedStatus,
          code: neg.expectedCode,
        });
      }

      const persistedCount = await prisma.studyMaterial.count({
        where: { ownerId: ownerA.id },
      });
      expect(persistedCount).toBe(0);
    });

    it('enforces default privacy and blocks cross-user access on persisted records', async () => {
      const accepted = await importAndWait(
        fixtures.pdf.dto,
        'sn19-plat-priv-idem-001',
      );

      const otherList = await client.listMaterialsFirstPage(
        { subjectId: SN19_SUBJECT_ID },
        { actorId: ownerB.externalId },
      );
      expect(otherList.items).toHaveLength(0);

      await request(server)
        .get(`/api/v1/syncnotes/materials/${accepted.materialId}/content`)
        .set('x-owner-id', ownerB.externalId)
        .expect(403);

      await expect(
        client.consultNotes(
          {
            question: '¿Qué relaciona el teorema fundamental del cálculo?',
            materialId: accepted.materialId,
          },
          { actorId: ownerB.externalId },
        ),
      ).rejects.toSatisfy((error: unknown) => {
        expect(error).toBeInstanceOf(SyncnotesChatHttpError);
        expect((error as SyncnotesChatHttpError).status).toBe(403);
        return true;
      });
    });

    it('prevents duplicate rows on idempotent retry and rejects conflicting reuse in PostgreSQL', async () => {
      const idemKey = 'sn19-plat-retry-idem-001';
      const first = await importAndWait(fixtures.pdf.dto, idemKey);

      const replay = await request(server)
        .post('/api/v1/syncnotes/materials/import')
        .set('idempotency-key', idemKey)
        .send(fixtures.pdf.dto)
        .expect(202);

      expect(replay.body.data.operationId).toBe(first.operationId);
      expect(replay.body.data.materialId).toBe(first.materialId);

      const materialCount = await prisma.studyMaterial.count({
        where: { ownerId: ownerA.id },
      });
      const ingestOpCount = await prisma.processingOperation.count({
        where: { materialId: first.materialId, operationType: 'INGEST' },
      });
      expect(materialCount).toBe(1);
      expect(ingestOpCount).toBe(1);

      await request(server)
        .post('/api/v1/syncnotes/materials/import')
        .set('idempotency-key', idemKey)
        .send(
          buildSn19PdfFixture(ownerA.externalId, {
            title: 'Payload distinto',
          }).dto,
        )
        .expect(409);
    });

    it('abstains with insufficient_evidence for unsupported questions against PostgreSQL data', async () => {
      await importAndWait(fixtures.pdf.dto, 'sn19-plat-abstain-pdf-001');
      await importAndWait(fixtures.xlsx.dto, 'sn19-plat-abstain-xlsx-001');

      const result = await client.consultNotes(
        {
          question: '¿Cuáles son las etapas de la fotosíntesis en cloroplastos?',
          subjectId: SN19_SUBJECT_ID,
        },
        { actorId: ownerA.externalId },
      );

      expect(result.answerStatus).toBe('insufficient_evidence');
      expect(result.citations).toEqual([]);
      expect(result.limitations.length).toBeGreaterThanOrEqual(1);
    });
  },
);
