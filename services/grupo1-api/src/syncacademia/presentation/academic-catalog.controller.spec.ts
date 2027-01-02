import { HttpStatus } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { AcademicPeriodStatus } from '@prisma/client';
import { ResponseCompleteness } from '../../common/constants/http.constants.js';
import type { AcademicCatalogService } from '../application/academic-catalog.service.js';
import { AuthContextMode } from '../domain/syncacademia.enums.js';
import {
  ErrorCode,
  SyncacademiaErrorDetail,
} from '../syncacademia.constants.js';
import { AcademicCatalogController } from './academic-catalog.controller.js';
import { SyncacademiaProblemException } from './errors/syncacademia-problem.exception.js';
import type { SyncacademiaAuthenticatedRequest } from './guards/actor-context.guard.js';

describe('AcademicCatalogController', () => {
  it('should return catalog envelope when actor context is present', async () => {
    const expected = {
      data: {
        periods: [
          {
            periodId: 'period-2026-1',
            name: '2026-1',
            status: AcademicPeriodStatus.ACTIVE,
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
        requestId: 'req-cat-ctrl-1',
        generatedAt: '2026-12-30T16:00:00.000Z',
        completeness: ResponseCompleteness.COMPLETE,
        warnings: [],
        missingFields: [],
      },
    };
    const service = {
      getCatalog: vi.fn().mockResolvedValue(expected),
    } as unknown as AcademicCatalogService;
    const controller = new AcademicCatalogController(service);
    const request = {
      requestId: 'req-cat-ctrl-1',
      actor: {
        actorId: 'fixture-student-001',
        scopes: ['syncacademia:read'],
        mode: AuthContextMode.PLATFORM_AUTH,
      },
    } as unknown as SyncacademiaAuthenticatedRequest;

    const result = await controller.getCatalog(request);

    expect(service.getCatalog).toHaveBeenCalledWith(
      'fixture-student-001',
      'req-cat-ctrl-1',
    );
    expect(result).toEqual(expected);
  });

  it('should throw unauthorized problem when actor context is missing', async () => {
    const service = {
      getCatalog: vi.fn(),
    } as unknown as AcademicCatalogService;
    const controller = new AcademicCatalogController(service);
    const request = {
      requestId: 'req-cat-ctrl-2',
    } as unknown as SyncacademiaAuthenticatedRequest;

    await expect(controller.getCatalog(request)).rejects.toThrow(
      SyncacademiaProblemException,
    );
    await expect(controller.getCatalog(request)).rejects.toMatchObject({
      status: HttpStatus.UNAUTHORIZED,
      code: ErrorCode.AUTHENTICATION_REQUIRED,
      detail: SyncacademiaErrorDetail.MISSING_ACTOR_CONTEXT,
    });
  });
});
