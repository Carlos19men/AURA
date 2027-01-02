import { Injectable } from '@nestjs/common';
import {
  AcademicEvaluationState as PrismaEvaluationState,
  AcademicLoadStatus,
} from '@prisma/client';
import { PrismaService } from '../../../prisma/prisma.service.js';
import type { EvaluationQueryRepositoryPort } from '../../application/ports/evaluation-query-repository.port.js';
import type { PersistedAcademicEvaluation } from '../../domain/evaluation-query.types.js';
import { AcademicEvaluationState } from '../../domain/syncacademia.enums.js';

const PRISMA_STATE_TO_DOMAIN: Record<
  PrismaEvaluationState,
  AcademicEvaluationState
> = {
  [PrismaEvaluationState.SCHEDULED]: AcademicEvaluationState.SCHEDULED,
  [PrismaEvaluationState.CANCELLED]: AcademicEvaluationState.CANCELLED,
};

/** Prisma-backed read-only repository for SA-12 evaluation queries. */
@Injectable()
export class PrismaEvaluationQueryRepository
  implements EvaluationQueryRepositoryPort
{
  constructor(private readonly prisma: PrismaService) {}

  async findEvaluationByExternalId(
    evaluationId: string,
  ): Promise<PersistedAcademicEvaluation | null> {
    const row = await this.prisma.academicEvaluation.findUnique({
      where: { externalId: evaluationId },
      select: {
        externalId: true,
        subjectId: true,
        courseOfferingId: true,
        periodId: true,
        title: true,
        dueAt: true,
        kind: true,
        weightPercent: true,
        state: true,
        version: true,
        sourceExternalId: true,
        sourceTitle: true,
        sourceDocumentId: true,
        sourceVersion: true,
        validationScope: true,
        reviewedAt: true,
        validFrom: true,
        validUntil: true,
      },
    });

    if (!row) {
      return null;
    }

    return {
      ...row,
      state: PRISMA_STATE_TO_DOMAIN[row.state],
    };
  }

  async hasConfirmedEnrollment(
    ownerExternalId: string,
    periodExternalId: string,
    subjectId: string,
  ): Promise<boolean> {
    const match = await this.prisma.academicLoadClass.findFirst({
      where: {
        subjectId,
        load: {
          status: AcademicLoadStatus.ACTIVE,
          owner: { externalId: ownerExternalId },
          period: { externalId: periodExternalId },
        },
      },
      select: { id: true },
    });

    return match !== null;
  }
}
