import type { AcademicPeriodStatus } from '@prisma/client';
import type { ResponseCompleteness } from '../../common/constants/http.constants.js';

/** Academic period visible to the authenticated caller. */
export interface AcademicCatalogPeriodItem {
  periodId: string;
  name: string;
  status: AcademicPeriodStatus;
}

/** Subject visible to the authenticated caller within an academic period. */
export interface AcademicCatalogSubjectItem {
  subjectId: string;
  name: string;
  periodId: string;
}

/** Payload returned by the SyncAcademia catalog endpoint. */
export interface AcademicCatalogData {
  periods: AcademicCatalogPeriodItem[];
  subjects: AcademicCatalogSubjectItem[];
}

/** Standard metadata envelope returned by the SyncAcademia catalog endpoint. */
export interface AcademicCatalogMeta {
  requestId: string;
  generatedAt: string;
  completeness: ResponseCompleteness;
  warnings: string[];
  missingFields: string[];
}

/** Complete `{ data, meta }` envelope for GET /api/v1/syncacademia/catalogo. */
export interface AcademicCatalogResponse {
  data: AcademicCatalogData;
  meta: AcademicCatalogMeta;
}
