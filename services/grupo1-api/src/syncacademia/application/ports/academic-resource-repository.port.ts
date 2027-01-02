import type {
  AcademicResourceQueryFilter,
  AcademicResourceRepositoryPage,
} from '../../domain/academic-resource.types.js';

/** Injection token for the institutional academic resources repository port. */
export const ACADEMIC_RESOURCE_REPOSITORY_PORT = Symbol(
  'ACADEMIC_RESOURCE_REPOSITORY_PORT',
);

/** Read-only repository contract for guidance-only institutional academic resources. */
export interface AcademicResourceRepositoryPort {
  findResources(
    filter: AcademicResourceQueryFilter,
  ): Promise<AcademicResourceRepositoryPage>;
}
