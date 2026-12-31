import { randomUUID } from 'node:crypto';
import { HttpStatus, type INestApplication } from '@nestjs/common';
import { Test, type TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../app.module.js';
import {
  DelegatedAuthEnv,
  G1AuthMode,
} from '../common/auth/delegated-auth.constants.js';
import { HttpHeader } from '../common/constants/http.constants.js';
import { PrismaService } from '../prisma/prisma.service.js';
import {
  ACADEMIC_TIMEZONE,
  SYNCACADEMIA_BASE_PATH,
  SyncacademiaRoute,
} from './syncacademia.constants.js';
import {
  NEW_REFERENCE_VERSION,
  ResourceCatalogRoute,
  ResourceCatalogWarning,
} from './resource-catalog.constants.js';
import {
  AcademicResourceKind,
  ReferenceKind,
  ResourceValidationScope,
} from './domain/syncacademia.enums.js';

const RESOURCES_URL = `/${SYNCACADEMIA_BASE_PATH}/${SyncacademiaRoute.RESOURCES}`;
const REFERENCES_BASE_URL = `/${SYNCACADEMIA_BASE_PATH}/${ResourceCatalogRoute.REFERENCES_BY_ID.replace(
  ':referenceId',
  '',
)}`;
const LOCAL_ADMIN_TOKEN = 'local-admin-001';
const LOCAL_READONLY_TOKEN = 'local-readonly-001';
const PAGE_LIMIT = 2;
const MAX_WALK_PAGES = 10;
const EXPIRED_VALID_FROM = '2024-01-01';
const EXPIRED_VALID_UNTIL = '2024-12-31';
const ACTIVE_VALID_FROM = '2026-01-01';
const ACTIVE_VALID_UNTIL = '2028-12-31';
const DEFAULT_OPEN_TIME = '08:00';
const DEFAULT_CLOSE_TIME = '17:00';
const DEFAULT_LOCATION = 'Edificio A, Piso 1';
const DEFAULT_SOURCE_TITLE = 'SA-14 E2E Test Catalog';
const DEFAULT_CONDITION = 'Confirmar presencialmente antes de usar.';
const DEFAULT_CAPACITY = 25;

interface SeedResourceSpec {
  referenceId: string;
  kind: AcademicResourceKind;
  name: string;
  campus: string;
  capabilities: string[];
  validFrom: string;
  validUntil: string;
}

interface ResourceListItem {
  resourceId: string;
  name: string;
  kind: string;
  campus: string;
  capabilities: string[];
  weeklyWindows: unknown[];
}

interface ResourceListBody {
  data: {
    items: ResourceListItem[];
    page: {
      nextCursor: string | null;
    };
  };
  meta: {
    warnings: string[];
  };
}



function buildUpsertPayload(spec: SeedResourceSpec) {
  return {
    expectedVersion: NEW_REFERENCE_VERSION,
    kind: ReferenceKind.RESOURCE,
    record: {
      resourceId: spec.referenceId,
      kind: spec.kind,
      name: spec.name,
      campus: spec.campus,
      location: DEFAULT_LOCATION,
      capacity: DEFAULT_CAPACITY,
      capabilities: spec.capabilities,
      weeklyWindows: [
        {
          dayOfWeek: 1,
          startLocalTime: DEFAULT_OPEN_TIME,
          endLocalTime: DEFAULT_CLOSE_TIME,
          timeZone: ACADEMIC_TIMEZONE,
        },
      ],
      conditions: [DEFAULT_CONDITION],
      requiresOnSiteConfirmation: true,
      knownExceptions: [],
      source: {
        sourceId: `src-${spec.referenceId}`,
        title: DEFAULT_SOURCE_TITLE,
        documentId: null,
        version: 1,
        reviewedAt: new Date().toISOString(),
        validFrom: spec.validFrom,
        validUntil: spec.validUntil,
        validationScope: ResourceValidationScope.PROJECT_REVIEW,
      },
    },
  };
}

describe('SyncAcademia SA-14 part 3 (PostgreSQL HTTP e2e)', () => {
  const runTag = `sa14-${randomUUID().slice(0, 8)}`;
  const targetCampus = `Campus-${runTag}`;
  const otherCampus = `Other-${runTag}`;
  const targetCapability = `cap-match-${runTag}`;
  const otherCapability = `cap-other-${runTag}`;
  const createdReferenceIds: string[] = [];
  const createdIdempotencyKeys: string[] = [];
  const originalMode = process.env[DelegatedAuthEnv.G1_AUTH_MODE];

  let app: INestApplication;
  let prisma: PrismaService;
  let adminToken: string;
  let readToken: string;
  let specs: SeedResourceSpec[];

  async function seedResource(spec: SeedResourceSpec): Promise<void> {
    const idempotencyKey = `idem-${spec.referenceId}`;
    const confirmationId = `conf-${spec.referenceId}`;
    createdReferenceIds.push(spec.referenceId);
    createdIdempotencyKeys.push(idempotencyKey);

    const response = await request(app.getHttpServer())
      .put(`${REFERENCES_BASE_URL}${spec.referenceId}`)
      .set(HttpHeader.AUTHORIZATION, `Bearer ${adminToken}`)
      .set(HttpHeader.IDEMPOTENCY_KEY, idempotencyKey)
      .set(HttpHeader.CONFIRMATION_ID, confirmationId)
      .send(buildUpsertPayload(spec));

    expect(response.status).toBe(HttpStatus.OK);
  }

  async function cleanupCreatedRecords(): Promise<void> {
    if (createdIdempotencyKeys.length > 0) {
      await prisma.referenceIdempotencyKey.deleteMany({
        where: { idempotencyKey: { in: createdIdempotencyKeys } },
      });
    }
    if (createdReferenceIds.length === 0) {
      return;
    }
    const resources = await prisma.institutionalResource.findMany({
      where: { externalId: { in: createdReferenceIds } },
      select: { id: true, sourceId: true },
    });
    const resourceIds = resources.map((row) => row.id);
    const sourceIds = resources
      .map((row) => row.sourceId)
      .filter((id): id is string => id !== null);

    if (resourceIds.length > 0) {
      await prisma.resourceAvailability.deleteMany({
        where: { resourceId: { in: resourceIds } },
      });
      await prisma.institutionalResource.deleteMany({
        where: { id: { in: resourceIds } },
      });
    }
    if (sourceIds.length > 0) {
      await prisma.academicSource.deleteMany({
        where: { id: { in: sourceIds } },
      });
    }
  }

  beforeAll(async () => {
    process.env[DelegatedAuthEnv.G1_AUTH_MODE] = G1AuthMode.LOCAL_DOUBLE;

    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    prisma = moduleFixture.get(PrismaService);
    await app.init();

    adminToken = LOCAL_ADMIN_TOKEN;
    readToken = LOCAL_READONLY_TOKEN;

    specs = [
      {
        referenceId: `${runTag}-lab-match`,
        kind: AcademicResourceKind.LABORATORY,
        name: `A-${runTag}-Lab-Match`,
        campus: targetCampus,
        capabilities: [targetCapability],
        validFrom: ACTIVE_VALID_FROM,
        validUntil: ACTIVE_VALID_UNTIL,
      },
      {
        referenceId: `${runTag}-lib-same-campus-cap`,
        kind: AcademicResourceKind.LIBRARY,
        name: `B-${runTag}-Lib-SameCampus`,
        campus: targetCampus,
        capabilities: [targetCapability],
        validFrom: ACTIVE_VALID_FROM,
        validUntil: ACTIVE_VALID_UNTIL,
      },
      {
        referenceId: `${runTag}-lab-other-cap`,
        kind: AcademicResourceKind.LABORATORY,
        name: `C-${runTag}-Lab-OtherCap`,
        campus: targetCampus,
        capabilities: [otherCapability],
        validFrom: ACTIVE_VALID_FROM,
        validUntil: ACTIVE_VALID_UNTIL,
      },
      {
        referenceId: `${runTag}-lab-expired`,
        kind: AcademicResourceKind.LABORATORY,
        name: `D-${runTag}-Lab-Expired`,
        campus: targetCampus,
        capabilities: [otherCapability],
        validFrom: EXPIRED_VALID_FROM,
        validUntil: EXPIRED_VALID_UNTIL,
      },
      {
        referenceId: `${runTag}-study-room`,
        kind: AcademicResourceKind.STUDY_ROOM,
        name: `E-${runTag}-Study-Room`,
        campus: targetCampus,
        capabilities: [otherCapability],
        validFrom: ACTIVE_VALID_FROM,
        validUntil: ACTIVE_VALID_UNTIL,
      },
      {
        referenceId: `${runTag}-lab-other-campus`,
        kind: AcademicResourceKind.LABORATORY,
        name: `F-${runTag}-Lab-OtherCampus`,
        campus: otherCampus,
        capabilities: [targetCapability],
        validFrom: ACTIVE_VALID_FROM,
        validUntil: ACTIVE_VALID_UNTIL,
      },
    ];

    for (const spec of specs) {
      await seedResource(spec);
    }
  });

  afterAll(async () => {
    await cleanupCreatedRecords();
    await app.close();

    if (originalMode === undefined) {
      delete process.env[DelegatedAuthEnv.G1_AUTH_MODE];
    } else {
      process.env[DelegatedAuthEnv.G1_AUTH_MODE] = originalMode;
    }
  });

  it('should apply all conditions when filtering by kind, campus, and capability', async () => {
    const response = await request(app.getHttpServer())
      .get(RESOURCES_URL)
      .query({
        kind: AcademicResourceKind.LABORATORY,
        campus: targetCampus,
        capability: targetCapability,
      })
      .set(HttpHeader.AUTHORIZATION, `Bearer ${readToken}`);

    expect(response.status).toBe(HttpStatus.OK);
    const body = response.body as ResourceListBody;
    expect(body.data.items.map((item) => item.resourceId)).toEqual([
      `${runTag}-lab-match`,
    ]);
    expect(body.data.page.nextCursor).toBeNull();
  });

  it('should walk pages without repeats or omissions including expired resources', async () => {
    const expectedIds = specs
      .filter((spec) => spec.campus === targetCampus)
      .map((spec) => spec.referenceId);
    const seenIds: string[] = [];
    const seenWarnings = new Set<string>();
    let cursor: string | null = null;
    let pagesVisited = 0;

    do {
      const query: Record<string, string | number> = {
        campus: targetCampus,
        limit: PAGE_LIMIT,
      };
      if (cursor !== null) {
        query.cursor = cursor;
      }

      const response = await request(app.getHttpServer())
        .get(RESOURCES_URL)
        .query(query)
        .set(HttpHeader.AUTHORIZATION, `Bearer ${readToken}`);

      expect(response.status).toBe(HttpStatus.OK);
      const body = response.body as ResourceListBody;
      for (const item of body.data.items) {
        seenIds.push(item.resourceId);
      }
      for (const warning of body.meta.warnings) {
        seenWarnings.add(warning);
      }
      cursor = body.data.page.nextCursor;
      pagesVisited += 1;
    } while (cursor !== null && pagesVisited < MAX_WALK_PAGES);

    expect(cursor).toBeNull();
    expect(new Set(seenIds).size).toBe(seenIds.length);
    expect(seenIds).toEqual(expectedIds);
    expect(seenWarnings.has(ResourceCatalogWarning.EXPIRED_RESOURCE)).toBe(true);
  });
});
