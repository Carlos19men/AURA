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
import type { MessageCitation } from '../../conversations/domain/conversations.types.js';
import { DocumentsUseCase } from '../../documents/application/documents.use-case.js';
import type { PublicStoredDocument } from '../../documents/domain/documents.types.js';
import { G1CatalogExecutorService } from '../../g1-catalog/application/g1-catalog-executor.service.js';
import type { LlmProviderPort } from '../../providers/application/llm-provider.port.js';
import {
  LlmProviderError,
  LlmRole,
  type LlmMessage,
} from '../../providers/domain/llm-provider.types.js';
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
  AssistantMessageMetadata,
  ExecuteAgentTurnInput,
  ExecuteAgentTurnResult,
} from '../domain/agent.types.js';
import { buildBoundedContext } from '../domain/context-window.policy.js';
import {
  G1_AGENT_TOOL_DECLARATIONS,
  executeG1AgentTool,
} from '../domain/g1-agent-tools.js';
import type { AgentRunsRepositoryPort } from './agent-runs.repository.port.js';

function buildSystemPrompt(recentDocuments: PublicStoredDocument[]): string {
  const guidance = [
    AURA_SYSTEM_PROMPT,
    'Usa las herramientas disponibles para consultar apuntes privados, materiales de SyncNotes y recursos academicos institucionales antes de responder sobre ellos.',
    'No inventes contenido que no provenga de las herramientas o del contexto. Cuando una consulta devuelva citas, apoya tu respuesta en esa evidencia.',
    'No reveles identificadores internos, tokens, rutas del servidor ni detalles de implementacion.',
  ].join(' ');

  if (recentDocuments.length === 0) {
    return guidance;
  }

  const documents = recentDocuments.map((document) => ({
    documentId: document.documentId,
    fileName: document.fileName,
    mediaType: document.mediaType,
    extension: document.extension,
    sizeBytes: document.sizeBytes,
    purpose: document.purpose,
    createdAt: document.createdAt.toISOString(),
  }));

  return (
    `${guidance} Documentos privados recientes del estudiante (solo puedes usar estos documentId): ` +
    `${JSON.stringify(documents)}. Para importar uno a SyncNotes usa syncnotes_incorporar_material con su documentId, subjectId y periodId; los metadatos del archivo se completan en el servidor.`
  );
}

function citationKey(citation: MessageCitation): string {
  return [
    citation.materialId,
    citation.fragmentId ?? '',
    citation.blockId ?? '',
    citation.versionId ?? '',
    citation.locator ?? '',
    citation.excerpt ?? '',
  ].join('|');
}

function buildAssistantMetadata(
  answerStatus: string | null,
  citations: MessageCitation[],
  limitations: string[],
): AssistantMessageMetadata | undefined {
  if (answerStatus === null && citations.length === 0 && limitations.length === 0) {
    return undefined;
  }
  return {
    answerStatus,
    citations: [...citations],
    limitations: [...limitations],
  };
}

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
    private readonly g1CatalogExecutor: G1CatalogExecutorService,
    private readonly documentsUseCase: DocumentsUseCase,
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
   * Executes one bounded turn against the configured LLM provider, running allowed G1 tools
   * for requested function calls, and persists run state transitions
   * (QUEUED -> RUNNING -> SUCCEEDED | FAILED).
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
      const systemPrompt = buildSystemPrompt(input.recentDocuments ?? []);
      const workingMessages: LlmMessage[] = [...boundedMessages];
      const stepDeadline = Date.now() + limits.timeoutMs;
      const citations: MessageCitation[] = [];
      const seenCitationKeys = new Set<string>();
      const limitations: string[] = [];
      let answerStatus: string | null = null;
      let stepsExecuted = 0;

      while (true) {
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
          messages: workingMessages,
          systemPrompt,
          maxOutputTokens: limits.maxOutputTokens,
          timeoutMs: remainingTimeoutMs,
          tools: [...G1_AGENT_TOOL_DECLARATIONS],
        });

        const toolCalls = generation.toolCalls ?? [];
        if (toolCalls.length === 0) {
          const metadata = buildAssistantMetadata(answerStatus, citations, limitations);
          const assistantMessage = metadata
            ? await input.persistAssistantMessage(generation.text, metadata)
            : await input.persistAssistantMessage(generation.text);
          const succeededRun = await this.agentRunsRepository.markSucceeded(
            runningRun.id,
            new Date(),
          );

          return {
            run: succeededRun,
            assistantMessage,
            model: generation.model,
          };
        }

        workingMessages.push({
          role: LlmRole.ASSISTANT,
          content: generation.text,
          toolCalls,
        });

        for (const call of toolCalls) {
          const toolResult = await executeG1AgentTool(call, {
            user: input.user,
            g1CatalogExecutor: this.g1CatalogExecutor,
            documentsUseCase: this.documentsUseCase,
            deadlineMs: stepDeadline,
          });

          if (toolResult.consultation) {
            const consultation = toolResult.consultation;
            if (consultation.answerStatus) {
              answerStatus = consultation.answerStatus;
            }
            for (const citation of consultation.citations) {
              const key = citationKey(citation);
              if (!seenCitationKeys.has(key)) {
                seenCitationKeys.add(key);
                citations.push(citation);
              }
            }
            for (const limitation of consultation.limitations) {
              if (!limitations.includes(limitation)) {
                limitations.push(limitation);
              }
            }
          }

          workingMessages.push({
            role: LlmRole.TOOL,
            content: '',
            toolResult: { name: call.name, result: toolResult.output },
          });
        }
      }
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
