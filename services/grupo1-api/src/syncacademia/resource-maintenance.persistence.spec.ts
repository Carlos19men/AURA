import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { AppModule } from '../app.module.js';
import { PrismaService } from '../prisma/prisma.service.js';
import {
  AcademicResourceKind,
  ReferenceKind,
  ResourceValidationScope,
} from './domain/syncacademia.enums.js';
import { ACADEMIC_TIMEZONE, ErrorCode } from './syncacademia.constants.js';

const databaseSuite = process.env.DATABASE_URL ? describe : describe.skip;

const PACKAGE_ROOT = resolve(import.meta.dirname, '../..');
const RESOURCES_PATH = '/api/v1/syncacademia/recursos';
const REFERENCES_PATH = '/api/v1/syncacademia/referencias';
const ADMIN_TOKEN = 'Bearer local-admin-001';
const READER_TOKEN = 'Bearer local-readonly-001';
const LAB_ID = 'lab-sa13-maintenance';
const SEEDED_LIBRARY_ID = '00000000-0000-4000-8000-000000000104';
const EDITED_NAME = 'Nombre editado por administración';

interface ResourceBody {
  resourceId: string;
  name: string;
  requiresOnSiteConfirmation: boolean;
  weeklyWindows: unknown[];
  source: { title: string; version: number; validUntil: string | null };
}

interface WriteOptions {
  expectedVersion: number;
  name: string;
  key: string;
  token?: string;
}

function runSeed(): void {
  execFileSync(process.execPath, ['prisma/seed.mjs'], {
    cwd: PACKAGE_ROOT,
    stdio: 'pipe',
  });
}

function buildPayload(resourceId: string, options: WriteOptions) {
  return {
    expectedVersion: options.expectedVersion,
    kind: ReferenceKind.RESOURCE,
    record: {
      resourceId,
      kind: AcademicResourceKind.LABORATORY,
      name: options.name,
      campus: 'Guayana',
      location: 'Edificio Ingeniería',
      capacity: 24,
      capabilities: ['proyector'],
      weeklyWindows: [
        {
          dayOfWeek: 1,
          startLocalTime: '08:00',
          endLocalTime: '16:00',
          timeZone: ACADEMIC_TIMEZONE,
        },
      ],
      conditions: ['Confirmar con el encargado.'],
      requiresOnSiteConfirmation: true,
      knownExceptions: [],
      source: {
        sourceId: 'src-sa13-001',
        title: 'Guía de laboratorios',
        documentId: null,
        version: 1,
        reviewedAt: '2026-12-20T10:00:00.000Z',
        validFrom: '2026-01-01',
        validUntil: '2027-12-31',
        validationScope: ResourceValidationScope.PROJECT_REVIEW,
      },
    },
  };
}

databaseSuite('SyncAcademia resource maintenance persistence', () => {
  let app: INestApplication;
  let prisma: PrismaService;

  const putReference = (resourceId: string, options: WriteOptions) =>
    request(app.getHttpServer() as App)
      .put(`${REFERENCES_PATH}/${resourceId}`)
      .set('Authorization', options.token ?? ADMIN_TOKEN)
      .set('Idempotency-Key', options.key)
      .set('X-Confirmation-Id', `conf-${options.key}`)
      .send(buildPayload(resourceId, options));

  const listResources = async (): Promise<ResourceBody[]> => {
    const response = await request(app.getHttpServer() as App)
      .get(RESOURCES_PATH)
      .set('Authorization', READER_TOKEN)
      .expect(200);
    return (response.body as { data: { items: ResourceBody[] } }).data.items;
  };

  const clearCatalog = async () => {
    await prisma.resourceAvailability.deleteMany();
    await prisma.referenceIdempotencyKey.deleteMany();
    await prisma.institutionalResource.deleteMany();
  };

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleRef.createNestApplication();
    await app.init();
    prisma = moduleRef.get(PrismaService);
  });

  beforeEach(clearCatalog);

  afterAll(async () => {
    await clearCatalog();
    await app.close();
  });

  it('should list created and updated resources when an administrator writes', async () => {
    await putReference(LAB_ID, {
      expectedVersion: 0,
      name: 'Laboratorio de Redes',
      key: 'sa13-create',
    }).expect(200);
    await putReference(LAB_ID, {
      expectedVersion: 1,
      name: EDITED_NAME,
      key: 'sa13-update',
    }).expect(200);

    const items = await listResources();

    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      resourceId: LAB_ID,
      name: EDITED_NAME,
      requiresOnSiteConfirmation: true,
      source: {
        title: 'Guía de laboratorios',
        version: 2,
        validUntil: '2027-12-31',
      },
    });
    expect(items[0]?.weeklyWindows).toHaveLength(1);
  });

  it('should keep the stored data when a student tries to write', async () => {
    const response = await putReference(LAB_ID, {
      expectedVersion: 0,
      name: EDITED_NAME,
      key: 'sa13-student',
      token: READER_TOKEN,
    });

    expect(response.status).toBe(403);
    expect(await prisma.institutionalResource.count()).toBe(0);
  });

  it('should keep one winner and no orphan source when two updates race on a version', async () => {
    await putReference(LAB_ID, {
      expectedVersion: 0,
      name: 'Laboratorio de Redes',
      key: 'sa13-race-base',
    }).expect(200);
    const sourcesBefore = await prisma.academicSource.count();

    const responses = await Promise.all(
      ['sa13-race-a', 'sa13-race-b'].map((key) =>
        putReference(LAB_ID, { expectedVersion: 1, name: key, key }),
      ),
    );

    const statuses = responses.map(({ status }) => status);
    const conflicts = responses.filter(({ status }) => status === 409);
    expect(statuses).toEqual(expect.arrayContaining([200, 409]));
    expect(conflicts.map(({ body }) => (body as { code: string }).code)).toEqual([
      ErrorCode.VERSION_OR_IDEMPOTENCY_CONFLICT,
    ]);
    expect(await prisma.academicSource.count()).toBe(sourcesBefore + 1);
    expect((await listResources())[0]?.source.version).toBe(2);
  });

  it('should replay the first result when the same request is retried', async () => {
    const options = {
      expectedVersion: 0,
      name: 'Laboratorio de Redes',
      key: 'sa13-replay',
    };
    const first = await putReference(LAB_ID, options).expect(200);

    const second = await putReference(LAB_ID, options).expect(200);

    const readData = (body: unknown) => (body as { data: unknown }).data;
    expect(readData(second.body)).toEqual(readData(first.body));
    expect((await listResources())[0]?.source.version).toBe(1);
  });

  it('should update a seeded resource by its listed id and survive the next seed run', async () => {
    runSeed();
    await putReference(SEEDED_LIBRARY_ID, {
      expectedVersion: 1,
      name: EDITED_NAME,
      key: 'sa13-seeded',
    }).expect(200);

    runSeed();

    const edited = (await listResources()).find(
      ({ resourceId }) => resourceId === SEEDED_LIBRARY_ID,
    );
    expect(edited?.name).toBe(EDITED_NAME);
    expect(edited?.source.version).toBe(2);
    expect(edited?.weeklyWindows).toHaveLength(1);
  });
});
