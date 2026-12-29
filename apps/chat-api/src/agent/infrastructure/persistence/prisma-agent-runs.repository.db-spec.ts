import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { EnvKey } from '../../../common/constants/app.constants.js';
import { PrismaService } from '../../../prisma/prisma.service.js';
import { AgentRunStatus, AgentToolResultStatus } from '../../agent.constants.js';
import { PrismaAgentRunsRepository } from './prisma-agent-runs.repository.js';

const hasDatabaseUrl = Boolean(process.env[EnvKey.CHAT_DATABASE_URL]);

describe.skipIf(!hasDatabaseUrl)('Agent tool call audit persistence (db)', () => {
  const prisma = new PrismaService();
  let ownerId: string | null = null;

  beforeAll(async () => {
    await prisma.onModuleInit();
  });

  afterAll(async () => {
    if (ownerId) {
      await prisma.user.deleteMany({ where: { id: ownerId } });
    }
    await prisma.onModuleDestroy();
  });

  it('should persist tool name, references, result, error code, and duration without message content', async () => {
    const owner = await prisma.user.create({
      data: {
        googleSub: `tool-audit-${randomUUID()}`,
        email: 'tool-audit@est.ucab.edu.ve',
        displayName: 'Tool Audit',
      },
    });
    ownerId = owner.id;
    const conversation = await prisma.conversation.create({
      data: { ownerId: owner.id, title: 'Auditoria' },
    });
    const run = await prisma.agentRun.create({
      data: {
        conversationId: conversation.id,
        status: AgentRunStatus.RUNNING,
        startedAt: new Date(),
      },
    });
    const repository = new PrismaAgentRunsRepository(prisma);

    await repository.recordToolCall({
      agentRunId: run.id,
      toolName: 'syncnotes_consultar_material',
      documentId: 'doc-1',
      materialId: 'material-1',
      resultStatus: AgentToolResultStatus.FAILED,
      errorCode: 'MATERIAL_NOT_FOUND',
      durationMs: 37,
    });

    const rows = await prisma.agentToolCall.findMany({ where: { agentRunId: run.id } });
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      agentRunId: run.id,
      toolName: 'syncnotes_consultar_material',
      documentId: 'doc-1',
      materialId: 'material-1',
      resultStatus: AgentToolResultStatus.FAILED,
      errorCode: 'MATERIAL_NOT_FOUND',
      durationMs: 37,
    });
    const tableColumns = await prisma.$queryRaw<Array<{ column_name: string }>>`
      SELECT column_name FROM information_schema.columns
      WHERE table_name = 'agent_tool_calls'
    `;
    const columnNames = tableColumns.map((row) => row.column_name);
    expect(columnNames).not.toContain('content');
    expect(columnNames).not.toContain('message');
    expect(columnNames).not.toContain('arguments');
  });
});
