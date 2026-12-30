import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../prisma/prisma.service.js';
import type { AcademicCatalogRepositoryPort } from '../../application/ports/academic-catalog-repository.port.js';
import type {
  AcademicCatalogData,
  AcademicCatalogSubjectItem,
} from '../../domain/academic-catalog.types.js';

/**
 * Prisma-backed read-only repository returning visible academic periods and
 * subjects owned by the authenticated actor, using stable external IDs.
 */
@Injectable()
export class PrismaAcademicCatalogRepository
  implements AcademicCatalogRepositoryPort
{
  constructor(private readonly prisma: PrismaService) {}

  async findCatalogForActor(
    actorExternalId: string,
  ): Promise<AcademicCatalogData> {
    const [periods, courses] = await Promise.all([
      this.prisma.academicPeriod.findMany({
        select: {
          externalId: true,
          name: true,
          status: true,
        },
        orderBy: [{ startsAt: 'desc' }, { externalId: 'asc' }],
      }),
      this.prisma.course.findMany({
        where: {
          owner: {
            externalId: actorExternalId,
          },
        },
        select: {
          subjectId: true,
          name: true,
          period: {
            select: {
              externalId: true,
            },
          },
        },
        orderBy: [{ name: 'asc' }, { subjectId: 'asc' }],
      }),
    ]);

    const seenSubjects = new Set<string>();
    const subjects: AcademicCatalogSubjectItem[] = [];
    for (const course of courses) {
      const periodId = course.period.externalId;
      const dedupeKey = `${periodId}:${course.subjectId}`;
      if (seenSubjects.has(dedupeKey)) {
        continue;
      }
      seenSubjects.add(dedupeKey);
      subjects.push({
        subjectId: course.subjectId,
        name: course.name,
        periodId,
      });
    }

    return {
      periods: periods.map((period) => ({
        periodId: period.externalId,
        name: period.name,
        status: period.status,
      })),
      subjects,
    };
  }
}
