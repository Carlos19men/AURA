import { randomUUID } from 'node:crypto';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { HttpStatus, type INestApplication } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { Test, type TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { AGENT_RUNS_REPOSITORY } from '../src/agent/agent.constants.js';
import {
  ErrorCode as AuthErrorCode,
  GOOGLE_IDENTITY_PROVIDER,
  SESSION_COOKIE_NAME,
  SESSION_REPOSITORY,
} from '../src/auth/auth.constants.js';
import { AuthModule } from '../src/auth/auth.module.js';
import type { GoogleIdentityProviderPort } from '../src/auth/application/google-identity-provider.port.js';
import type { SessionRepositoryPort } from '../src/auth/application/session.repository.port.js';
import type { CreateSessionInput, StoredSessionWithUser } from '../src/auth/domain/session.types.js';
import { hashSessionToken } from '../src/auth/domain/session.validator.js';
import { EnvKey } from '../src/common/constants/app.constants.js';
import { createSwaggerDocument, setupSwagger } from '../src/common/swagger/swagger.setup.js';
import {
  ChatUserRole,
  CONVERSATIONS_REPOSITORY,
} from '../src/conversations/conversations.constants.js';
import { DocumentsUseCase } from '../src/documents/application/documents.use-case.js';
import { G1CatalogErrorCode } from '../src/g1-catalog/g1-catalog.constants.js';
import { G1CatalogModule } from '../src/g1-catalog/g1-catalog.module.js';
import { PrismaModule } from '../src/prisma/prisma.module.js';
import { PrismaService } from '../src/prisma/prisma.service.js';
import { LLM_PROVIDER } from '../src/providers/providers.constants.js';

const RESOURCES_URL = '/g1/syncacademia/resources';
const SHARED_SECRET = 'aura-chat-11-e2e-delegated-secret-key-2026-secure';
const USER_ID = '00000000-0000-4000-8000-000000000011';
const SESSION_TOKEN = 'chat11-student-session-token';

const VALID_RESOURCES_ENVELOPE = {
  data: {
    items: [
      {
        resourceId: '00000000-0000-4000-8000-000000000108',
        kind: 'laboratory',
        name: 'Laboratorio de Computación 1',
        campus: 'Guayana',
        location: 'Módulo B, Piso 1',
        capacity: 30,
        capabilities: ['pc_linux', 'compiladores', 'proyector'],
        weeklyWindows: [
          {
            dayOfWeek: 2,
            startLocalTime: '14:00',
            endLocalTime: '16:00',
            timeZone: 'America/Caracas',
          },
        ],
        conditions: ['Confirmar disponibilidad presencialmente con el encargado.'],
        requiresOnSiteConfirmation: true,
        knownExceptions: [],
        source: {
          sourceId: '00000000-0000-4000-8000-000000000105',
          title: 'Guía referencial de laboratorios',
          documentId: 'fixture-library-manual-001',
          version: 1,
          reviewedAt: '2026-01-10T14:00:00.000Z',
          validFrom: '2026-01-01',
          validUntil: '2026-12-31',
          validationScope: 'project_review',
        },
      },
    ],
    page: { nextCursor: null },
  },
  meta: {
    requestId: 'req-e2e-001',
    generatedAt: '2026-12-28T17:30:00.000Z',
    completeness: 'partial',
    warnings: ['UNVERIFIED_SOURCE'],
    missingFields: [],
  },
};

function createStoredSession(rawToken: string): StoredSessionWithUser {
  return {
    id: randomUUID(),
    userId: USER_ID,
    tokenHash: hashSessionToken(rawToken),
    expiresAt: new Date(Date.now() + 60 * 60 * 1000),
    revokedAt: null,
    createdAt: new Date(),
    user: {
      id: USER_ID,
      email: 'student@est.ucab.edu.ve',
      displayName: 'Student User',
      role: ChatUserRole.USER,
    },
  };
}

describe('GET /g1/syncacademia/resources (e2e)', () => {
  let app: INestApplication;
  let g1Server: Server;
  let g1BaseUrl: string;
  let capturedRequests: Array<{ method: string; url: string; authorization?: string }>;
  let nextG1Handler: (req: IncomingMessage, res: ServerResponse) => void;
  let generateResponseSpy: ReturnType<typeof vi.fn>;

  beforeAll(async () => {
    g1Server = createServer((req, res) => {
      capturedRequests.push({
        method: req.method ?? '',
        url: req.url ?? '',
        authorization: req.headers.authorization,
      });
      nextG1Handler(req, res);
    });

    await new Promise<void>((resolve) => {
      g1Server.listen(0, '127.0.0.1', () => resolve());
    });
    const address = g1Server.address() as AddressInfo;
    g1BaseUrl = `http://127.0.0.1:${address.port}`;
  });

  afterAll(async () => {
    await new Promise<void>((resolve, reject) => {
      g1Server.close((err) => (err ? reject(err) : resolve()));
    });
  });

  beforeEach(async () => {
    capturedRequests = [];
    nextG1Handler = (_req, res) => {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(VALID_RESOURCES_ENVELOPE));
    };

    const sessions = new Map<string, StoredSessionWithUser>();
    const activeSession = createStoredSession(SESSION_TOKEN);
    sessions.set(activeSession.tokenHash, activeSession);

    const fakeProvider: GoogleIdentityProviderPort = {
      isConfigured: () => false,
      buildAuthorizationUrl: vi.fn(),
      exchangeCodeAndVerifyIdToken: vi.fn(),
    };

    const fakeSessionRepository: SessionRepositoryPort = {
      async createSession(input: CreateSessionInput): Promise<StoredSessionWithUser> {
        throw new Error(`Unexpected createSession call for ${input.userId}`);
      },
      async findByTokenHash(tokenHash: string): Promise<StoredSessionWithUser | null> {
        return sessions.get(tokenHash) ?? null;
      },
      async revokeByTokenHash(): Promise<void> {
        return;
      },
    };

    generateResponseSpy = vi.fn();
    const configMap: Record<string, unknown> = {
      [EnvKey.AURA_DELEGATED_TOKEN_SECRET]: SHARED_SECRET,
      [EnvKey.AURA_DELEGATED_TOKEN_ISSUER]: 'aura.chat-api',
      [EnvKey.AURA_DELEGATED_TOKEN_TTL_SECONDS]: 120,
      [EnvKey.AURA_DELEGATED_TOKEN_KEY_ID]: 'aura-delegated-v1',
      [EnvKey.G1_API_BASE_URL]: g1BaseUrl,
      [EnvKey.G1_HTTP_TIMEOUT_MS]: 2000,
    };

    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({ isGlobal: true, ignoreEnvFile: true }),
        PrismaModule,
        AuthModule,
        G1CatalogModule,
      ],
    })
      .overrideProvider(GOOGLE_IDENTITY_PROVIDER)
      .useValue(fakeProvider)
      .overrideProvider(SESSION_REPOSITORY)
      .useValue(fakeSessionRepository)
      .overrideProvider(CONVERSATIONS_REPOSITORY)
      .useValue({})
      .overrideProvider(LLM_PROVIDER)
      .useValue({
        providerName: 'gemini',
        isConfigured: () => true,
        generateResponse: generateResponseSpy,
      })
      .overrideProvider(AGENT_RUNS_REPOSITORY)
      .useValue({})
      .overrideProvider(DocumentsUseCase)
      .useValue({})
      .overrideProvider(PrismaService)
      .useValue({})
      .overrideProvider(ConfigService)
      .useValue({ get: <T>(key: string): T | undefined => configMap[key] as T | undefined })
      .compile();

    app = moduleFixture.createNestApplication();
    setupSwagger(app);
    await app.init();
  });

  afterEach(async () => {
    await app.close();
  });

  it('should reject unauthenticated requests with 401 without calling G1 or Gemini', async () => {
    const response = await request(app.getHttpServer()).get(RESOURCES_URL);

    expect(response.status).toBe(HttpStatus.UNAUTHORIZED);
    expect(response.body.code).toBe(AuthErrorCode.SESSION_REQUIRED);
    expect(capturedRequests).toHaveLength(0);
    expect(generateResponseSpy).not.toHaveBeenCalled();
  });

  it('should reject invalid query parameters and unknown fields with 400 without calling G1', async () => {
    const invalidCases: Array<Record<string, string>> = [
      { kind: 'auditorium' },
      { limit: '0' },
      { limit: '101' },
      { limit: 'abc' },
      { unknownParam: '1' },
      { campus: 'https://evil.example' },
    ];

    for (const query of invalidCases) {
      const response = await request(app.getHttpServer())
        .get(RESOURCES_URL)
        .query(query)
        .set('Cookie', `${SESSION_COOKIE_NAME}=${SESSION_TOKEN}`);

      expect(response.status).toBe(HttpStatus.BAD_REQUEST);
      expect(response.body.code).toBe(G1CatalogErrorCode.G1_INVALID_INPUT);
    }

    expect(capturedRequests).toHaveLength(0);
    expect(generateResponseSpy).not.toHaveBeenCalled();
  });

  it('should return 200 with resources, source, warnings, and no leaked tokens or internal G1 URLs', async () => {
    const response = await request(app.getHttpServer())
      .get(RESOURCES_URL)
      .query({
        kind: 'laboratory',
        campus: 'Guayana',
        capability: 'pc_linux',
        limit: '10',
      })
      .set('Cookie', `${SESSION_COOKIE_NAME}=${SESSION_TOKEN}`);

    expect(response.status).toBe(HttpStatus.OK);
    expect(response.body).toEqual(VALID_RESOURCES_ENVELOPE);
    expect(capturedRequests).toHaveLength(1);
    expect(capturedRequests[0].url).toBe(
      '/api/v1/syncacademia/recursos?kind=laboratory&campus=Guayana&capability=pc_linux&limit=10',
    );
    expect(capturedRequests[0].authorization).toMatch(/^Bearer /);
    expect(generateResponseSpy).not.toHaveBeenCalled();

    const rawToken = (capturedRequests[0].authorization ?? '').replace(/^Bearer\s+/i, '');
    const serialized = JSON.stringify(response.body);
    expect(serialized).not.toContain(SHARED_SECRET);
    expect(serialized).not.toContain(g1BaseUrl);
    expect(serialized).not.toContain('Bearer ');
    if (rawToken) {
      expect(serialized).not.toContain(rawToken);
    }
  });

  it('should return 200 with empty items list when G1 returns no matching resources', async () => {
    const emptyEnvelope = {
      data: {
        items: [],
        page: { nextCursor: null },
      },
      meta: {
        requestId: 'req-e2e-empty',
        generatedAt: '2026-12-28T17:31:00.000Z',
        completeness: 'complete',
        warnings: [],
        missingFields: [],
      },
    };
    nextG1Handler = (_req, res) => {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(emptyEnvelope));
    };

    const response = await request(app.getHttpServer())
      .get(RESOURCES_URL)
      .query({ campus: 'Inexistente' })
      .set('Cookie', `${SESSION_COOKIE_NAME}=${SESSION_TOKEN}`);

    expect(response.status).toBe(HttpStatus.OK);
    expect(response.body).toEqual(emptyEnvelope);
  });

  it('should map G1 403 distinct from 503 and 502 without leaking tokens or internal URLs', async () => {
    nextG1Handler = (_req, res) => {
      res.writeHead(403, { 'Content-Type': 'application/problem+json' });
      res.end(
        JSON.stringify({
          type: 'about:blank',
          title: 'ACCESS_DENIED',
          status: 403,
          code: 'ACCESS_DENIED',
          detail: 'Insufficient SyncAcademia scope.',
        }),
      );
    };

    const forbidden = await request(app.getHttpServer())
      .get(RESOURCES_URL)
      .set('Cookie', `${SESSION_COOKIE_NAME}=${SESSION_TOKEN}`);

    expect(forbidden.status).toBe(HttpStatus.FORBIDDEN);
    expect(forbidden.body.code).toBe(G1CatalogErrorCode.G1_UPSTREAM_ERROR);
    expect(forbidden.body.details?.upstreamCode).toBe('ACCESS_DENIED');

    nextG1Handler = (_req, res) => {
      res.writeHead(503, { 'Content-Type': 'application/problem+json' });
      res.end(
        JSON.stringify({
          type: 'about:blank',
          title: 'DEPENDENCY_UNAVAILABLE',
          status: 503,
          code: 'DEPENDENCY_UNAVAILABLE',
          detail: 'Database unavailable.',
        }),
      );
    };

    const unavailable = await request(app.getHttpServer())
      .get(RESOURCES_URL)
      .set('Cookie', `${SESSION_COOKIE_NAME}=${SESSION_TOKEN}`);

    expect(unavailable.status).toBe(HttpStatus.SERVICE_UNAVAILABLE);
    expect(unavailable.body.code).toBe(G1CatalogErrorCode.G1_UPSTREAM_ERROR);
    expect(unavailable.body.details?.upstreamStatus).toBe(503);

    nextG1Handler = (_req, res) => {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ invalid: true }));
    };

    const badOutput = await request(app.getHttpServer())
      .get(RESOURCES_URL)
      .set('Cookie', `${SESSION_COOKIE_NAME}=${SESSION_TOKEN}`);

    expect(badOutput.status).toBe(HttpStatus.BAD_GATEWAY);
    expect(badOutput.body.code).toBe(G1CatalogErrorCode.G1_INVALID_OUTPUT);

    for (const res of [forbidden, unavailable, badOutput]) {
      const dump = JSON.stringify(res.body);
      expect(dump).not.toContain(SHARED_SECRET);
      expect(dump).not.toContain(g1BaseUrl);
      expect(dump).not.toContain('Bearer ');
    }
  });

  it('should document GET /g1/syncacademia/resources in Swagger', () => {
    const document = createSwaggerDocument(app);
    expect(document.paths).toHaveProperty('/g1/syncacademia/resources');
    expect(document.paths['/g1/syncacademia/resources']?.get?.responses).toMatchObject({
      '200': expect.any(Object),
      '400': expect.any(Object),
      '401': expect.any(Object),
      '403': expect.any(Object),
      '502': expect.any(Object),
      '503': expect.any(Object),
      '504': expect.any(Object),
    });
  });
});
