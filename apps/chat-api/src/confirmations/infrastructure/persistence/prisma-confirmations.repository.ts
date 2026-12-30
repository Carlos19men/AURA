import { Injectable } from '@nestjs/common';
import { ConfirmationStatus, type Prisma } from '../../../../generated/client/index.js';
import { PrismaService } from '../../../prisma/prisma.service.js';
import type {
  ConfirmationRecord,
  ConfirmationsRepositoryPort,
  ConsumeConfirmationInput,
  CreateConfirmationInput,
  ResolveConfirmationInput,
} from '../../application/confirmations.repository.port.js';

const CONFIRMATION_SELECT = {
  id: true,
  userId: true,
  agentRunId: true,
  operation: true,
  parameters: true,
  parametersHash: true,
  parametersVersion: true,
  status: true,
  expiresAt: true,
  resolvedAt: true,
  consumedAt: true,
  consumedIdempotencyKey: true,
  createdAt: true,
} as const;

type ConfirmationRow = Prisma.ConfirmationGetPayload<{
  select: typeof CONFIRMATION_SELECT;
}>;

function toRecord(row: ConfirmationRow): ConfirmationRecord {
  return {
    ...row,
    parameters: row.parameters as Record<string, unknown> | null,
  };
}

/** Prisma implementation of `ConfirmationsRepositoryPort` with atomic transitions. */
@Injectable()
export class PrismaConfirmationsRepository
  implements ConfirmationsRepositoryPort
{
  constructor(private readonly prisma: PrismaService) {}

  async create(input: CreateConfirmationInput): Promise<ConfirmationRecord> {
    const row = await this.prisma.confirmation.create({
      data: {
        userId: input.userId,
        agentRunId: input.agentRunId ?? null,
        operation: input.operation,
        parameters: input.parameters as Prisma.InputJsonObject,
        parametersHash: input.parametersHash,
        parametersVersion: input.parametersVersion,
        status: ConfirmationStatus.PENDING,
        expiresAt: input.expiresAt,
      },
      select: CONFIRMATION_SELECT,
    });
    return toRecord(row);
  }

  async isAgentRunOwnedBy(
    agentRunId: string,
    userId: string,
  ): Promise<boolean> {
    const run = await this.prisma.agentRun.findFirst({
      where: { id: agentRunId, conversation: { ownerId: userId } },
      select: { id: true },
    });
    return run !== null;
  }

  async findById(id: string): Promise<ConfirmationRecord | null> {
    const row = await this.prisma.confirmation.findUnique({
      where: { id },
      select: CONFIRMATION_SELECT,
    });
    return row ? toRecord(row) : null;
  }

  async markExpiredIfActive(id: string, now: Date): Promise<boolean> {
    const result = await this.prisma.confirmation.updateMany({
      where: {
        id,
        status: {
          in: [ConfirmationStatus.PENDING, ConfirmationStatus.CONFIRMED],
        },
        expiresAt: { lte: now },
      },
      data: {
        status: ConfirmationStatus.EXPIRED,
        resolvedAt: now,
      },
    });
    return result.count > 0;
  }

  async resolveIfPending(
    input: ResolveConfirmationInput,
  ): Promise<ConfirmationRecord | null> {
    const result = await this.prisma.confirmation.updateMany({
      where: {
        id: input.id,
        userId: input.userId,
        status: ConfirmationStatus.PENDING,
        expiresAt: { gt: input.now },
      },
      data: {
        status: input.nextStatus,
        resolvedAt: input.resolvedAt,
      },
    });
    if (result.count === 0) {
      return null;
    }
    return this.findById(input.id);
  }

  async consumeIfConfirmed(
    input: ConsumeConfirmationInput,
  ): Promise<ConfirmationRecord | null> {
    const result = await this.prisma.confirmation.updateMany({
      where: {
        id: input.id,
        userId: input.userId,
        operation: input.operation,
        parametersHash: input.parametersHash,
        parametersVersion: input.parametersVersion,
        status: ConfirmationStatus.CONFIRMED,
        expiresAt: { gt: input.now },
      },
      data: {
        status: ConfirmationStatus.CONSUMED,
        consumedAt: input.now,
        consumedIdempotencyKey: input.idempotencyKey,
      },
    });
    if (result.count === 0) {
      return null;
    }
    return this.findById(input.id);
  }
}
