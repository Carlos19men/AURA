import { HttpException, Inject, Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  DEFAULT_GEMINI_MAX_CONTEXT_CHARS,
  DEFAULT_GEMINI_MAX_CONTEXT_MESSAGES,
  DEFAULT_GEMINI_MAX_OUTPUT_TOKENS,
  DEFAULT_GEMINI_MAX_STEPS,
  DEFAULT_GEMINI_TIMEOUT_MS,
  EnvKey,
} from '../../common/constants/app.constants.js';
import type { LlmProviderPort } from '../../providers/application/llm-provider.port.js';
import { LlmProviderError } from '../../providers/domain/llm-provider.types.js';
import { LLM_PROVIDER } from '../../providers/providers.constants.js';
import {
  AGENT_ERROR_HTTP_STATUS,
  AGENT_ERROR_MESSAGES,
  AGENT_RUNS_REPOSITORY,
  AgentErrorCode,
  AURA_SYSTEM_PROMPT,
} from '../agent.constants.js';
import type {
  AgentExecutionLimits,
  AgentRunRecord,
  ExecuteAgentTurnInput,
  ExecuteAgentTurnResult,
} from '../domain/agent.types.js';
import { buildBoundedContext } from '../domain/context-window.policy.js';
import type { AgentRunsRepositoryPort } from './agent-runs.repository.port.js';

/** Orchestrates bounded LLM execution and persists AgentRun lifecycle transitions. */
@Injectable()
export class AgentExecutionService {
  private readonly logger = new Logger(AgentExecutionService.name);

  constructor(
    @Inject(LLM_PROVIDER)
    private readonly llmProvider: LlmProviderPort,
    @Inject(AGENT_RUNS_REPOSITORY)
    private readonly agentRunsRepository: AgentRunsRepositoryPort,
    private readonly configService: ConfigService,
  ) {}

  /** Returns the active context, timeout, and step limits from environment configuration. */
  getExecutionLimits(): AgentExecutionLimits {
    return {
      maxContextMessages:
        this.configService.get<number>(EnvKey.GEMINI_MAX_CONTEXT_MESSAGES) ??
        DEFAULT_GEMINI_MAX_CONTEXT_MESSAGES,
      maxContextChars:
        this.configService.get<number>(EnvKey.GEMINI_MAX_CONTEXT_CHARS) ??
        DEFAULT_GEMINI_MAX_CONTEXT_CHARS,
      timeoutMs:
        this.configService.get<number>(EnvKey.GEMINI_TIMEOUT_MS) ?? DEFAULT_GEMINI_TIMEOUT_MS,
      maxSteps:
        this.configService.get<number>(EnvKey.GEMINI_MAX_STEPS) ?? DEFAULT_GEMINI_MAX_STEPS,
      maxOutputTokens:
        this.configService.get<number>(EnvKey.GEMINI_MAX_OUTPUT_TOKENS) ??
        DEFAULT_GEMINI_MAX_OUTPUT_TOKENS,
    };
  }

  /** Lists persisted agent runs for a conversation owned by ownerId without re-executing the LLM. */
  async listRunsForConversation(
    conversationId: string,
    ownerId: string,
  ): Promise<AgentRunRecord[]> {
    return this.agentRunsRepository.listRunsByConversation(conversationId, ownerId);
  }

  /**
   * Executes one bounded turn against the configured LLM provider and persists
   * run state transitions (QUEUED -> RUNNING -> SUCCEEDED | FAILED).
   */
  async executeTurn(input: ExecuteAgentTurnInput): Promise<ExecuteAgentTurnResult> {
    const limits = this.getExecutionLimits();
    const queuedRun = await this.agentRunsRepository.createRun(input.conversationId);
    const runningRun = await this.agentRunsRepository.markRunning(queuedRun.id, new Date());

    try {
      const boundedMessages = buildBoundedContext(input.history, {
        maxMessages: limits.maxContextMessages,
        maxChars: limits.maxContextChars,
      });

      const stepDeadline = Date.now() + limits.timeoutMs;
      let stepsExecuted = 0;

      if (stepsExecuted >= limits.maxSteps) {
        throw new HttpException(
          {
            code: AgentErrorCode.AGENT_MAX_STEPS_EXCEEDED,
            message: AGENT_ERROR_MESSAGES[AgentErrorCode.AGENT_MAX_STEPS_EXCEEDED],
            details: { agentRunId: runningRun.id },
          },
          AGENT_ERROR_HTTP_STATUS[AgentErrorCode.AGENT_MAX_STEPS_EXCEEDED],
        );
      }

      stepsExecuted += 1;
      const remainingTimeoutMs = Math.max(1, stepDeadline - Date.now());

      const generation = await this.llmProvider.generateResponse({
        messages: boundedMessages,
        systemPrompt: AURA_SYSTEM_PROMPT,
        maxOutputTokens: limits.maxOutputTokens,
        timeoutMs: remainingTimeoutMs,
      });

      const assistantMessage = await input.persistAssistantMessage(generation.text);
      const succeededRun = await this.agentRunsRepository.markSucceeded(runningRun.id, new Date());

      return {
        run: succeededRun,
        assistantMessage,
        model: generation.model,
      };
    } catch (error) {
      throw await this.handleFailure(runningRun.id, input.conversationId, error);
    }
  }

  private async handleFailure(
    runId: string,
    conversationId: string,
    error: unknown,
  ): Promise<never> {
    if (error instanceof LlmProviderError) {
      await this.agentRunsRepository.markFailed(runId, new Date(), error.code);
      this.logger.warn(
        `Agent run failed: runId=${runId} conversationId=${conversationId} provider=${this.llmProvider.providerName} errorCode=${error.code}`,
      );
      throw new HttpException(
        {
          code: error.code,
          message: error.message,
          details: { agentRunId: runId },
        },
        error.httpStatus,
      );
    }

    if (error instanceof HttpException) {
      const response = error.getResponse();
      const errorCode =
        typeof response === 'object' &&
        response !== null &&
        'code' in response &&
        typeof response.code === 'string'
          ? response.code
          : AgentErrorCode.AGENT_EXECUTION_FAILED;

      await this.agentRunsRepository.markFailed(runId, new Date(), errorCode);
      this.logger.warn(
        `Agent run failed: runId=${runId} conversationId=${conversationId} errorCode=${errorCode}`,
      );
      throw error;
    }

    await this.agentRunsRepository.markFailed(
      runId,
      new Date(),
      AgentErrorCode.AGENT_EXECUTION_FAILED,
    );
    this.logger.error(
      `Agent run failed unexpectedly: runId=${runId} conversationId=${conversationId} errorCode=${AgentErrorCode.AGENT_EXECUTION_FAILED}`,
    );
    throw new HttpException(
      {
        code: AgentErrorCode.AGENT_EXECUTION_FAILED,
        message: AGENT_ERROR_MESSAGES[AgentErrorCode.AGENT_EXECUTION_FAILED],
        details: { agentRunId: runId },
      },
      AGENT_ERROR_HTTP_STATUS[AgentErrorCode.AGENT_EXECUTION_FAILED],
    );
  }
}
