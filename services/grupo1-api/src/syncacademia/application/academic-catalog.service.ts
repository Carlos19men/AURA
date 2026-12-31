import { Inject, Injectable } from '@nestjs/common';
import { AcademicPeriodStatus } from '@prisma/client';
import { ResponseCompleteness } from '../../common/constants/http.constants.js';
import type {
  AcademicCatalogData,
  AcademicCatalogResponse,
} from '../domain/academic-catalog.types.js';
import { AcademicCatalogDefaults } from '../syncacademia.constants.js';
import {
  ACADEMIC_CATALOG_REPOSITORY_PORT,
  type AcademicCatalogRepositoryPort,
} from './ports/academic-catalog-repository.port.js';

/** Application service returning academic periods and caller subjects. */
@Injectable()
export class AcademicCatalogService {
  constructor(
    @Inject(ACADEMIC_CATALOG_REPOSITORY_PORT)
    private readonly repository: AcademicCatalogRepositoryPort,
  ) {}

  /** Returns visible academic periods and subjects owned by the given actor. */
  async getCatalog(
    actorExternalId: string,
    requestId: string,
  ): Promise<AcademicCatalogResponse> {
    const catalog = await this.repository.findCatalogForActor(actorExternalId);
    const data = this.withGeneralSubjectFallback(catalog);

    return {
      data,
      meta: {
        requestId,
        generatedAt: new Date().toISOString(),
        completeness: ResponseCompleteness.COMPLETE,
        warnings: [],
        missingFields: [],
      },
    };
  }

  private withGeneralSubjectFallback(
    catalog: AcademicCatalogData,
  ): AcademicCatalogData {
    if (catalog.subjects.length > 0) {
      return catalog;
    }

    // Allow new accounts without an imported schedule to select a general subject.
    const generalSubjects = catalog.periods
      .filter((period) => period.status === AcademicPeriodStatus.ACTIVE)
      .map((period) => ({
        subjectId: AcademicCatalogDefaults.GENERAL_SUBJECT_ID,
        name: AcademicCatalogDefaults.GENERAL_SUBJECT_NAME,
        periodId: period.periodId,
      }));

    return {
      periods: catalog.periods,
      subjects: generalSubjects,
    };
  }
}
