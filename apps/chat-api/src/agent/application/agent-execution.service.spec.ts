import { HttpException, HttpStatus } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { EnvKey } from '../../common/constants/app.constants.js';
import { ChatMessageRole } from '../../conversations/conversations.constants.js';
import type { ConversationMessage } from '../../conversations/domain/conversations.types.js';
import type { LlmProviderPort } from '../../providers/application/llm-provider.port.js';
import { LlmProviderError } from '../../providers/domain/llm-provider.types.js';
import { LlmErrorCode, LlmProviderName } from '../../providers/providers.constants.js';
import { AgentRunStatus } from '../agent.constants.js';
import type { AgentRunRecord } from '../domain/agent.types.js';
import { AgentExecutionService } from './agent-execution.service.js';
import type { AgentRunsRepositoryPort } from './agent-runs.repository.port.js';

const CONVERSATION_ID = '2f7f3822-2ce4-4b2c-9881-51a653924c72';
const RUN_ID = '91a1c3f4-51a4-4f6a-8c3e-6b4e93db1a22';

function makeRun(overrides: Partial<AgentRunRecord> = {}): AgentRunRecord {
  return {
    id: RUN_ID,
    conversationId: CONVERSATION_ID,
    status: AgentRunStatus.QUEUED,
    startedAt: null,
    finishedAt: null,
    errorCode: null,
    createdAt: new Date('2026-12-27T15:00:00.000Z'),
    ...overrides,
  };
}

describe('AgentExecutionService', () => {
  let generateResponseMock: ReturnType<typeof vi.fn<LlmProviderPort['generateResponse']>>;
  let createRunMock: ReturnType<typeof vi.fn<AgentRunsRepositoryPort['createRun']>>;
  let markRunningMock: ReturnType<typeof vi.fn<AgentRunsRepositoryPort['markRunning']>>;
  let markSucceededMock: ReturnType<typeof vi.fn<AgentRunsRepositoryPort['markSucceeded']>>;
  let markFailedMock: ReturnType<typeof vi.fn<AgentRunsRepositoryPort['markFailed']>>;
  let listRunsMock: ReturnType<typeof vi.fn<AgentRunsRepositoryPort['listRunsByConversation']>>;
  let service: AgentExecutionService;

  beforeEach(() => {
    generateResponseMock = vi.fn<LlmProviderPort['generateResponse']>();
    createRunMock = vi.fn<AgentRunsRepositoryPort['createRun']>().mockResolvedValue(makeRun());
    markRunningMock = vi
      .fn<AgentRunsRepositoryPort['markRunning']>()
      .mockImplementation(async (runId, startedAt) =>
        makeRun({ id: runId, status: AgentRunStatus.RUNNING, startedAt }),
      );
    markSucceededMock = vi
      .fn<AgentRunsRepositoryPort['markSucceeded']>()
      .mockImplementation(async (runId, finishedAt) =>
        makeRun({
          id: runId,
          status: AgentRunStatus.SUCCEEDED,
          startedAt: new Date('2026-12-27T15:00:00.100Z'),
          finishedAt,
        }),
      );
    markFailedMock = vi
      .fn<AgentRunsRepositoryPort['markFailed']>()
      .mockImplementation(async (runId, finishedAt, errorCode) =>
        makeRun({
          id: runId,
          status: AgentRunStatus.FAILED,
          startedAt: new Date('2026-12-27T15:00:00.100Z'),
          finishedAt,
          errorCode,
        }),
      );
    listRunsMock = vi.fn<AgentRunsRepositoryPort['listRunsByConversation']>().mockResolvedValue([]);

    const llmProvider: LlmProviderPort = {
      providerName: LlmProviderName.GEMINI,
      isConfigured: () => true,
      generateResponse: generateResponseMock,
    };

    const runsRepository: AgentRunsRepositoryPort = {
      createRun: createRunMock,
      markRunning: markRunningMock,
      markSucceeded: markSucceededMock,
      markFailed: markFailedMock,
      listRunsByConversation: listRunsMock,
    };

    const configService = new ConfigService({
      [EnvKey.GEMINI_MAX_CONTEXT_MESSAGES]: 10,
      [EnvKey.GEMINI_MAX_CONTEXT_CHARS]: 4000,
      [EnvKey.GEMINI_TIMEOUT_MS]: 10_000,
      [EnvKey.GEMINI_MAX_STEPS]: 3,
      [EnvKey.GEMINI_MAX_OUTPUT_TOKENS]: 512,
    });

    service = new AgentExecutionService(llmProvider, runsRepository, configService);
  });

  it('should persist QUEUED -> RUNNING -> SUCCEEDED transitions and assistant message on success', async () => {
    generateResponseMock.mockResolvedValue({
      text: 'Respuesta de prueba de Gemini',
      model: 'gemini-3.5-flash-lite',
    });

    const userMessage: ConversationMessage = {
      id: '00000000-0000-4000-8000-000000000010',
      conversationId: CONVERSATION_ID,
      role: ChatMessageRole.USER,
      content: 'Hola AURA',
      sequence: 1,
      createdAt: new Date('2026-12-27T15:00:00.000Z'),
    };
    const assistantMessage: ConversationMessage = {
      id: '00000000-0000-4000-8000-000000000011',
      conversationId: CONVERSATION_ID,
      role: ChatMessageRole.ASSISTANT,
      content: 'Respuesta de prueba de Gemini',
      sequence: 2,
      createdAt: new Date('2026-12-27T15:00:01.000Z'),
    };
    const persistAssistantMessage = vi.fn().mockResolvedValue(assistantMessage);

    const result = await service.executeTurn({
      conversationId: CONVERSATION_ID,
      history: [userMessage],
      persistAssistantMessage,
    });

    expect(createRunMock).toHaveBeenCalledWith(CONVERSATION_ID);
    expect(markRunningMock).toHaveBeenCalledWith(RUN_ID, expect.any(Date));
    expect(persistAssistantMessage).toHaveBeenCalledWith('Respuesta de prueba de Gemini');
    expect(markSucceededMock).toHaveBeenCalledWith(RUN_ID, expect.any(Date));
    expect(markFailedMock).not.toHaveBeenCalled();
    expect(result.run.status).toBe(AgentRunStatus.SUCCEEDED);
    expect(result.assistantMessage).toEqual(assistantMessage);
    expect(result.model).toBe('gemini-3.5-flash-lite');
  });

  it('should mark run FAILED with LLM_QUOTA_EXCEEDED and throw explicit 429 error on quota exhaustion', async () => {
    generateResponseMock.mockRejectedValue(new LlmProviderError(LlmErrorCode.LLM_QUOTA_EXCEEDED));
    const persistAssistantMessage = vi.fn();

    try {
      await service.executeTurn({
        conversationId: CONVERSATION_ID,
        history: [
          {
            id: '00000000-0000-4000-8000-000000000010',
            conversationId: CONVERSATION_ID,
            role: ChatMessageRole.USER,
            content: 'Hola AURA',
            sequence: 1,
            createdAt: new Date('2026-12-27T15:00:00.000Z'),
          },
        ],
        persistAssistantMessage,
      });
      expect.unreachable('Expected HttpException to be thrown');
    } catch (error) {
      expect(error).toBeInstanceOf(HttpException);
      const httpError = error as HttpException;
      expect(httpError.getStatus()).toBe(HttpStatus.TOO_MANY_REQUESTS);
      expect(httpError.getResponse()).toMatchObject({
        code: LlmErrorCode.LLM_QUOTA_EXCEEDED,
        details: { agentRunId: RUN_ID },
      });
    }

    expect(persistAssistantMessage).not.toHaveBeenCalled();
    expect(markFailedMock).toHaveBeenCalledWith(
      RUN_ID,
      expect.any(Date),
      LlmErrorCode.LLM_QUOTA_EXCEEDED,
    );
    expect(markSucceededMock).not.toHaveBeenCalled();
  });
});
