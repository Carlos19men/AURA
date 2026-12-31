import { describe, expect, it, vi } from 'vitest';
import { AcademicPeriodStatus } from '@prisma/client';
import { ResponseCompleteness } from '../../common/constants/http.constants.js';
import type { AcademicCatalogRepositoryPort } from './ports/academic-catalog-repository.port.js';
import { AcademicCatalogService } from './academic-catalog.service.js';

describe('AcademicCatalogService', () => {
  it('should return visible periods and caller subjects with complete meta when catalog exists', async () => {
    const repository: AcademicCatalogRepositoryPort = {
      findCatalogForActor: vi.fn().mockResolvedValue({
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
      }),
    };
    const service = new AcademicCatalogService(repository);

    const result = await service.getCatalog('fixture-student-001', 'req-cat-1');

    expect(repository.findCatalogForActor).toHaveBeenCalledWith(
      'fixture-student-001',
    );
    expect(result.data).toEqual({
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
    });
    expect(result.meta.requestId).toBe('req-cat-1');
    expect(result.meta.completeness).toBe(ResponseCompleteness.COMPLETE);
    expect(result.meta.warnings).toEqual([]);
    expect(result.meta.missingFields).toEqual([]);
  });

  it('should return empty arrays when caller has no visible periods or subjects', async () => {
    const repository: AcademicCatalogRepositoryPort = {
      findCatalogForActor: vi.fn().mockResolvedValue({
        periods: [],
        subjects: [],
      }),
    };
    const service = new AcademicCatalogService(repository);

    const result = await service.getCatalog('unknown-actor', 'req-cat-2');

    expect(result.data.periods).toEqual([]);
    expect(result.data.subjects).toEqual([]);
    expect(result.meta.completeness).toBe(ResponseCompleteness.COMPLETE);
  });
});
