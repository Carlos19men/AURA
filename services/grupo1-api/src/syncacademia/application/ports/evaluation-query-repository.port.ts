import type { PersistedAcademicEvaluation } from '../../domain/evaluation-query.types.js';

/** Injection token for the SyncAcademia evaluation query read repository. */
export const EVALUATION_QUERY_REPOSITORY_PORT = Symbol(
  'EVALUATION_QUERY_REPOSITORY_PORT',
);

/** Read-only repository port loading evaluations and confirmed subject membership. */
export interface EvaluationQueryRepositoryPort {
  findEvaluationByExternalId(
    evaluationId: string,
  ): Promise<PersistedAcademicEvaluation | null>;

  /**
   * Checks whether `ownerExternalId` has an active confirmed `AcademicLoad`
   * containing `subjectId` within the exact academic period `periodExternalId`.
   */
  hasConfirmedEnrollment(
    ownerExternalId: string,
    periodExternalId: string,
    subjectId: string,
  ): Promise<boolean>;
}
