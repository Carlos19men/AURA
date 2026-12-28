import { createHmac } from 'node:crypto';
import { HttpStatus, type INestApplication } from '@nestjs/common';
import { Test, type TestingModule } from '@nestjs/testing';
import request from 'supertest';
import {
  DelegatedAudience,
  DelegatedAuthDefaults,
  DelegatedAuthEnv,
  DelegatedScope,
  DelegatedUserRole,
  G1AuthMode,
} from '../../common/auth/delegated-auth.constants.js';
import {
  HealthStatus,
  MimeType,
  ResponseCompleteness,
} from '../../common/constants/http.constants.js';
import { PrismaService } from '../../prisma/prisma.service.js';
import {
  ACADEMIC_RESOURCE_REPOSITORY_PORT,
  type AcademicResourceRepositoryPort,
} from '../application/ports/academic-resource-repository.port.js';
import { encodeAcademicResourceCursor } from '../domain/academic-resource.mapper.js';
import type {
  AcademicResourceQueryFilter,
  AcademicResourceRepositoryPage,
  PersistedInstitutionalResourceRecord,
} from '../domain/academic-resource.types.js';
import {
  AcademicResourceKind,
  ResourceValidationScope,
} from '../domain/syncacademia.enums.js';
import {
  ACADEMIC_TIMEZONE,
  ErrorCode,
  RESOURCE_UNVERIFIED_SOURCE_WARNING,
  SYNCACADEMIA_MODULE_NAME,
} from '../syncacademia.constants.js';
import { SyncacademiaModule } from '../syncacademia.module.js';

const RESOURCES_URL = '/api/v1/syncacademia/recursos';
const HEALTH_URL = '/api/v1/syncacademia';
const SHARED_SECRET = 'aura-chat-11-g1-resources-test-secret-2026-secure';

function createDelegatedJwt(options?: {
  subject?: string;
  audience?: string;
  scopes?: string[];
  role?: string;
  secret?: string;
  expiresInSeconds?: number;
}): string {
  const nowSeconds = Math.floor(Date.now() / 1000);
  const header = Buffer.from(
    JSON.stringify({
      alg: DelegatedAuthDefaults.EXPECTED_ALG,
      typ: DelegatedAuthDefaults.EXPECTED_TYP,
      kid: 'aura-delegated-v1',
    }),
    'utf8',
  ).toString('base64url');

  const payload = Buffer.from(
    JSON.stringify({
      iss: DelegatedAuthDefaults.ISSUER,
      azp: DelegatedAuthDefaults.ISSUER,
      sub: options?.subject ?? '550e8400-e29b-41d4-a716-446655440001',
      aud: options?.audience ?? DelegatedAudience.SYNCACADEMIA,
      role: options?.role ?? DelegatedUserRole.USER,
      scope: (options?.scopes ?? [DelegatedScope.SYNCACADEMIA_READ]).join(' '),
      iat: nowSeconds,
      nbf: nowSeconds,
      exp: nowSeconds + (options?.expiresInSeconds ?? 120),
      jti: 'jti-chat11-test-001',
    }),
    'utf8',
  ).toString('base64url');

  const signingInput = `${header}.${payload}`;
  const signature = createHmac(
    DelegatedAuthDefaults.HMAC_ALGORITHM,
    options?.secret ?? SHARED_SECRET,
  )
    .update(signingInput)
    .digest('base64url');

  return `${signingInput}.${signature}`;
}

function createFixtureResources(): PersistedInstitutionalResourceRecord[] {
  const sharedSource = {
    id: '00000000-0000-4000-8000-000000000105',
    documentId: 'fixture-resources-guide-001',
    createdAt: new Date('2026-01-01T12:00:00.000Z'),
  };

  return [
    {
      id: '00000000-0000-4000-8000-000000000104',
      resourceType: 'LIBRARY',
      name: 'Biblioteca Central',
      campus: 'Guayana',
      location: 'Edificio de Biblioteca, Piso 1',
      capacity: 120,
      capabilities: ['consulta_sala', 'wifi', 'prestamo_libros'],
      conditions: ['Presentar carnet institucional vigente.'],
      knownExceptions: [
        {
          startAt: '2026-12-24T00:00:00.000Z',
          endAt: '2026-12-25T23:59:59.000Z',
          reason: 'Receso institucional',
        },
      ],
      requiresOnSiteConfirmation: true,
      version: 2,
      sourceId: sharedSource.id,
      sourceTitle: 'Guía referencial de servicios de biblioteca',
      validationScope: ResourceValidationScope.PROJECT_REVIEW,
      reviewedAt: new Date('2026-01-10T14:00:00.000Z'),
      reviewedBy: 'equipo-aura',
      validFrom: new Date('2026-01-01T00:00:00.000Z'),
      validUntil: new Date('2026-12-31T00:00:00.000Z'),
      status: 'REQUIRES_CONFIRMATION',
      createdAt: new Date('2026-01-01T12:00:00.000Z'),
      source: sharedSource,
      availability: [
        {
          id: '00000000-0000-4000-8000-000000000106',
          dayOfWeek: 1,
          opensAt: new Date('1970-01-01T08:00:00.000Z'),
          closesAt: new Date('1970-01-01T18:00:00.000Z'),
          timeZone: ACADEMIC_TIMEZONE,
          validFrom: new Date('2026-01-01T00:00:00.000Z'),
          validUntil: null,
          extraordinaryWarning: true,
          status: 'ACTIVE',
          source: sharedSource,
        },
      ],
    },
    {
      id: '00000000-0000-4000-8000-000000000108',
      resourceType: 'LABORATORY',
      name: 'Laboratorio de Computación 1',
      campus: 'Guayana',
      location: 'Módulo B, Piso 1',
      capacity: 30,
      capabilities: ['pc_linux', 'compiladores', 'proyector'],
      conditions: ['Confirmar disponibilidad presencialmente con el encargado.'],
      knownExceptions: [],
      requiresOnSiteConfirmation: true,
      version: 1,
      sourceId: sharedSource.id,
      sourceTitle: 'Guía referencial de laboratorios',
      validationScope: ResourceValidationScope.INSTITUTIONAL_DOCUMENT,
      reviewedAt: new Date('2026-01-12T10:00:00.000Z'),
      reviewedBy: 'equipo-aura',
      validFrom: new Date('2026-01-01T00:00:00.000Z'),
      validUntil: new Date('2026-12-31T00:00:00.000Z'),
      status: 'ACTIVE',
      createdAt: new Date('2026-01-02T12:00:00.000Z'),
      source: sharedSource,
      availability: [
        {
          id: '00000000-0000-4000-8000-000000000109',
          dayOfWeek: 2,
          opensAt: new Date('1970-01-01T14:00:00.000Z'),
          closesAt: new Date('1970-01-01T16:00:00.000Z'),
          timeZone: ACADEMIC_TIMEZONE,
          validFrom: new Date('2026-01-01T00:00:00.000Z'),
          validUntil: null,
          extraordinaryWarning: false,
          status: 'ACTIVE',
          source: sharedSource,
        },
      ],
    },
    {
      id: '00000000-0000-4000-8000-000000000110',
      resourceType: 'STUDY_ROOM',
      name: 'Sala de Estudio Grupal A',
      campus: 'Montalbán',
      location: 'Edificio Cincuentenario, Nivel 2',
      capacity: 8,
      capabilities: ['pizarra', 'wifi'],
      conditions: ['Sujeto a confirmación presencial en mostrador.'],
      knownExceptions: [],
      requiresOnSiteConfirmation: true,
      version: 1,
      sourceId: sharedSource.id,
      sourceTitle: 'Guía referencial de salas de estudio',
      validationScope: ResourceValidationScope.PROJECT_REVIEW,
      reviewedAt: new Date('2026-01-15T09:00:00.000Z'),
      reviewedBy: 'equipo-aura',
      validFrom: new Date('2026-01-01T00:00:00.000Z'),
      validUntil: null,
      status: 'ACTIVE',
      createdAt: new Date('2026-01-03T12:00:00.000Z'),
      source: sharedSource,
      availability: [
        {
          id: '00000000-0000-4000-8000-000000000111',
          dayOfWeek: 3,
          opensAt: new Date('1970-01-01T09:00:00.000Z'),
          closesAt: new Date('1970-01-01T17:00:00.000Z'),
          timeZone: ACADEMIC_TIMEZONE,
          validFrom: new Date('2026-01-01T00:00:00.000Z'),
          validUntil: null,
          extraordinaryWarning: false,
          status: 'ACTIVE',
          source: sharedSource,
        },
      ],
    },
  ];
}

function createInMemoryRepository(
  getRecords: () => PersistedInstitutionalResourceRecord[],
): AcademicResourceRepositoryPort {
  return {
    async findResources(
      filter: AcademicResourceQueryFilter,
    ): Promise<AcademicResourceRepositoryPage> {
      const kindMap: Record<AcademicResourceKind, string> = {
        [AcademicResourceKind.LABORATORY]: 'LABORATORY',
        [AcademicResourceKind.LIBRARY]: 'LIBRARY',
        [AcademicResourceKind.STUDY_ROOM]: 'STUDY_ROOM',
      };

      const campusFilter = filter.campus?.toLowerCase();
      const capabilityFilter = filter.capability?.toLowerCase();

      const filtered = getRecords()
        .filter((row) => row.status === 'ACTIVE' || row.status === 'REQUIRES_CONFIRMATION')
        .filter((row) => !filter.kind || row.resourceType === kindMap[filter.kind])
        .filter(
          (row) => !campusFilter || row.campus.toLowerCase().includes(campusFilter),
        )
        .filter(
          (row) =>
            !capabilityFilter ||
            row.capabilities.some((cap) =>
              cap.toLowerCase().includes(capabilityFilter),
            ),
        )
        .sort((left, right) => {
          const byName = left.name.localeCompare(right.name);
          return byName !== 0 ? byName : left.id.localeCompare(right.id);
        })
        .filter((row) => {
          if (!filter.after) {
            return true;
          }
          const byName = row.name.localeCompare(filter.after.name);
          if (byName > 0) {
            return true;
          }
          return byName === 0 && row.id.localeCompare(filter.after.id) > 0;
        });

      const hasMore = filtered.length > filter.limit;
      const items = hasMore ? filtered.slice(0, filter.limit) : filtered;
      return { items, hasMore };
    },
  };
}

describe('AcademicResourcesController (GET /api/v1/syncacademia/recursos)', () => {
  let app: INestApplication;
  let records: PersistedInstitutionalResourceRecord[];
  const originalEnv = {
    mode: process.env[DelegatedAuthEnv.G1_AUTH_MODE],
    secret: process.env[DelegatedAuthEnv.AURA_DELEGATED_TOKEN_SECRET],
    issuer: process.env[DelegatedAuthEnv.AURA_DELEGATED_TOKEN_ISSUER],
  };

  beforeEach(async () => {
    process.env[DelegatedAuthEnv.G1_AUTH_MODE] = G1AuthMode.INTEGRATED;
    process.env[DelegatedAuthEnv.AURA_DELEGATED_TOKEN_SECRET] = SHARED_SECRET;
    process.env[DelegatedAuthEnv.AURA_DELEGATED_TOKEN_ISSUER] =
      DelegatedAuthDefaults.ISSUER;

    records = createFixtureResources();

    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [SyncacademiaModule],
    })
      .overrideProvider(PrismaService)
      .useValue({})
      .overrideProvider(ACADEMIC_RESOURCE_REPOSITORY_PORT)
      .useValue(createInMemoryRepository(() => records))
      .compile();

    app = moduleFixture.createNestApplication();
    await app.init();
  });

  afterEach(async () => {
    await app.close();

    if (originalEnv.mode === undefined) {
      delete process.env[DelegatedAuthEnv.G1_AUTH_MODE];
    } else {
      process.env[DelegatedAuthEnv.G1_AUTH_MODE] = originalEnv.mode;
    }

    if (originalEnv.secret === undefined) {
      delete process.env[DelegatedAuthEnv.AURA_DELEGATED_TOKEN_SECRET];
    } else {
      process.env[DelegatedAuthEnv.AURA_DELEGATED_TOKEN_SECRET] =
        originalEnv.secret;
    }

    if (originalEnv.issuer === undefined) {
      delete process.env[DelegatedAuthEnv.AURA_DELEGATED_TOKEN_ISSUER];
    } else {
      process.env[DelegatedAuthEnv.AURA_DELEGATED_TOKEN_ISSUER] =
        originalEnv.issuer;
    }
  });

  it('should list valid resources with verified source, America/Caracas weeklyWindows, and complete meta', async () => {
    const token = createDelegatedJwt();

    const response = await request(app.getHttpServer())
      .get(RESOURCES_URL)
      .set('Authorization', `Bearer ${token}`)
      .set('X-Request-Id', 'req-chat11-001');

    expect(response.status).toBe(HttpStatus.OK);
    expect(response.body.meta).toMatchObject({
      requestId: 'req-chat11-001',
      completeness: ResponseCompleteness.COMPLETE,
      warnings: [],
      missingFields: [],
    });
    expect(typeof response.body.meta.generatedAt).toBe('string');

    expect(response.body.data.page).toEqual({ nextCursor: null });
    expect(response.body.data.items).toHaveLength(3);

    const library = response.body.data.items[0];
    expect(library).toEqual({
      resourceId: '00000000-0000-4000-8000-000000000104',
      kind: AcademicResourceKind.LIBRARY,
      name: 'Biblioteca Central',
      campus: 'Guayana',
      location: 'Edificio de Biblioteca, Piso 1',
      capacity: 120,
      capabilities: ['consulta_sala', 'wifi', 'prestamo_libros'],
      weeklyWindows: [
        {
          dayOfWeek: 1,
          startLocalTime: '08:00',
          endLocalTime: '18:00',
          timeZone: ACADEMIC_TIMEZONE,
        },
      ],
      conditions: ['Presentar carnet institucional vigente.'],
      requiresOnSiteConfirmation: true,
      knownExceptions: [
        {
          startAt: '2026-12-24T00:00:00.000Z',
          endAt: '2026-12-25T23:59:59.000Z',
          reason: 'Receso institucional',
        },
      ],
      source: {
        sourceId: '00000000-0000-4000-8000-000000000105',
        title: 'Guía referencial de servicios de biblioteca',
        documentId: 'fixture-resources-guide-001',
        version: 2,
        reviewedAt: '2026-01-10T14:00:00.000Z',
        validFrom: '2026-01-01',
        validUntil: '2026-12-31',
        validationScope: ResourceValidationScope.PROJECT_REVIEW,
      },
    });
  });

  it('should filter resources by kind, campus, and capability', async () => {
    const token = createDelegatedJwt();

    const byKind = await request(app.getHttpServer())
      .get(RESOURCES_URL)
      .query({ kind: AcademicResourceKind.LABORATORY })
      .set('Authorization', `Bearer ${token}`);

    expect(byKind.status).toBe(HttpStatus.OK);
    expect(byKind.body.data.items).toHaveLength(1);
    expect(byKind.body.data.items[0].kind).toBe(AcademicResourceKind.LABORATORY);
    expect(byKind.body.data.items[0].name).toBe('Laboratorio de Computación 1');

    const byCampus = await request(app.getHttpServer())
      .get(RESOURCES_URL)
      .query({ campus: 'montalbán' })
      .set('Authorization', `Bearer ${token}`);

    expect(byCampus.status).toBe(HttpStatus.OK);
    expect(byCampus.body.data.items).toHaveLength(1);
    expect(byCampus.body.data.items[0].kind).toBe(AcademicResourceKind.STUDY_ROOM);

    const byCapability = await request(app.getHttpServer())
      .get(RESOURCES_URL)
      .query({ capability: 'WIFI', campus: 'Guayana' })
      .set('Authorization', `Bearer ${token}`);

    expect(byCapability.status).toBe(HttpStatus.OK);
    expect(byCapability.body.data.items).toHaveLength(1);
    expect(byCapability.body.data.items[0].name).toBe('Biblioteca Central');
  });

  it('should paginate deterministically with limit and opaque filter-bound cursor', async () => {
    const token = createDelegatedJwt();

    const page1 = await request(app.getHttpServer())
      .get(RESOURCES_URL)
      .query({ limit: '2' })
      .set('Authorization', `Bearer ${token}`);

    expect(page1.status).toBe(HttpStatus.OK);
    expect(page1.body.data.items).toHaveLength(2);
    expect(page1.body.data.items.map((item: { name: string }) => item.name)).toEqual([
      'Biblioteca Central',
      'Laboratorio de Computación 1',
    ]);
    const cursor1 = page1.body.data.page.nextCursor as string;
    expect(typeof cursor1).toBe('string');
    expect(cursor1.length).toBeGreaterThan(10);

    const page2 = await request(app.getHttpServer())
      .get(RESOURCES_URL)
      .query({ limit: '2', cursor: cursor1 })
      .set('Authorization', `Bearer ${token}`);

    expect(page2.status).toBe(HttpStatus.OK);
    expect(page2.body.data.items).toHaveLength(1);
    expect(page2.body.data.items[0].name).toBe('Sala de Estudio Grupal A');
    expect(page2.body.data.page.nextCursor).toBeNull();

    // Cursor bound to unfiltered query must be rejected when reused with a different filter.
    const mismatchedFilter = await request(app.getHttpServer())
      .get(RESOURCES_URL)
      .query({ limit: '2', kind: AcademicResourceKind.LIBRARY, cursor: cursor1 })
      .set('Authorization', `Bearer ${token}`);

    expect(mismatchedFilter.status).toBe(HttpStatus.BAD_REQUEST);
    expect(mismatchedFilter.headers['content-type']).toContain(
      MimeType.PROBLEM_JSON,
    );
    expect(mismatchedFilter.body.code).toBe(ErrorCode.BAD_REQUEST);

    // Tampered signature cursor must be rejected.
    const tampered = await request(app.getHttpServer())
      .get(RESOURCES_URL)
      .query({ cursor: `${cursor1}tampered` })
      .set('Authorization', `Bearer ${token}`);

    expect(tampered.status).toBe(HttpStatus.BAD_REQUEST);
    expect(tampered.body.code).toBe(ErrorCode.BAD_REQUEST);
  });

  it('should emit UNVERIFIED_SOURCE warning and partial completeness when a resource has no verified source', async () => {
    const token = createDelegatedJwt();

    records = [
      {
        id: '00000000-0000-4000-8000-000000000199',
        resourceType: 'LABORATORY',
        name: 'Laboratorio Sin Fuente',
        campus: 'Guayana',
        location: 'Edificio D',
        capacity: null,
        capabilities: ['osciloscopio'],
        conditions: [],
        knownExceptions: [],
        requiresOnSiteConfirmation: false,
        version: 1,
        sourceId: null,
        sourceTitle: '',
        validationScope: ResourceValidationScope.PROJECT_REVIEW,
        reviewedAt: new Date('2026-01-10T10:00:00.000Z'),
        reviewedBy: null,
        validFrom: new Date('2026-01-01T00:00:00.000Z'),
        validUntil: null,
        status: 'ACTIVE',
        createdAt: new Date('2026-01-10T10:00:00.000Z'),
        source: null,
        availability: [
          {
            id: '00000000-0000-4000-8000-000000000299',
            dayOfWeek: 4,
            opensAt: new Date('1970-01-01T10:00:00.000Z'),
            closesAt: new Date('1970-01-01T12:00:00.000Z'),
            timeZone: ACADEMIC_TIMEZONE,
            validFrom: new Date('2026-01-01T00:00:00.000Z'),
            validUntil: null,
            extraordinaryWarning: false,
            status: 'ACTIVE',
            source: null,
          },
        ],
      },
    ];

    const response = await request(app.getHttpServer())
      .get(RESOURCES_URL)
      .set('Authorization', `Bearer ${token}`);

    expect(response.status).toBe(HttpStatus.OK);
    expect(response.body.meta.completeness).toBe(ResponseCompleteness.PARTIAL);
    expect(response.body.meta.warnings).toContain(
      RESOURCE_UNVERIFIED_SOURCE_WARNING,
    );
    expect(response.body.meta.missingFields).toContain('source');
    expect(response.body.data.items).toHaveLength(1);
    expect(response.body.data.items[0].requiresOnSiteConfirmation).toBe(true);
    expect(response.body.data.items[0].capacity).toBeUndefined();
    expect(response.body.data.items[0].source).toMatchObject({
      sourceId: '00000000-0000-4000-8000-000000000199',
      title: 'Sin fuente verificada',
      documentId: null,
      version: 1,
      validUntil: null,
      validationScope: ResourceValidationScope.PROJECT_REVIEW,
    });
  });

  it('should return 200 OK with empty items array and complete meta when no resources match', async () => {
    const token = createDelegatedJwt();

    const response = await request(app.getHttpServer())
      .get(RESOURCES_URL)
      .query({ campus: 'Campus Inexistente' })
      .set('Authorization', `Bearer ${token}`);

    expect(response.status).toBe(HttpStatus.OK);
    expect(response.body.data).toEqual({
      items: [],
      page: { nextCursor: null },
    });
    expect(response.body.meta.completeness).toBe(ResponseCompleteness.COMPLETE);
    expect(response.body.meta.warnings).toEqual([]);
    expect(response.body.meta.missingFields).toEqual([]);
  });

  it('should return 400 Problem Details for invalid query parameters, control chars, or unknown fields', async () => {
    const token = createDelegatedJwt();
    const invalidQueries: Array<Record<string, string>> = [
      { kind: 'auditorium' },
      { limit: '0' },
      { limit: '101' },
      { limit: 'abc' },
      { campus: '   ' },
      { campus: `Guayana${String.fromCharCode(7)}` },
      { capability: 'https://evil.example/cap' },
      { cursor: 'not-a-valid-cursor' },
      { unexpectedParam: '1' },
    ];

    for (const query of invalidQueries) {
      const response = await request(app.getHttpServer())
        .get(RESOURCES_URL)
        .query(query)
        .set('Authorization', `Bearer ${token}`);

      expect(response.status).toBe(HttpStatus.BAD_REQUEST);
      expect(response.headers['content-type']).toContain(MimeType.PROBLEM_JSON);
      expect(response.body.code).toBe(ErrorCode.BAD_REQUEST);
    }

    // Valid cursor helper sanity check for non-UUID id rejection
    const badIdCursor = encodeAcademicResourceCursor(
      { name: 'Biblioteca Central', id: 'not-a-uuid' },
      {},
    );
    const badIdResponse = await request(app.getHttpServer())
      .get(RESOURCES_URL)
      .query({ cursor: badIdCursor })
      .set('Authorization', `Bearer ${token}`);
    expect(badIdResponse.status).toBe(HttpStatus.BAD_REQUEST);
  });

  it('should enforce CHAT-09 delegated Bearer auth (401 without/invalid Bearer, 403 without syncacademia:read)', async () => {
    const missingAuth = await request(app.getHttpServer()).get(RESOURCES_URL);
    expect(missingAuth.status).toBe(HttpStatus.UNAUTHORIZED);
    expect(missingAuth.body.code).toBe(ErrorCode.AUTHENTICATION_REQUIRED);

    const syntheticLocalToken = await request(app.getHttpServer())
      .get(RESOURCES_URL)
      .set('Authorization', 'Bearer local-student-001');
    expect(syntheticLocalToken.status).toBe(HttpStatus.UNAUTHORIZED);
    expect(syntheticLocalToken.body.code).toBe(ErrorCode.AUTHENTICATION_REQUIRED);

    const wrongAudienceToken = createDelegatedJwt({
      audience: DelegatedAudience.SYNCNOTES,
      scopes: [DelegatedScope.SYNCNOTES_READ],
    });
    const wrongAudResponse = await request(app.getHttpServer())
      .get(RESOURCES_URL)
      .set('Authorization', `Bearer ${wrongAudienceToken}`);
    expect(wrongAudResponse.status).toBe(HttpStatus.UNAUTHORIZED);
    expect(wrongAudResponse.body.code).toBe(ErrorCode.AUTHENTICATION_REQUIRED);

    const wrongScopeToken = createDelegatedJwt({
      audience: DelegatedAudience.SYNCACADEMIA,
      scopes: [DelegatedScope.SYNCACADEMIA_WRITE],
    });
    const forbiddenResponse = await request(app.getHttpServer())
      .get(RESOURCES_URL)
      .set('Authorization', `Bearer ${wrongScopeToken}`);
    expect(forbiddenResponse.status).toBe(HttpStatus.FORBIDDEN);
    expect(forbiddenResponse.body.code).toBe(ErrorCode.ACCESS_DENIED);
  });

  it('should remain compatible with existing SyncAcademia health endpoint', async () => {
    const health = await request(app.getHttpServer()).get(HEALTH_URL);
    expect(health.status).toBe(HttpStatus.OK);
    expect(health.body).toMatchObject({
      status: HealthStatus.OK,
      module: SYNCACADEMIA_MODULE_NAME,
    });
  });
});
