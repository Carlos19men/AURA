import type {
  PersistedEvaluationPlan,
  PersistedEvaluationWithPlan,
  UpsertEvaluationPlanInput,
} from '../../domain/evaluation-plan.types.js';

/** Injection token for the evaluation plans persistence port. */
export const EVALUATION_PLAN_REPOSITORY_PORT = Symbol(
  'EVALUATION_PLAN_REPOSITORY_PORT',
);

/** Persistence port for confirmed student evaluation plans. */
export interface EvaluationPlanRepositoryPort {
  upsertPlan(
    input: UpsertEvaluationPlanInput,
  ): Promise<PersistedEvaluationPlan>;

  listPlansByOwner(
    ownerExternalId: string,
  ): Promise<PersistedEvaluationPlan[]>;

  deletePlanByOwner(ownerExternalId: string, planId: string): Promise<boolean>;

  findEvaluationsByOwner(
    ownerExternalId: string,
  ): Promise<PersistedEvaluationWithPlan[]>;
}
