/** Single confirmed evaluation item returned by the evaluation plans API. */
export interface EvaluationPlanItemView {
  evaluationId: string;
  title: string;
  date: string;
  time: string | null;
  weight: number | null;
}

/** Confirmed evaluation plan returned by the evaluation plans API. */
export interface EvaluationPlanView {
  planId: string;
  documentId: string;
  courseName: string;
  confirmedAt: string;
  evaluations: EvaluationPlanItemView[];
}

/** List payload returned by GET /evaluation-plans. */
export interface EvaluationPlanListData {
  items: EvaluationPlanView[];
}

/** Delete payload returned by DELETE /evaluation-plans/:planId. */
export interface EvaluationPlanDeleteData {
  planId: string;
  deleted: true;
}

/** Response envelope matching SyncAcademia API conventions. */
export interface EvaluationPlanEnvelope<T> {
  data: T;
  meta: {
    requestId: string;
    generatedAt: string;
  };
}

/** Input evaluation item for POST /evaluation-plans. */
export interface EvaluationPlanItemInput {
  title: string;
  date: string;
  time: string | null;
  weight: number | null;
}

/** Input payload for POST /evaluation-plans. */
export interface UpsertEvaluationPlanInput {
  ownerExternalId: string;
  documentId: string;
  courseName: string;
  evaluations: EvaluationPlanItemInput[];
}

/** Persisted evaluation item joined with its parent plan metadata. */
export interface PersistedEvaluationWithPlan {
  evaluationId: string;
  planId: string;
  documentId: string;
  courseName: string;
  confirmedAt: Date;
  title: string;
  date: string;
  time: string | null;
  weight: number | null;
}

/** Persisted evaluation plan with ordered items. */
export interface PersistedEvaluationPlan {
  id: string;
  ownerExternalId: string;
  documentId: string;
  courseName: string;
  confirmedAt: Date;
  evaluations: Array<{
    id: string;
    ordinal: number;
    title: string;
    date: string;
    time: string | null;
    weight: number | null;
  }>;
}
