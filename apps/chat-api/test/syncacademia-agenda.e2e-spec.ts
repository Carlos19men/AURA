import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AuthenticatedUser } from '../src/auth/domain/session.types.js';
import { G1CatalogExecutorService } from '../src/g1-catalog/application/g1-catalog-executor.service.js';
import { G1CatalogError } from '../src/g1-catalog/domain/g1-operation.types.js';
import {
  G1CallerContext,
  G1CatalogErrorCode,
  G1OperationId,
} from '../src/g1-catalog/g1-catalog.constants.js';
import { SyncacademiaAgendaController } from '../src/g1-catalog/presentation/syncacademia-agenda.controller.js';

const TEST_USER: AuthenticatedUser = {
  userId: 'user-student-001',
  email: 'student@example.edu',
  displayName: 'Student One',
  role: 'USER',
  sessionId: 'sess-001',
  expiresAt: new Date('2027-01-01T00:00:00.000Z'),
};

describe('SyncacademiaAgendaController (e2e)', () => {
  let app: INestApplication;
  const executeMock = vi.fn();

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({
      controllers: [SyncacademiaAgendaController],
      providers: [
        {
          provide: G1CatalogExecutorService,
          useValue: { execute: executeMock },
        },
      ],
    }).compile();

    app = moduleRef.createNestApplication();
    app.use((req: { user?: AuthenticatedUser }, _res: unknown, next: () => void) => {
      req.user = TEST_USER;
      next();
    });
    await app.init();
  });

  beforeEach(() => {
    executeMock.mockReset();
  });

  afterAll(async () => {
    await app.close();
  });

  it('should return agenda for authenticated student when query is valid', async () => {
    const agendaResponse = {
      data: {
        periodId: 'period-2026-1',
        classes: [],
        evaluations: [],
        academicDates: [],
      },
      meta: {
        requestId: 'req-e2e-001',
        generatedAt: '2026-12-06T10:00:00-04:00',
        completeness: 'complete',
        warnings: [],
        missingFields: [],
      },
    };
    executeMock.mockResolvedValueOnce({ data: agendaResponse });

    const response = await request(app.getHttpServer())
      .get('/g1/syncacademia/agenda')
      .query({
        periodId: 'period-2026-1',
        from: '2026-12-07T00:00:00-04:00',
        to: '2026-12-13T23:59:59-04:00',
      })
      .expect(200);

    expect(response.body).toEqual(agendaResponse);
    expect(executeMock).toHaveBeenCalledWith({
      operationId: G1OperationId.SYNCACADEMIA_CONSULTAR_AGENDA,
      callerContext: G1CallerContext.AGENT,
      user: TEST_USER,
      input: {
        query: {
          periodId: 'period-2026-1',
          from: '2026-12-07T00:00:00-04:00',
          to: '2026-12-13T23:59:59-04:00',
        },
      },
    });
  });

  it('should preserve partial completeness and warning when no schedule is confirmed', async () => {
    const partialResponse = {
      data: {
        periodId: 'period-2026-1',
        classes: [],
        evaluations: [],
        academicDates: [],
      },
      meta: {
        requestId: 'req-e2e-002',
        generatedAt: '2026-12-06T10:00:00-04:00',
        completeness: 'partial',
        warnings: ['No confirmed academic schedule found for this period.'],
        missingFields: ['classes'],
      },
    };
    executeMock.mockResolvedValueOnce({ data: partialResponse });

    const response = await request(app.getHttpServer())
      .get('/g1/syncacademia/agenda')
      .query({
        periodId: 'period-2026-1',
        from: '2026-12-07T00:00:00-04:00',
        to: '2026-12-13T23:59:59-04:00',
      })
      .expect(200);

    expect(response.body.meta.completeness).toBe('partial');
    expect(response.body.meta.warnings).toEqual([
      'No confirmed academic schedule found for this period.',
    ]);
  });

  it('should reject userId query parameter with 400 G1_INVALID_INPUT', async () => {
    const response = await request(app.getHttpServer())
      .get('/g1/syncacademia/agenda')
      .query({
        periodId: 'period-2026-1',
        from: '2026-12-07T00:00:00-04:00',
        to: '2026-12-13T23:59:59-04:00',
        userId: 'other-user',
      })
      .expect(400);

    expect(response.body.code).toBe(G1CatalogErrorCode.G1_INVALID_INPUT);
    expect(executeMock).not.toHaveBeenCalled();
  });

  it('should map G1CatalogError to HTTP status and body', async () => {
    executeMock.mockRejectedValueOnce(new G1CatalogError(G1CatalogErrorCode.G1_UPSTREAM_TIMEOUT));

    const response = await request(app.getHttpServer())
      .get('/g1/syncacademia/agenda')
      .query({
        periodId: 'period-2026-1',
        from: '2026-12-07T00:00:00-04:00',
        to: '2026-12-13T23:59:59-04:00',
      })
      .expect(504);

    expect(response.body.code).toBe(G1CatalogErrorCode.G1_UPSTREAM_TIMEOUT);
  });
});
