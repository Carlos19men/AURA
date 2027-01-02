import type { AcademicCatalogData } from '../../domain/academic-catalog.types.js';

/** Dependency injection token for the academic catalog repository port. */
export const ACADEMIC_CATALOG_REPOSITORY_PORT = Symbol(
  'ACADEMIC_CATALOG_REPOSITORY_PORT',
);

/** Read-only repository returning visible academic periods and caller subjects. */
export interface AcademicCatalogRepositoryPort {
  findCatalogForActor(actorExternalId: string): Promise<AcademicCatalogData>;
}
