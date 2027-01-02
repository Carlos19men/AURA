import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../prisma/prisma.service.js';
import type { EvaluationPlanRepositoryPort } from '../../application/ports/evaluation-plan-repository.port.js';
import type {
  PersistedEvaluationPlan,
  PersistedEvaluationWithPlan,
  UpsertEvaluationPlanInput,
} from '../../domain/evaluation-plan.types.js';

/**
 * Prisma-backed repository storing confirmed evaluation plans and their items
 * strictly scoped by `ownerExternalId`.
 */
@Injectable()
export class PrismaEvaluationPlanRepository
  implements EvaluationPlanRepositoryPort
{
  constructor(private readonly prisma: PrismaService) {}

  async upsertPlan(
    input: UpsertEvaluationPlanInput,
  ): Promise<PersistedEvaluationPlan> {
    const confirmedAt = new Date();
    const saved = await this.prisma.$transaction(async (tx) => {
      const plan = await tx.evaluationPlan.upsert({
        where: {
          ownerExternalId_documentId: {
            ownerExternalId: input.ownerExternalId,
            documentId: input.documentId,
          },
        },
        create: {
          ownerExternalId: input.ownerExternalId,
          documentId: input.documentId,
          courseName: input.courseName,
          confirmedAt,
        },
        update: {
          courseName: input.courseName,
          confirmedAt,
        },
      });

      await tx.evaluationPlanItem.deleteMany({
        where: { planId: plan.id },
      });

      await tx.evaluationPlanItem.createMany({
        data: input.evaluations.map((item, index) => ({
          planId: plan.id,
          ordinal: index,
          title: item.title,
          date: item.date,
          time: item.time,
          weight: item.weight,
        })),
      });

      return tx.evaluationPlan.findUniqueOrThrow({
        where: { id: plan.id },
        include: {
          evaluations: {
            orderBy: { ordinal: 'asc' },
          },
        },
      });
    });

    return saved;
  }

  async listPlansByOwner(
    ownerExternalId: string,
  ): Promise<PersistedEvaluationPlan[]> {
    return this.prisma.evaluationPlan.findMany({
      where: { ownerExternalId },
      orderBy: { confirmedAt: 'desc' },
      include: {
        evaluations: {
          orderBy: { ordinal: 'asc' },
        },
      },
    });
  }

  async deletePlanByOwner(
    ownerExternalId: string,
    planId: string,
  ): Promise<boolean> {
    const result = await this.prisma.evaluationPlan.deleteMany({
      where: {
        id: planId,
        ownerExternalId,
      },
    });
    return result.count > 0;
  }

  async findEvaluationsByOwner(
    ownerExternalId: string,
  ): Promise<PersistedEvaluationWithPlan[]> {
    const items = await this.prisma.evaluationPlanItem.findMany({
      where: {
        plan: { ownerExternalId },
      },
      orderBy: [{ date: 'asc' }, { ordinal: 'asc' }],
      select: {
        id: true,
        title: true,
        date: true,
        time: true,
        weight: true,
        plan: {
          select: {
            id: true,
            documentId: true,
            courseName: true,
            confirmedAt: true,
          },
        },
      },
    });

    return items.map((item) => ({
      evaluationId: item.id,
      planId: item.plan.id,
      documentId: item.plan.documentId,
      courseName: item.plan.courseName,
      confirmedAt: item.plan.confirmedAt,
      title: item.title,
      date: item.date,
      time: item.time,
      weight: item.weight,
    }));
  }
}
