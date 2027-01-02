import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import { UUID_V1_TO_V5_PATTERN } from '../../common/constants/http.constants.js';
import {
  toEvaluationPlanView,
  validateEvaluationPlanInput,
} from '../domain/evaluation-plan.policy.js';
import type {
  EvaluationPlanDeleteData,
  EvaluationPlanEnvelope,
  EvaluationPlanItemInput,
  EvaluationPlanListData,
  EvaluationPlanView,
} from '../domain/evaluation-plan.types.js';
import { EvaluationPlanErrorDetail } from '../evaluation-plan.constants.js';
import { SyncacademiaProblemException } from '../presentation/errors/syncacademia-problem.exception.js';
import { ErrorCode } from '../syncacademia.constants.js';
import {
  EVALUATION_PLAN_REPOSITORY_PORT,
  type EvaluationPlanRepositoryPort,
} from './ports/evaluation-plan-repository.port.js';

/** Input payload passed to `EvaluationPlanService.confirmPlan()`. */
export interface ConfirmEvaluationPlanInput {
  documentId: string;
  courseName: string;
  evaluations: EvaluationPlanItemInput[];
}

/**
 * Application service managing confirmed per-user evaluation plans extracted
 * from uploaded course plan PDFs.
 */
@Injectable()
export class EvaluationPlanService {
  constructor(
    @Inject(EVALUATION_PLAN_REPOSITORY_PORT)
    private readonly repository: EvaluationPlanRepositoryPort,
  ) {}

  /**
   * Validates and persists a confirmed evaluation plan, replacing any previous
   * plan belonging to the same owner and documentId.
   */
  async confirmPlan(
    ownerExternalId: string,
    input: ConfirmEvaluationPlanInput,
    requestId: string,
  ): Promise<EvaluationPlanEnvelope<EvaluationPlanView>> {
    const validation = validateEvaluationPlanInput(input);
    if (!validation.valid) {
      throw new SyncacademiaProblemException({
        status: HttpStatus.UNPROCESSABLE_ENTITY,
        code: ErrorCode.INVALID_OR_INSUFFICIENT_INPUT,
        detail: validation.detail,
      });
    }

    const saved = await this.repository.upsertPlan({
      ownerExternalId,
      documentId: input.documentId.trim(),
      courseName: input.courseName.trim(),
      evaluations: input.evaluations.map((item) => ({
        title: item.title.trim(),
        date: item.date,
        time: item.time,
        weight: item.weight,
      })),
    });

    return this.wrap(toEvaluationPlanView(saved), requestId);
  }

  /** Lists all confirmed evaluation plans owned by the authenticated actor. */
  async listPlans(
    ownerExternalId: string,
    requestId: string,
  ): Promise<EvaluationPlanEnvelope<EvaluationPlanListData>> {
    const plans = await this.repository.listPlansByOwner(ownerExternalId);
    return this.wrap(
      { items: plans.map((plan) => toEvaluationPlanView(plan)) },
      requestId,
    );
  }

  /** Deletes a confirmed evaluation plan owned by the authenticated actor. */
  async deletePlan(
    ownerExternalId: string,
    planId: string,
    requestId: string,
  ): Promise<EvaluationPlanEnvelope<EvaluationPlanDeleteData>> {
    const trimmedId = planId.trim();
    if (!UUID_V1_TO_V5_PATTERN.test(trimmedId)) {
      throw new SyncacademiaProblemException({
        status: HttpStatus.BAD_REQUEST,
        code: ErrorCode.BAD_REQUEST,
        detail: EvaluationPlanErrorDetail.INVALID_PLAN_ID,
      });
    }

    const deleted = await this.repository.deletePlanByOwner(
      ownerExternalId,
      trimmedId,
    );
    if (!deleted) {
      throw new SyncacademiaProblemException({
        status: HttpStatus.NOT_FOUND,
        code: ErrorCode.RESOURCE_NOT_FOUND,
        detail: EvaluationPlanErrorDetail.PLAN_NOT_FOUND,
      });
    }

    return this.wrap({ planId: trimmedId, deleted: true }, requestId);
  }

  private wrap<T>(data: T, requestId: string): EvaluationPlanEnvelope<T> {
    return {
      data,
      meta: {
        requestId,
        generatedAt: new Date().toISOString(),
      },
    };
  }
}
