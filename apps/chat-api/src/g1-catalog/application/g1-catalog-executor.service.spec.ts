import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { vi } from 'vitest';
import { DelegatedIdentityService } from '../../auth/application/delegated-identity.service.js';
import { DelegatedAudience } from '../../auth/domain/delegated-token.types.js';
import type { AuthenticatedUser } from '../../auth/domain/session.types.js';
import { EnvKey } from '../../common/constants/app.constants.js';
import { ChatUserRole } from '../../conversations/conversations.constants.js';
import { G1CatalogError } from '../domain/g1-operation.types.js';
import {
  G1CallerContext,
  G1CatalogErrorCode,
  G1OperationCategory,
  G1OperationId,
} from '../g1-catalog.constants.js';
import { G1HttpAdapter } from '../infrastructure/g1-http.adapter.js';
import { G1CatalogExecutorService } from './g1-catalog-executor.service.js';

const SHARED_SECRET = 'aura-chat-10-catalog-test-secret-key-2026-secure';

const STUDENT_USER: AuthenticatedUser = {
  userId: '550e8400-e29b-41d4-a716-446655440010',
  email: 'student@est.ucab.edu.ve',
  displayName: 'Student User',
  role: ChatUserRole.USER,
};

const ADMIN_USER: AuthenticatedUser = {
  userId: '550e8400-e29b-41d4-a716-446655440099',
  email: 'admin@ucab.edu.ve',
  displayName: 'Admin User',
  role: ChatUserRole.ADMIN,
};

interface CapturedRequest {
  method: string;
  url: string;
  headers: IncomingMessage['headers'];
  body: string;
}

function decodeJwtPayload(authHeader: string | undefined): Record<string, unknown> {
  if (!authHeader?.startsWith('Bearer ')) {
    throw new Error('Missing Bearer token');
  }
  const token = authHeader.slice('Bearer '.length);
  const parts = token.split('.');
  return JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8')) as Record<
    string,
    unknown
  >;
}

function wrapSyncnotesEnvelope<T>(data: T) {
  return {
    data,
    meta: {
      requestId: 'req-test',
      generatedAt: '2026-12-30T00:00:00.000Z',
      completeness: 'complete',
      warnings: [],
      missingFields: [],
    },
  };
}

function createExecutor(overrides: Record<string, unknown>): G1CatalogExecutorService {
  const configMap: Record<string, unknown> = {
    [EnvKey.AURA_DELEGATED_TOKEN_SECRET]: SHARED_SECRET,
    [EnvKey.AURA_DELEGATED_TOKEN_ISSUER]: 'aura.chat-api',
    [EnvKey.AURA_DELEGATED_TOKEN_TTL_SECONDS]: 120,
    [EnvKey.AURA_DELEGATED_TOKEN_KEY_ID]: 'aura-delegated-v1',
    [EnvKey.G1_HTTP_TIMEOUT_MS]: 3000,
    ...overrides,
  };

  const configService = {
    get: <T>(key: string): T | undefined => configMap[key] as T | undefined,
  } as unknown as ConfigService;

  const delegatedIdentityService = new DelegatedIdentityService(configService);
  const httpAdapter = new G1HttpAdapter(configService, delegatedIdentityService);
  return new G1CatalogExecutorService(httpAdapter);
}

describe('G1CatalogExecutorService', () => {
  let server: Server;
  let baseUrl: string;
  let captured: CapturedRequest[] = [];
  let nextHandler: (req: IncomingMessage, body: string, res: ServerResponse) => void;
  let executor: G1CatalogExecutorService;

  beforeAll(async () => {
    server = createServer((req, res) => {
      let body = '';
      req.on('data', (chunk: Buffer) => {
        body += chunk.toString('utf8');
      });
      req.on('end', () => {
        captured.push({
          method: req.method ?? '',
          url: req.url ?? '',
          headers: req.headers,
          body,
        });
        nextHandler(req, body, res);
      });
    });

    await new Promise<void>((resolve) => {
      server.listen(0, '127.0.0.1', () => resolve());
    });
    const address = server.address() as AddressInfo;
    baseUrl = `http://127.0.0.1:${address.port}`;

    executor = createExecutor({ [EnvKey.G1_API_BASE_URL]: baseUrl });
  });

  beforeEach(() => {
    captured = [];
    nextHandler = (_req, _body, res) => {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true }));
    };
  });

  afterAll(async () => {
    await new Promise<void>((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });
  });

  it('should expose catalog listings with strict surface separation', () => {
    const allOps = executor.listCatalog();
    const agentTools = executor.listAgentTools();
    const internalOps = executor.listInternalOperations();
    const adminOps = executor.listAdminOperations();

    expect(allOps).toHaveLength(37);
    expect(agentTools).toHaveLength(11);
    expect(internalOps).toHaveLength(18);
    expect(adminOps).toHaveLength(2);

    for (const tool of agentTools) {
      expect(tool.category).toBe(G1OperationCategory.AGENT_TOOL);
      expect(tool.agentExposed).toBe(true);
      expect(tool.enabled).toBe(true);
    }
    for (const op of internalOps) {
      expect(op.category).toBe(G1OperationCategory.INTERNAL_PLATFORM);
      expect(op.agentExposed).toBe(false);
      expect(op.enabled).toBe(true);
    }
    for (const op of adminOps) {
      expect(op.category).toBe(G1OperationCategory.ADMIN);
      expect(op.agentExposed).toBe(false);
      expect(op.allowedRoles).toEqual([ChatUserRole.ADMIN]);
    }
  });

  it('should block external URLs and unregistered operations before any HTTP call', async () => {
    await expect(
      executor.execute({
        operationId: 'https://evil.example/api/v1/exfiltrate',
        callerContext: G1CallerContext.AGENT,
        user: STUDENT_USER,
      }),
    ).rejects.toMatchObject({
      code: G1CatalogErrorCode.G1_OPERATION_NOT_ALLOWED,
      httpStatus: 403,
    });

    expect(captured).toHaveLength(0);
  });

  it('should block agent and non-admin callers from invoking admin or internal operations', async () => {
    await expect(
      executor.execute({
        operationId: G1OperationId.SYNCACADEMIA_MANTENER_REFERENCIA,
        callerContext: G1CallerContext.AGENT,
        user: ADMIN_USER,
        confirmationId: 'conf-001',
        idempotencyKey: 'idem-001',
      }),
    ).rejects.toMatchObject({
      code: G1CatalogErrorCode.G1_OPERATION_FORBIDDEN_FOR_CALLER,
      httpStatus: 403,
    });

    await expect(
      executor.execute({
        operationId: G1OperationId.SYNCACADEMIA_MANTENER_REFERENCIA,
        callerContext: G1CallerContext.ADMIN,
        user: STUDENT_USER,
        confirmationId: 'conf-001',
        idempotencyKey: 'idem-001',
      }),
    ).rejects.toMatchObject({
      code: G1CatalogErrorCode.G1_OPERATION_FORBIDDEN_FOR_CALLER,
      httpStatus: 403,
    });

    await expect(
      executor.execute({
        operationId: G1OperationId.SYNCACADEMIA_MANTENER_REFERENCIA,
        callerContext: G1CallerContext.PLATFORM_INTERNAL,
        user: ADMIN_USER,
        confirmationId: 'conf-001',
        idempotencyKey: 'idem-001',
      }),
    ).rejects.toMatchObject({
      code: G1CatalogErrorCode.G1_OPERATION_FORBIDDEN_FOR_CALLER,
      httpStatus: 403,
    });

    await expect(
      executor.execute({
        operationId: G1OperationId.SYNCNOTES_CONSULTAR_OPERACION,
        callerContext: G1CallerContext.AGENT,
        user: STUDENT_USER,
        input: { pathParams: { operationId: 'op-001' } },
      }),
    ).rejects.toMatchObject({
      code: G1CatalogErrorCode.G1_OPERATION_FORBIDDEN_FOR_CALLER,
      httpStatus: 403,
    });

    expect(captured).toHaveLength(0);
  });

  it('should reject disabled operations and enforce confirmation, idempotency, and input validation', async () => {
    await expect(
      executor.execute({
        operationId: G1OperationId.SYNCACADEMIA_CONSULTAR_EVALUACION,
        callerContext: G1CallerContext.AGENT,
        user: STUDENT_USER,
      }),
    ).rejects.toMatchObject({
      code: G1CatalogErrorCode.G1_OPERATION_NOT_ENABLED,
      httpStatus: 501,
    });

    await expect(
      executor.execute({
        operationId: G1OperationId.SYNCNOTES_RETIRAR_MATERIAL,
        callerContext: G1CallerContext.AGENT,
        user: STUDENT_USER,
        input: {
          pathParams: { materialId: '33333333-3333-4333-8333-333333333331' },
          query: { expectedVersion: 1 },
        },
        idempotencyKey: 'idem-retire-1',
      }),
    ).rejects.toMatchObject({
      code: G1CatalogErrorCode.G1_CONFIRMATION_REQUIRED,
      httpStatus: 422,
    });

    await expect(
      executor.execute({
        operationId: G1OperationId.SYNCNOTES_INCORPORAR_MATERIAL,
        callerContext: G1CallerContext.AGENT,
        user: STUDENT_USER,
        input: {
          body: {
            documentId: 'doc-001',
            subjectId: 'INF-101',
            periodId: '2026-1',
            purpose: 'study',
            fileName: 'notes.pdf',
            fileSize: 2048,
            mediaType: 'application/pdf',
          },
        },
      }),
    ).rejects.toMatchObject({
      code: G1CatalogErrorCode.G1_IDEMPOTENCY_KEY_REQUIRED,
      httpStatus: 400,
    });

    await expect(
      executor.execute({
        operationId: G1OperationId.SYNCNOTES_CONSULTAR_APUNTES,
        callerContext: G1CallerContext.AGENT,
        user: STUDENT_USER,
        input: {
          body: {
            question: '',
            url: 'https://evil.example/steal',
          },
        },
      }),
    ).rejects.toMatchObject({
      code: G1CatalogErrorCode.G1_INVALID_INPUT,
      httpStatus: 400,
    });

    expect(captured).toHaveLength(0);
  });

  it('should execute syncacademia_importar_horario with delegated JWT and validate output', async () => {
    nextHandler = (_req, _body, res) => {
      res.writeHead(202, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          data: {
            operationId: '00000000-0000-4000-8000-000000000201',
            status: 'queued',
            statusUrl: '/api/v1/syncacademia/operaciones/00000000-0000-4000-8000-000000000201',
          },
          meta: {
            requestId: 'req-01',
            generatedAt: '2026-12-27T20:00:00.000Z',
            completeness: 'complete',
            warnings: [],
            missingFields: [],
          },
        }),
      );
    };

    const result = await executor.execute({
      operationId: G1OperationId.SYNCACADEMIA_IMPORTAR_HORARIO,
      callerContext: G1CallerContext.AGENT,
      user: STUDENT_USER,
      idempotencyKey: 'idem-sa-01',
      requestId: 'req-sa-01',
      input: {
        body: {
          documentId: 'doc-horario-2026-01',
          periodId: '2026-1',
          purpose: 'academic_schedule_import',
          declaredFormat: 'application/pdf',
        },
      },
    });

    expect(result.status).toBe(202);
    expect(result.resolvedPath).toBe('/api/v1/syncacademia/importaciones/horario');
    expect(captured).toHaveLength(1);
    expect(captured[0].headers['x-owner-id']).toBeUndefined();
    expect(captured[0].headers['idempotency-key']).toBe('idem-sa-01');

    const serializedResult = JSON.stringify(result);
    expect(serializedResult).not.toContain(SHARED_SECRET);
    expect(serializedResult).not.toContain('Bearer ');

    const claims = decodeJwtPayload(captured[0].headers.authorization);
    expect(claims.aud).toBe(DelegatedAudience.SYNCACADEMIA);
    expect(claims.sub).toBe(STUDENT_USER.userId);
    expect(claims.scope).toBe('syncacademia:write');
  });

  it('should execute syncacademia_consultar_recursos with delegated read JWT and validate full resource envelope', async () => {
    const resourcePayload = {
      data: {
        items: [
          {
            resourceId: '00000000-0000-4000-8000-000000000108',
            kind: 'laboratory',
            name: 'Laboratorio de Computación 1',
            campus: 'Guayana',
            location: 'Módulo B, Piso 1',
            capacity: 30,
            capabilities: ['pc_linux', 'proyector'],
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
        requestId: 'req-res-01',
        generatedAt: '2026-12-28T17:00:00.000Z',
        completeness: 'complete',
        warnings: [],
        missingFields: [],
      },
    };

    nextHandler = (_req, _body, res) => {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(resourcePayload));
    };

    const result = await executor.execute({
      operationId: G1OperationId.SYNCACADEMIA_CONSULTAR_RECURSOS,
      callerContext: G1CallerContext.AGENT,
      user: STUDENT_USER,
      input: {
        query: {
          kind: 'laboratory',
          campus: 'Guayana',
          capability: 'pc_linux',
          limit: 10,
        },
      },
    });

    expect(result.status).toBe(200);
    expect(result.resolvedPath).toBe('/api/v1/syncacademia/recursos');
    expect(result.data).toEqual(resourcePayload);
    expect(captured).toHaveLength(1);
    expect(captured[0].method).toBe('GET');
    expect(captured[0].url).toBe(
      '/api/v1/syncacademia/recursos?kind=laboratory&campus=Guayana&capability=pc_linux&limit=10',
    );
    expect(captured[0].headers['x-owner-id']).toBeUndefined();

    const claims = decodeJwtPayload(captured[0].headers.authorization);
    expect(claims.aud).toBe(DelegatedAudience.SYNCACADEMIA);
    expect(claims.sub).toBe(STUDENT_USER.userId);
    expect(claims.scope).toBe('syncacademia:read');

    // Invalid upstream payload must be rejected with 502 G1_INVALID_OUTPUT
    nextHandler = (_req, _body, res) => {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ data: { items: [{ broken: true }], page: { nextCursor: null } }, meta: {} }));
    };

    await expect(
      executor.execute({
        operationId: G1OperationId.SYNCACADEMIA_CONSULTAR_RECURSOS,
        callerContext: G1CallerContext.AGENT,
        user: STUDENT_USER,
      }),
    ).rejects.toMatchObject({
      code: G1CatalogErrorCode.G1_INVALID_OUTPUT,
      httpStatus: 502,
    });
  });

  it('should execute internal SyncNotes operation with PLATFORM_INTERNAL context and propagate upstream Problem Details', async () => {
    nextHandler = (_req, _body, res) => {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify(
          wrapSyncnotesEnvelope({
            operationId: 'op-123',
            status: 'succeeded',
            statusUrl: '/api/v1/syncnotes/operations/op-123',
          }),
        ),
      );
    };

    const okResult = await executor.execute({
      operationId: G1OperationId.SYNCNOTES_CONSULTAR_OPERACION,
      callerContext: G1CallerContext.PLATFORM_INTERNAL,
      user: STUDENT_USER,
      input: { pathParams: { operationId: 'op-123' } },
    });

    expect(okResult.status).toBe(200);
    expect(okResult.resolvedPath).toBe('/api/v1/syncnotes/operations/op-123');

    nextHandler = (_req, _body, res) => {
      res.writeHead(404, { 'Content-Type': 'application/problem+json' });
      res.end(
        JSON.stringify({
          type: 'about:blank',
          title: 'RESOURCE_NOT_FOUND',
          status: 404,
          code: 'OPERATION_NOT_FOUND',
          detail: 'Operation does not exist.',
        }),
      );
    };

    await expect(
      executor.execute({
        operationId: G1OperationId.SYNCNOTES_CONSULTAR_OPERACION,
        callerContext: G1CallerContext.PLATFORM_INTERNAL,
        user: STUDENT_USER,
        input: { pathParams: { operationId: 'op-missing' } },
      }),
    ).rejects.toSatisfy((error: unknown) => {
      expect(error).toBeInstanceOf(G1CatalogError);
      const g1Err = error as G1CatalogError;
      expect(g1Err.code).toBe(G1CatalogErrorCode.G1_UPSTREAM_ERROR);
      expect(g1Err.httpStatus).toBe(404);
      expect(g1Err.details?.upstreamCode).toBe('OPERATION_NOT_FOUND');
      return true;
    });
  });

  it('should reject invalid output returned by upstream G1 with G1_INVALID_OUTPUT (502)', async () => {
    nextHandler = (_req, _body, res) => {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ invalidShape: true }));
    };

    await expect(
      executor.execute({
        operationId: G1OperationId.SYNCNOTES_LISTAR_MATERIALES,
        callerContext: G1CallerContext.AGENT,
        user: STUDENT_USER,
        input: { query: { subjectId: 'INF-101' } },
      }),
    ).rejects.toMatchObject({
      code: G1CatalogErrorCode.G1_INVALID_OUTPUT,
      httpStatus: 502,
    });
  });

  it('should honor service-specific base URL overrides and reject misconfigured destinations', async () => {
    nextHandler = (_req, _body, res) => {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(wrapSyncnotesEnvelope({ items: [], nextCursor: null, hasMore: false })));
    };

    const overrideExecutor = createExecutor({
      [EnvKey.G1_API_BASE_URL]: 'http://127.0.0.1:1',
      [EnvKey.G1_SYNCNOTES_BASE_URL]: `${baseUrl}/syncnotes-prefix`,
    });

    const res = await overrideExecutor.execute({
      operationId: G1OperationId.SYNCNOTES_LISTAR_MATERIALES,
      callerContext: G1CallerContext.AGENT,
      user: STUDENT_USER,
      input: { query: { subjectId: 'INF-101' } },
    });
    expect(res.status).toBe(200);
    expect(captured).toHaveLength(1);
    expect(captured[0].url).toBe('/syncnotes-prefix/api/v1/syncnotes/materials?subjectId=INF-101');

    const badDestExecutor = createExecutor({
      [EnvKey.G1_API_BASE_URL]: 'ftp://invalid.example',
    });
    await expect(
      badDestExecutor.execute({
        operationId: G1OperationId.SYNCNOTES_LISTAR_MATERIALES,
        callerContext: G1CallerContext.AGENT,
        user: STUDENT_USER,
      }),
    ).rejects.toMatchObject({
      code: G1CatalogErrorCode.G1_DESTINATION_NOT_CONFIGURED,
      httpStatus: 503,
    });
  });

  it('should map upstream timeouts to G1_UPSTREAM_TIMEOUT (504) and never leak tokens or secrets in logs or errors', async () => {
    const warnSpy = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    try {
      const slowExecutor = createExecutor({
        [EnvKey.G1_API_BASE_URL]: baseUrl,
        [EnvKey.G1_HTTP_TIMEOUT_MS]: 100,
      });

      let timer: ReturnType<typeof setTimeout> | undefined;
      nextHandler = (_req, _body, res) => {
        timer = setTimeout(() => {
          if (!res.writableEnded) {
            res.writeHead(200, { 'Content-Type': 'application/json' });
            res.end(JSON.stringify({ items: [], nextCursor: null, hasMore: false }));
          }
        }, 500);
      };

      let caught: unknown;
      try {
        await slowExecutor.execute({
          operationId: G1OperationId.SYNCNOTES_LISTAR_MATERIALES,
          callerContext: G1CallerContext.AGENT,
          user: STUDENT_USER,
        });
      } catch (err) {
        caught = err;
      } finally {
        if (timer) {
          clearTimeout(timer);
        }
      }

      expect(caught).toBeInstanceOf(G1CatalogError);
      const g1Error = caught as G1CatalogError;
      expect(g1Error.code).toBe(G1CatalogErrorCode.G1_UPSTREAM_TIMEOUT);
      expect(g1Error.httpStatus).toBe(504);

      const authHeader = captured[0]?.headers.authorization ?? '';
      const rawToken = authHeader.replace(/^Bearer\s+/i, '');
      const errorDump = JSON.stringify({
        message: g1Error.message,
        code: g1Error.code,
        details: g1Error.details,
      });
      const logDump = warnSpy.mock.calls.map((args) => args.join(' ')).join('\n');

      for (const output of [errorDump, logDump]) {
        expect(output).not.toContain(SHARED_SECRET);
        expect(output).not.toContain('Bearer ');
        if (rawToken) {
          expect(output).not.toContain(rawToken);
        }
      }
    } finally {
      warnSpy.mockRestore();
    }
  });

  it('should execute all remaining MVP SyncNotes operations (success and upstream error cases)', async () => {
    const materialId = '33333333-3333-4333-8333-333333333331';

    // 1. syncnotes_incorporar_material (202)
    nextHandler = (_req, body, res) => {
      const parsed = JSON.parse(body) as Record<string, unknown>;
      expect(parsed.ownerId).toBe(STUDENT_USER.userId);
      res.writeHead(202, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify(
          wrapSyncnotesEnvelope({
            operationId: '66666666-6666-4666-8666-666666666661',
            status: 'queued',
            statusUrl: '/api/v1/syncnotes/operations/66666666-6666-4666-8666-666666666661',
            materialId,
            expiresAt: '2027-01-03T18:00:00.000Z',
          }),
        ),
      );
    };
    const importRes = await executor.execute({
      operationId: G1OperationId.SYNCNOTES_INCORPORAR_MATERIAL,
      callerContext: G1CallerContext.AGENT,
      user: STUDENT_USER,
      idempotencyKey: 'idem-import-1',
      input: {
        body: {
          documentId: 'doc-apuntes-01',
          subjectId: 'INF-101',
          periodId: '2026-1',
          purpose: 'study',
          fileName: 'clase1.pdf',
          fileSize: 4096,
          mediaType: 'application/pdf',
        },
      },
    });
    expect(importRes.status).toBe(202);
    expect(importRes.resolvedPath).toBe('/api/v1/syncnotes/materials/import');

    // 2. syncnotes_listar_materiales (200)
    nextHandler = (_req, _body, res) => {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(wrapSyncnotesEnvelope({ items: [], nextCursor: null, hasMore: false })));
    };
    const listRes = await executor.execute({
      operationId: G1OperationId.SYNCNOTES_LISTAR_MATERIALES,
      callerContext: G1CallerContext.AGENT,
      user: STUDENT_USER,
      input: { query: { subjectId: 'INF-101', limit: 10 } },
    });
    expect(listRes.status).toBe(200);
    expect(listRes.resolvedPath).toBe('/api/v1/syncnotes/materials');

    // 3. syncnotes_consultar_material (200 + 403 error)
    nextHandler = (_req, _body, res) => {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify(
          wrapSyncnotesEnvelope({
            materialId,
            subjectId: 'INF-101',
            title: 'Apuntes Nube',
            status: 'ACTIVE',
          }),
        ),
      );
    };
    const detailRes = await executor.execute({
      operationId: G1OperationId.SYNCNOTES_CONSULTAR_MATERIAL,
      callerContext: G1CallerContext.AGENT,
      user: STUDENT_USER,
      input: { pathParams: { materialId } },
    });
    expect(detailRes.status).toBe(200);

    nextHandler = (_req, _body, res) => {
      res.writeHead(403, { 'Content-Type': 'application/problem+json' });
      res.end(JSON.stringify({ code: 'ACCESS_DENIED', detail: 'Forbidden material' }));
    };
    await expect(
      executor.execute({
        operationId: G1OperationId.SYNCNOTES_CONSULTAR_MATERIAL,
        callerContext: G1CallerContext.AGENT,
        user: STUDENT_USER,
        input: { pathParams: { materialId } },
      }),
    ).rejects.toMatchObject({ httpStatus: 403 });

    // 4. syncnotes_retirar_material (200 + 409 version conflict)
    nextHandler = (_req, _body, res) => {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify(
          wrapSyncnotesEnvelope({
            materialId,
            status: 'REVOKED',
            state: 'revoked',
            version: 1,
          }),
        ),
      );
    };
    const retireRes = await executor.execute({
      operationId: G1OperationId.SYNCNOTES_RETIRAR_MATERIAL,
      callerContext: G1CallerContext.AGENT,
      user: STUDENT_USER,
      confirmationId: 'conf-retire-01',
      idempotencyKey: 'idem-retire-01',
      input: { pathParams: { materialId }, query: { expectedVersion: 1, confirm: true } },
    });
    expect(retireRes.status).toBe(200);

    nextHandler = (_req, _body, res) => {
      res.writeHead(409, { 'Content-Type': 'application/problem+json' });
      res.end(JSON.stringify({ code: 'VERSION_CONFLICT', detail: 'Stale expectedVersion' }));
    };
    await expect(
      executor.execute({
        operationId: G1OperationId.SYNCNOTES_RETIRAR_MATERIAL,
        callerContext: G1CallerContext.AGENT,
        user: STUDENT_USER,
        confirmationId: 'conf-retire-02',
        idempotencyKey: 'idem-retire-02',
        input: { pathParams: { materialId }, query: { expectedVersion: 99 } },
      }),
    ).rejects.toMatchObject({ httpStatus: 409 });

    // 5. syncnotes_consultar_apuntes (200)
    nextHandler = (_req, _body, res) => {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify(
          wrapSyncnotesEnvelope({
            answerStatus: 'answered',
            answer: 'Segun tus apuntes...',
            citations: [],
            limitations: [],
          }),
        ),
      );
    };
    const consultRes = await executor.execute({
      operationId: G1OperationId.SYNCNOTES_CONSULTAR_APUNTES,
      callerContext: G1CallerContext.AGENT,
      user: STUDENT_USER,
      input: { body: { question: 'Que es serverless?', subjectId: 'INF-101', maxCitations: 3 } },
    });
    expect(consultRes.status).toBe(200);

    // 6. syncnotes_consultar_contenido (200 with PLATFORM_INTERNAL)
    nextHandler = (_req, _body, res) => {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(wrapSyncnotesEnvelope({ materialId, blockCount: 0, blocks: [] })));
    };
    const contentRes = await executor.execute({
      operationId: G1OperationId.SYNCNOTES_CONSULTAR_CONTENIDO,
      callerContext: G1CallerContext.PLATFORM_INTERNAL,
      user: STUDENT_USER,
      input: { pathParams: { materialId }, query: { versionNumber: 1 } },
    });
    expect(contentRes.status).toBe(200);
    expect(contentRes.resolvedPath).toBe(`/api/v1/syncnotes/materials/${materialId}/content`);
  });
});
