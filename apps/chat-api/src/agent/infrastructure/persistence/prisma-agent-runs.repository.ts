import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../prisma/prisma.service.js';
import { AgentRunStatus } from '../../agent.constants.js';
import type { AgentRunsRepositoryPort } from '../../application/agent-runs.repository.port.js';
import type { AgentRunRecord, RecordAgentToolCallInput } from '../../domain/agent.types.js';

/** Prisma implementation of the agent runs repository port. */
@Injectable()
export class PrismaAgentRunsRepository implements AgentRunsRepositoryPort {
  constructor(private readonly prisma: PrismaService) {}

  async createRun(conversationId: string): Promise<AgentRunRecord> {
    return this.prisma.agentRun.create({
      data: {
        conversationId,
        status: AgentRunStatus.QUEUED,
      },
    });
  }

  async markRunning(runId: string, startedAt: Date): Promise<AgentRunRecord> {
    return this.prisma.agentRun.update({
      where: { id: runId },
      data: {
        status: AgentRunStatus.RUNNING,
        startedAt,
      },
    });
  }

  async markSucceeded(runId: string, finishedAt: Date): Promise<AgentRunRecord> {
    return this.prisma.agentRun.update({
      where: { id: runId },
      data: {
        status: AgentRunStatus.SUCCEEDED,
        finishedAt,
        errorCode: null,
      },
    });
  }

  async markFailed(runId: string, finishedAt: Date, errorCode: string): Promise<AgentRunRecord> {
    return this.prisma.agentRun.update({
      where: { id: runId },
      data: {
        status: AgentRunStatus.FAILED,
        finishedAt,
        errorCode,
      },
    });
  }

  async markCancelled(runId: string, finishedAt: Date): Promise<AgentRunRecord> {
    return this.prisma.agentRun.update({
      where: { id: runId },
      data: { status: AgentRunStatus.CANCELLED, finishedAt },
    });
  }

  async listRunsByConversation(conversationId: string, ownerId: string): Promise<AgentRunRecord[]> {
    return this.prisma.agentRun.findMany({
      where: {
        conversationId,
        conversation: {
          ownerId,
        },
      },
      orderBy: { createdAt: 'asc' },
    });
  }

  async recordToolCall(input: RecordAgentToolCallInput): Promise<void> {
    await this.prisma.agentToolCall.create({ data: input });
  }
}
