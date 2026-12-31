import { HttpException, HttpStatus } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import type { AuthenticatedUser } from '../../auth/domain/session.types.js';
import { ChatUserRole } from '../../conversations/conversations.constants.js';
import type { G1CatalogExecutorService } from '../application/g1-catalog-executor.service.js';
import { G1CatalogError } from '../domain/g1-operation.types.js';
import {
  G1CallerContext,
  G1CatalogErrorCode,
  G1OperationId,
} from '../g1-catalog.constants.js';
import { SyncacademiaCatalogController } from './syncacademia-catalog.controller.js';

const TEST_USER: AuthenticatedUser = {
  id: '550e8400-e29b-41d4-a716-446655440001',
  email: 'student@example.com',
  displayName: 'Fixture Student',
  role: ChatUserRole.USER,
  sessionId: 'session-001',
};

describe('SyncacademiaCatalogController', () => {
  it('should execute catalog operation with delegated user when called', async () => {
    const payload = {
      data: {
        periods: [
          {
            periodId: 'period-2026-1',
            name: '2026-1',
            status: 'ACTIVE',
          },
        ],
        subjects: [
          {
            subjectId: 'subject-calculo-1',
            name: 'Cálculo I',
            periodId: 'period-2026-1',
          },
        ],
      },
      meta: {
        requestId: 'req-cat-1',
        generatedAt: '2026-12-30T16:00:00.000Z',
        completeness: 'complete' as const,
        warnings: [],
        missingFields: [],
      },
    };
    const executor = {
      execute: vi.fn().mockResolvedValue({ data: payload }),
    } as unknown as G1CatalogExecutorService;
    const controller = new SyncacademiaCatalogController(executor);

    const result = await controller.getCatalog(TEST_USER);

    expect(executor.execute).toHaveBeenCalledWith({
      operationId: G1OperationId.SYNCACADEMIA_CONSULTAR_CATALOGO,
      callerContext: G1CallerContext.AGENT,
      user: TEST_USER,
      input: {},
    });
    expect(result).toEqual(payload);
  });

  it('should map G1CatalogError to HttpException when upstream fails', async () => {
    const executor = {
      execute: vi
        .fn()
        .mockRejectedValue(
          new G1CatalogError(G1CatalogErrorCode.G1_UPSTREAM_UNAVAILABLE),
        ),
    } as unknown as G1CatalogExecutorService;
    const controller = new SyncacademiaCatalogController(executor);

    await expect(controller.getCatalog(TEST_USER)).rejects.toThrow(
      HttpException,
    );
    await expect(controller.getCatalog(TEST_USER)).rejects.toMatchObject({
      status: HttpStatus.SERVICE_UNAVAILABLE,
    });
  });
});
