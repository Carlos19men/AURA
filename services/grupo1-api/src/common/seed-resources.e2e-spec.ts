import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import type { App } from 'supertest/types.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AppModule } from '../app.module.js';
import { ResourceCatalogWarning } from '../syncacademia/resource-catalog.constants.js';
import { PrismaService } from '../syncnotes/infrastructure/prisma.service.js';

const PACKAGE_ROOT = resolve(import.meta.dirname, '../..');
const RESOURCES_PATH = '/api/v1/syncacademia/recursos';
const DEMO_DATE = '2027-01-07';
const EXPIRED_RESOURCE_ID = '00000000-0000-4000-8000-000000000112';
const STUDENT_EXTERNAL_ID = 'aur81-student-kept-after-seed';

interface ResourceBody {
  resourceId: string;
  kind: string;
  weeklyWindows: unknown[];
  source: { validFrom: string; validUntil: string | null };
}

function runSeed(): void {
  execFileSync(process.execPath, ['prisma/seed.mjs'], {
    cwd: PACKAGE_ROOT,
    stdio: 'pipe',
  });
}

describe('AUR-81 seed against real PostgreSQL', () => {
  let app: INestApplication;
  let prisma: PrismaService;

  const countRows = async () => ({
    resources: await prisma.institutionalResource.count(),
    availability: await prisma.resourceAvailability.count(),
    periods: await prisma.academicPeriod.count(),
    courses: await prisma.course.count(),
  });

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleRef.createNestApplication();
    await app.init();
    prisma = moduleRef.get(PrismaService);
    runSeed();
  });

  afterAll(async () => {
    await prisma.owner.deleteMany({ where: { externalId: STUDENT_EXTERNAL_ID } });
    await app.close();
  });

  it('should keep row counts and student data when the seed runs again', async () => {
    const student = await prisma.owner.upsert({
      where: { externalId: STUDENT_EXTERNAL_ID },
      update: {},
      create: { externalId: STUDENT_EXTERNAL_ID, displayName: 'AUR-81 student' },
    });
    const before = await countRows();

    runSeed();

    expect(await countRows()).toEqual(before);
    expect(
      await prisma.owner.findUnique({ where: { externalId: STUDENT_EXTERNAL_ID } }),
    ).toEqual(student);
  });

  it('should return current resources of each kind and one identifiable expired resource', async () => {
    const response = await request(app.getHttpServer() as App)
      .get(RESOURCES_PATH)
      .set('Authorization', 'Bearer local-readonly-001')
      .expect(200);
    const body = response.body as {
      data: { items: ResourceBody[] };
      meta: { warnings: string[] };
    };
    const items = body.data.items;

    const currentKinds = items
      .filter(
        ({ source }) =>
          source.validFrom <= DEMO_DATE &&
          (source.validUntil === null || source.validUntil >= DEMO_DATE),
      )
      .map(({ kind }) => kind);
    expect(currentKinds).toEqual(
      expect.arrayContaining(['library', 'laboratory', 'study_room']),
    );

    const expired = items.find(({ resourceId }) => resourceId === EXPIRED_RESOURCE_ID);
    expect(expired?.source.validUntil).toBe('2025-12-31');
    expect(expired?.weeklyWindows).toEqual([]);
    expect(body.meta.warnings).toContain(ResourceCatalogWarning.EXPIRED_RESOURCE);
  });
});
