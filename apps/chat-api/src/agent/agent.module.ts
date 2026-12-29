import { Module } from '@nestjs/common';
import { DocumentsModule } from '../documents/documents.module.js';
import { G1CatalogModule } from '../g1-catalog/g1-catalog.module.js';
import { ProvidersModule } from '../providers/providers.module.js';
import { AGENT_RUNS_REPOSITORY } from './agent.constants.js';
import { AgentExecutionService } from './application/agent-execution.service.js';
import { PrismaAgentRunsRepository } from './infrastructure/persistence/prisma-agent-runs.repository.js';

/** Agent module exposing bounded execution orchestration and run persistence. */
@Module({
  imports: [ProvidersModule, G1CatalogModule, DocumentsModule],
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
