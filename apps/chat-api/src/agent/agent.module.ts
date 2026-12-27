import { Module } from '@nestjs/common';
import { ProvidersModule } from '../providers/providers.module.js';
import { AGENT_RUNS_REPOSITORY } from './agent.constants.js';
import { AgentExecutionService } from './application/agent-execution.service.js';
import { PrismaAgentRunsRepository } from './infrastructure/persistence/prisma-agent-runs.repository.js';

/** Agent module exposing bounded execution orchestration and run persistence. */
@Module({
  imports: [ProvidersModule],
  providers: [
    AgentExecutionService,
    PrismaAgentRunsRepository,
    {
      provide: AGENT_RUNS_REPOSITORY,
      useExisting: PrismaAgentRunsRepository,
    },
  ],
  exports: [AgentExecutionService, AGENT_RUNS_REPOSITORY, PrismaAgentRunsRepository],
})
export class AgentModule {}
