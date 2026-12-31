import { AcademicPeriodStatus } from '@prisma/client';
import { describe, expect, it, vi } from 'vitest';
import type { PrismaService } from '../../../prisma/prisma.service.js';
import { PrismaAcademicCatalogRepository } from './prisma-academic-catalog.repository.js';

describe('PrismaAcademicCatalogRepository', () => {
  it('should return external period ids and deduplicated subject ids for the caller', async () => {
    const prisma = {
      academicPeriod: {
        findMany: vi.fn().mockResolvedValue([
          {
            externalId: 'period-2026-1',
            name: '2026-1',
            status: AcademicPeriodStatus.ACTIVE,
          },
        ]),
      },
      course: {
        findMany: vi.fn().mockResolvedValue([
          {
            subjectId: 'subject-calculo-1',
            name: 'Cálculo I',
            period: { externalId: 'period-2026-1' },
          },
          {
            subjectId: 'subject-calculo-1',
            name: 'Cálculo I',
            period: { externalId: 'period-2026-1' },
          },
        ]),
      },
    } as unknown as PrismaService;
    const repository = new PrismaAcademicCatalogRepository(prisma);

    const result = await repository.findCatalogForActor('fixture-student-001');

    expect(prisma.course.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          owner: {
            externalId: 'fixture-student-001',
          },
        },
      }),
    );
    expect(result).toEqual({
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
  });
});
