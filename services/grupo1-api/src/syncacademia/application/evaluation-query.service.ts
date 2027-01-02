import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { MAX_HEADER_ID_LENGTH } from '../../common/constants/http.constants.js';
import {
  hasAdminEvaluationAccess,
  mapPersistedEvaluationToEnvelope,
} from '../domain/evaluation-query.policy.js';
import type { EvaluationResponseEnvelope } from '../domain/evaluation-query.types.js';
import { EvaluationQueryErrorDetail } from '../evaluation-query.constants.js';
import { SyncacademiaProblemException } from '../presentation/errors/syncacademia-problem.exception.js';
import { ErrorCode } from '../syncacademia.constants.js';
import type { AuthenticatedActor } from './ports/actor-context.port.js';
import {
  EVALUATION_QUERY_REPOSITORY_PORT,
  type EvaluationQueryRepositoryPort,
} from './ports/evaluation-query-repository.port.js';

/** Parameters supplied to `EvaluationQueryService.getEvaluation`. */
export interface GetEvaluationParams {
  evaluationId: string;
  actor: AuthenticatedActor;
  requestId: string;
}

const TRANSIENT_PRISMA_ERROR_CODES = new Set([
  'P1000',
  'P1001',
  'P1002',
  'P1003',
  'P1008',
  'P1017',
  'P2024',
]);

function isDependencyUnavailableError(error: unknown): boolean {
  if (
    error instanceof Prisma.PrismaClientInitializationError ||
    error instanceof Prisma.PrismaClientRustPanicError
  ) {
    return true;
  }

  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    return TRANSIENT_PRISMA_ERROR_CODES.has(error.code);
  }

  if (error instanceof Error) {
    const msg = error.message.toLowerCase();
    return (
      msg.includes("can't reach database") ||
      msg.includes('connection refused') ||
      msg.includes('database unavailable') ||
      msg.includes('econnrefused') ||
      msg.includes('timed out')
    );
  }

  return false;
}

/**
 * Application service serving `GET /api/v1/syncacademia/evaluaciones/{evaluationId}`.
 *
 * Authorization rule (SA-12):
 * - Administrators (`syncacademia:admin`) can view any evaluation.
 * - Students (`syncacademia:read` without admin) can only view evaluations whose
 *   `(periodId, subjectId)` matches a class in their active confirmed schedule.
 * - Unauthorized and nonexistent IDs return the exact same 404 Problem Details.
 */
@Injectable()
export class EvaluationQueryService {
  constructor(
    @Inject(EVALUATION_QUERY_REPOSITORY_PORT)
    private readonly repository: EvaluationQueryRepositoryPort,
  ) {}

  /** Returns an authorized evaluation with provenance, version, and coverage metadata. */
  async getEvaluation(
    params: GetEvaluationParams,
  ): Promise<EvaluationResponseEnvelope> {
    const evaluationId = params.evaluationId.trim();
    if (!evaluationId || evaluationId.length > MAX_HEADER_ID_LENGTH) {
      throw new SyncacademiaProblemException({
        status: HttpStatus.BAD_REQUEST,
        code: ErrorCode.BAD_REQUEST,
        detail: EvaluationQueryErrorDetail.INVALID_EVALUATION_ID,
      });
    }

    try {
      const evaluation =
        await this.repository.findEvaluationByExternalId(evaluationId);
      if (!evaluation) {
        this.throwNotFound();
      }

      if (!hasAdminEvaluationAccess(params.actor.scopes)) {
        const isEnrolled = await this.repository.hasConfirmedEnrollment(
          params.actor.actorId,
          evaluation.periodId,
          evaluation.subjectId,
        );
        if (!isEnrolled) {
          // Intentionally identical 404 to avoid disclosing foreign evaluations.
          this.throwNotFound();
        }
      }

      return mapPersistedEvaluationToEnvelope(evaluation, params.requestId);
    } catch (error) {
      if (error instanceof SyncacademiaProblemException) {
        throw error;
      }

      if (isDependencyUnavailableError(error)) {
        throw new SyncacademiaProblemException({
          status: HttpStatus.SERVICE_UNAVAILABLE,
          code: ErrorCode.DEPENDENCY_UNAVAILABLE,
          detail: EvaluationQueryErrorDetail.DEPENDENCY_UNAVAILABLE,
          retryable: true,
        });
      }

      throw error;
    }
  }

  private throwNotFound(): never {
    throw new SyncacademiaProblemException({
      status: HttpStatus.NOT_FOUND,
      code: ErrorCode.RESOURCE_NOT_FOUND,
      detail: EvaluationQueryErrorDetail.EVALUATION_NOT_FOUND,
      retryable: false,
    });
  }
}
