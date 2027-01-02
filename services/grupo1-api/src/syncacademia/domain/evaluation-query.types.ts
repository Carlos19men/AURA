import type { ResponseCompleteness } from '../../common/constants/http.constants.js';
import type { AgendaSource } from './agenda.types.js';
import type { AcademicEvaluationState } from './syncacademia.enums.js';

/** Persisted AcademicEvaluation record read from PostgreSQL. */
export interface PersistedAcademicEvaluation {
  externalId: string;
  subjectId: string;
  courseOfferingId: string;
  periodId: string;
  title: string;
  dueAt: Date | null;
  kind: string;
  weightPercent: number | null;
  state: AcademicEvaluationState;
  version: number;
  sourceExternalId: string;
  sourceTitle: string;
  sourceDocumentId: string | null;
  sourceVersion: number;
  validationScope: string;
  reviewedAt: Date;
  validFrom: Date;
  validUntil: Date | null;
}

/** Public Evaluation payload matching the SyncAcademia OpenAPI contract. */
export interface EvaluationPayload {
  evaluationId: string;
  subjectId: string;
  courseOfferingId: string;
  periodId: string;
  title: string;
  dueAt: string | null;
  kind: string;
  weightPercent: number | null;
  state: AcademicEvaluationState;
  version: number;
  source: AgendaSource;
}

/** Standard `{ data, meta }` envelope returned by GET /evaluaciones/{evaluationId}. */
export interface EvaluationResponseEnvelope {
  data: EvaluationPayload;
  meta: {
    requestId: string;
    generatedAt: string;
    completeness: ResponseCompleteness;
    warnings: string[];
    missingFields: string[];
  };
}
