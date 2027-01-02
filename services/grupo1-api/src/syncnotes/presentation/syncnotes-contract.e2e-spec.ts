import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { Ajv2020, type ValidateFunction } from 'ajv/dist/2020.js';
import addFormats from 'ajv-formats';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { ChatApiConfirmationVerifierAdapter } from '../../common/confirmation/chat-api-confirmation-verifier.adapter.js';
import { AppModule } from '../../app.module.js';
import {
  SyncnotesContractRoute,
  SyncnotesHeader,
  SYNCNOTES_BASE_PATH,
} from '../syncnotes.constants.js';
import { SYNCNOTES_PDF_DOCUMENT_READER } from '../domain/pdf-extraction.types.js';
import { SyncnotesImportWorker } from '../infrastructure/import-worker.service.js';
import { PrismaService } from '../infrastructure/prisma.service.js';
import {
  SN19_PERIOD_ID,
  SN19_SUBJECT_ID,
  buildSn19PdfFixture,
  buildSn19XlsxFixture,
  createSn19DocumentReaders,
  type Sn19FixturesBundle,
} from '../testing/sn19-fixtures.js';
import { SYNCNOTES_XLSX_DOCUMENT_READER } from '../domain/xlsx-extraction.types.js';

interface OpenApiDocument {
  paths: Record<
    string,
    Record<
      string,
      {
        responses: Record<
          string,
          {
            content?: Record<string, { schema?: Record<string, unknown> }>;
          }
        >;
      }
    >
  >;
  components?: {
    schemas?: Record<string, unknown>;
  };
}

const CONTRACT_SCHEMA_ID =
  'https://aura.local/contracts/syncnotes.openapi.json';
const CONTRACT_PATH = resolve(
  import.meta.dirname,
  '../../../../../contracts/grupo1/syncnotes.openapi.json',
);

const TEST_OWNER_EXTERNAL_ID = 'aur90-contract-owner';
const TEST_OWNER_ID = '00000000-0000-4000-8000-0000000a9001';
const TEST_OWNER_DISPLAY_NAME = 'AUR-90 Contract Test Owner';
const TEST_IDEMPOTENCY_IMPORT = 'aur90-import-idem-01';
const TEST_IDEMPOTENCY_RETIRE = 'aur90-retire-idem-01';
const TEST_CONFIRMATION_ID = 'aur90-confirm-01';
const TEST_REQUEST_ID = 'aur90-req-01';

function loadContractValidator(): {
  compileResponse: (
    path: string,
    method: string,
    statusCode: number,
  ) => ValidateFunction;
} {
  const raw = readFileSync(CONTRACT_PATH, 'utf8');
  const contract = JSON.parse(raw) as OpenApiDocument;

  const ajv = new Ajv2020({
    strict: false,
    allErrors: true,
  });
  addFormats(ajv);
  ajv.addSchema(contract, CONTRACT_SCHEMA_ID);

  return {
    compileResponse(path: string, method: string, statusCode: number) {
      const schema =
        contract.paths[path]?.[method.toLowerCase()]?.responses?.[
          String(statusCode)
        ]?.content?.['application/json']?.schema;

      if (!schema) {
        throw new Error(
          `Missing JSON response schema for ${method.toUpperCase()} ${path} (${statusCode})`,
        );
      }

      const pointer = [
        'paths',
        path,
        method.toLowerCase(),
        'responses',
        String(statusCode),
        'content',
        'application/json',
        'schema',
      ]
        .map((part) =>
          encodeURIComponent(part.replace(/~/g, '~0').replace(/\//g, '~1')),
        )
        .join('/');
      return ajv.compile({ $ref: `${CONTRACT_SCHEMA_ID}#/${pointer}` });
    },
  };
}

function assertMatchesSchema(
  validate: ValidateFunction,
  body: unknown,
  label: string,
): void {
  const isValid = validate(body);
  expect(
    isValid,
    `${label} failed OpenAPI schema validation:\n${JSON.stringify(validate.errors, null, 2)}`,
  ).toBe(true);
}

describe('SyncNotes OpenAPI contract validation (real PostgreSQL)', () => {
  let app: INestApplication;
  let server: App;
  let prisma: PrismaService;
  let worker: SyncnotesImportWorker;
  let ownerId: string;
  let fixtures: Sn19FixturesBundle;
  let createdMaterialId: string | undefined;
  let createdOperationId: string | undefined;

  const validator = loadContractValidator();

  const cleanupContractRows = async () => {
    await prisma.materialPermission.deleteMany({
      where: {
        material: {
          owner: {
            externalId: {
              in: [TEST_OWNER_EXTERNAL_ID],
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
              in: [TEST_OWNER_EXTERNAL_ID],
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
                in: [TEST_OWNER_EXTERNAL_ID],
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
              in: [TEST_OWNER_EXTERNAL_ID],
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
              in: [TEST_OWNER_EXTERNAL_ID],
            },
          },
        },
      },
    });
    await prisma.studyMaterial.deleteMany({
      where: {
        owner: {
          externalId: {
            in: [TEST_OWNER_EXTERNAL_ID],
          },
        },
      },
    });
    await prisma.owner.deleteMany({
      where: {
        externalId: {
          in: [TEST_OWNER_EXTERNAL_ID],
        },
      },
    });
  };

  beforeAll(async () => {
    fixtures = {
      pdf: buildSn19PdfFixture(TEST_OWNER_EXTERNAL_ID, {
        documentId: 'aur90-doc-pdf-001',
      }),
      xlsx: buildSn19XlsxFixture(TEST_OWNER_EXTERNAL_ID, {
        documentId: 'aur90-doc-xlsx-001',
      }),
    };
    const readers = createSn19DocumentReaders({
      authorizedOwnerId: TEST_OWNER_ID,
      fixtures,
    });

    const moduleFixture = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(SYNCNOTES_PDF_DOCUMENT_READER)
      .useValue(readers.pdfReader)
      .overrideProvider(SYNCNOTES_XLSX_DOCUMENT_READER)
      .useValue(readers.xlsxReader)
      .overrideProvider(ChatApiConfirmationVerifierAdapter)
      .useValue({
        verifyConfirmation: vi.fn(async () => ({
          verified: true,
          mode: 'platform_auth' as const,
        })),
      })
      .compile();

    app = moduleFixture.createNestApplication();
    await app.init();

    server = app.getHttpServer() as App;
    prisma = moduleFixture.get(PrismaService);
    worker = moduleFixture.get(SyncnotesImportWorker);

    // Removes rows left by an aborted run before creating the owner again.
    await cleanupContractRows();
    const owner = await prisma.owner.upsert({
      where: { externalId: TEST_OWNER_EXTERNAL_ID },
      update: { displayName: TEST_OWNER_DISPLAY_NAME },
      create: {
        id: TEST_OWNER_ID,
        externalId: TEST_OWNER_EXTERNAL_ID,
        displayName: TEST_OWNER_DISPLAY_NAME,
      },
    });
    ownerId = owner.id;
  });

  afterAll(async () => {
    await worker.waitForIdle();
    if (ownerId) {
      await cleanupContractRows();
    }
    await app.close();
  });

  it('should validate all seven SyncNotes HTTP responses against syncnotes.openapi.json', async () => {
    // 1. POST /api/v1/syncnotes/materiales (import)
    const importRes = await request(server)
      .post(`/${SYNCNOTES_BASE_PATH}/${SyncnotesContractRoute.MATERIALS}`)
      .set(SyncnotesHeader.OWNER_ID, TEST_OWNER_EXTERNAL_ID)
      .set(SyncnotesHeader.IDEMPOTENCY_KEY, TEST_IDEMPOTENCY_IMPORT)
      .set(SyncnotesHeader.REQUEST_ID, TEST_REQUEST_ID)
      .send(fixtures.pdf.dto)
      .expect(202);

    assertMatchesSchema(
      validator.compileResponse('/api/v1/syncnotes/materiales', 'post', 202),
      importRes.body,
      'POST /api/v1/syncnotes/materiales',
    );

    createdOperationId = (importRes.body.data as { operationId: string })
      .operationId;
    await worker.waitForOperation(createdOperationId);

    // 2. GET /api/v1/syncnotes/operaciones/{operationId} (operation status)
    const operationRes = await request(server)
      .get(`/${SYNCNOTES_BASE_PATH}/operaciones/${createdOperationId}`)
      .set(SyncnotesHeader.OWNER_ID, TEST_OWNER_EXTERNAL_ID)
      .set(SyncnotesHeader.REQUEST_ID, TEST_REQUEST_ID)
      .expect(200);

    assertMatchesSchema(
      validator.compileResponse(
        '/api/v1/syncnotes/operaciones/{operationId}',
        'get',
        200,
      ),
      operationRes.body,
      'GET /api/v1/syncnotes/operaciones/{operationId}',
    );

    const opResultRefs = (
      operationRes.body.data as {
        resultRefs?: Array<{ resourceId?: string }>;
      }
    ).resultRefs;
    createdMaterialId = opResultRefs?.[0]?.resourceId;
    expect(createdMaterialId).toBeDefined();

    // 3. GET /api/v1/syncnotes/materiales (list materials)
    const listRes = await request(server)
      .get(`/${SYNCNOTES_BASE_PATH}/${SyncnotesContractRoute.MATERIALS}`)
      .query({
        subjectId: SN19_SUBJECT_ID,
        periodId: SN19_PERIOD_ID,
      })
      .set(SyncnotesHeader.OWNER_ID, TEST_OWNER_EXTERNAL_ID)
      .set(SyncnotesHeader.REQUEST_ID, TEST_REQUEST_ID)
      .expect(200);

    assertMatchesSchema(
      validator.compileResponse('/api/v1/syncnotes/materiales', 'get', 200),
      listRes.body,
      'GET /api/v1/syncnotes/materiales',
    );

    // 4. GET /api/v1/syncnotes/materiales/{materialId} (material detail)
    const detailRes = await request(server)
      .get(`/${SYNCNOTES_BASE_PATH}/materiales/${createdMaterialId}`)
      .set(SyncnotesHeader.OWNER_ID, TEST_OWNER_EXTERNAL_ID)
      .set(SyncnotesHeader.REQUEST_ID, TEST_REQUEST_ID)
      .expect(200);

    assertMatchesSchema(
      validator.compileResponse(
        '/api/v1/syncnotes/materiales/{materialId}',
        'get',
        200,
      ),
      detailRes.body,
      'GET /api/v1/syncnotes/materiales/{materialId}',
    );

    // 5. GET /api/v1/syncnotes/materiales/{materialId}/contenido (material content)
    const contentRes = await request(server)
      .get(`/${SYNCNOTES_BASE_PATH}/materiales/${createdMaterialId}/contenido`)
      .set(SyncnotesHeader.OWNER_ID, TEST_OWNER_EXTERNAL_ID)
      .set(SyncnotesHeader.REQUEST_ID, TEST_REQUEST_ID)
      .expect(200);

    assertMatchesSchema(
      validator.compileResponse(
        '/api/v1/syncnotes/materiales/{materialId}/contenido',
        'get',
        200,
      ),
      contentRes.body,
      'GET /api/v1/syncnotes/materiales/{materialId}/contenido',
    );

    // 6. POST /api/v1/syncnotes/consultas (consult)
    const consultRes = await request(server)
      .post(`/${SYNCNOTES_BASE_PATH}/consultas`)
      .set(SyncnotesHeader.OWNER_ID, TEST_OWNER_EXTERNAL_ID)
      .set(SyncnotesHeader.REQUEST_ID, TEST_REQUEST_ID)
      .send({
        question: '¿Qué relaciona el teorema fundamental del cálculo?',
        subjectId: SN19_SUBJECT_ID,
      })
      .expect(200);

    assertMatchesSchema(
      validator.compileResponse('/api/v1/syncnotes/consultas', 'post', 200),
      consultRes.body,
      'POST /api/v1/syncnotes/consultas',
    );

    // 7. DELETE /api/v1/syncnotes/materiales/{materialId} (retire)
    const retireRes = await request(server)
      .delete(`/${SYNCNOTES_BASE_PATH}/materiales/${createdMaterialId}`)
      .query({
        confirm: 'true',
        expectedVersion: (
          contentRes.body.data as { version: { versionNumber: number } }
        ).version.versionNumber,
      })
      .set(SyncnotesHeader.OWNER_ID, TEST_OWNER_EXTERNAL_ID)
      .set(SyncnotesHeader.CONFIRMATION_ID, TEST_CONFIRMATION_ID)
      .set(SyncnotesHeader.IDEMPOTENCY_KEY, TEST_IDEMPOTENCY_RETIRE)
      .set(SyncnotesHeader.REQUEST_ID, TEST_REQUEST_ID)
      .expect(200);

    assertMatchesSchema(
      validator.compileResponse(
        '/api/v1/syncnotes/materiales/{materialId}',
        'delete',
        200,
      ),
      retireRes.body,
      'DELETE /api/v1/syncnotes/materiales/{materialId}',
    );
  });
});
