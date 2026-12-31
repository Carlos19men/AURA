import { Inject, Injectable } from '@nestjs/common';
import { ResponseCompleteness } from '../../common/constants/http.constants.js';
import type { AcademicCatalogResponse } from '../domain/academic-catalog.types.js';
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
    const data = await this.repository.findCatalogForActor(actorExternalId);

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
}
