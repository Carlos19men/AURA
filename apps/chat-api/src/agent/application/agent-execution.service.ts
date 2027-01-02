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
import { ChatMessageRole, NotesAnswerStatus } from '../../conversations/conversations.constants.js';
import type { MessageCitation } from '../../conversations/domain/conversations.types.js';
import { DocumentsUseCase } from '../../documents/application/documents.use-case.js';
import type { PublicStoredDocument } from '../../documents/domain/documents.types.js';
import { G1CatalogExecutorService } from '../../g1-catalog/application/g1-catalog-executor.service.js';
import {
  G1OperationId,
  SYNCACADEMIA_ACADEMIC_TIMEZONE,
} from '../../g1-catalog/g1-catalog.constants.js';
import type { LlmProviderPort } from '../../providers/application/llm-provider.port.js';
import {
  LlmProviderError,
  LlmRole,
  type LlmMessage,
} from '../../providers/domain/llm-provider.types.js';
import { LLM_PROVIDER } from '../../providers/providers.constants.js';
import {
  AGENT_DOCUMENT_READ_FAILURE_MESSAGES,
  AGENT_ERROR_HTTP_STATUS,
  AGENT_ERROR_MESSAGES,
  AGENT_RUNS_REPOSITORY,
  AGENT_STOPPED_MESSAGE,
  AgentErrorCode,
  AgentToolResultStatus,
  AURA_SYSTEM_PROMPT,
} from '../agent.constants.js';
import type {
  AgentExecutionLimits,
  AgentImportedDocument,
  AgentRunRecord,
  AssistantMessageMetadata,
  ExecuteAgentTurnInput,
  ExecuteAgentTurnResult,
} from '../domain/agent.types.js';
import { buildBoundedContext } from '../domain/context-window.policy.js';
import { getCaracasTodayDate } from '../domain/g1-agenda-tool.js';
import {
  executeG1AgentTool,
  getAgentToolDeclarations,
  hasExplicitImportIntent,
} from '../domain/g1-agent-tools.js';
import type { AgentRunsRepositoryPort } from './agent-runs.repository.port.js';

const DOCUMENT_READ_TOOL_NAMES = new Set<string>([
  G1OperationId.SYNCNOTES_CONSULTAR_MATERIAL,
  G1OperationId.SYNCNOTES_CONSULTAR_APUNTES,
]);
const GENERIC_DOCUMENT_READ_FAILURE_MESSAGE =
  'No pude consultar el documento seleccionado. No usaré fragmentos anteriores del historial como evidencia.';

function getCurrentStudentMessage(history: ExecuteAgentTurnInput['history']): string {
  for (let index = history.length - 1; index >= 0; index -= 1) {
    const message = history[index];
    if (message && message.role === ChatMessageRole.USER) {
      return message.content;
    }
  }
  return '';
}

function buildSystemPrompt(
  recentDocuments: PublicStoredDocument[],
  importedDocuments: AgentImportedDocument[],
  allowImport: boolean,
): string {
  const todayCaracas = getCaracasTodayDate();
  const guidance = [
    AURA_SYSTEM_PROMPT,
    `Fecha actual en zona ${SYNCACADEMIA_ACADEMIC_TIMEZONE}: ${todayCaracas}. Usa esta fecha para resolver referencias relativas como hoy, manana o el lunes al consultar syncacademia_consultar_agenda.`,
    'Usa las herramientas disponibles para consultar apuntes privados, materiales de SyncNotes y recursos academicos institucionales antes de responder sobre ellos.',
    'Para leer, resumir o repasar un documento importado usa syncnotes_consultar_material. No pidas ni proporciones materialId: el servidor resuelve la importacion autorizada. Si omites documentId, se usa el documento actual de la conversacion.',
    'Si la herramienta de lectura devuelve complete:false, indica que la lectura es parcial. Si devuelve error, no presentes fragmentos previos del historial como evidencia nueva ni inventes una causa; explica que no se pudo consultar.',
    'No inventes contenido que no provenga de las herramientas o del contexto. Cuando una consulta devuelva citas, apoya tu respuesta en esa evidencia.',
    'No reveles identificadores internos, tokens, rutas del servidor ni detalles de implementacion.',
  ].join(' ');
  const sections = [guidance];

  if (recentDocuments.length > 0) {
    const documents = recentDocuments.map((document) => ({
      documentId: document.documentId,
      fileName: document.fileName,
      mediaType: document.mediaType,
      extension: document.extension,
      sizeBytes: document.sizeBytes,
      purpose: document.purpose,
      createdAt: document.createdAt.toISOString(),
    }));
    const importHint = allowImport
      ? ' Para importar uno a SyncNotes usa syncnotes_incorporar_material con su documentId, subjectId y periodId; los metadatos del archivo se completan en el servidor.'
      : '';
    sections.push(
      `Documentos privados recientes del estudiante (solo puedes usar estos documentId): ` +
        `${JSON.stringify(documents)}.${importHint}`,
    );
  }

  if (importedDocuments.length > 0) {
    const imported = importedDocuments.map((document) => ({
      documentId: document.documentId,
      fileName: document.documentName,
      status: document.status,
    }));
    sections.push(
      `Documentos ya importados en esta conversacion, ordenados del mas reciente al mas antiguo; el primero es el documento actual: ` +
        `${JSON.stringify(imported)}. Para leerlo o resumirlo usa syncnotes_consultar_material sin materialId; puedes omitir documentId para el documento actual o indicar documentId de esta lista.`,
    );
  }

  return sections.join(' ');
}

function getToolErrorCode(output: Record<string, unknown>): string | null {
  const error = output.error;
  if (
    typeof error === 'object' &&
    error !== null &&
    !Array.isArray(error) &&
    'code' in error &&
    typeof error.code === 'string'
  ) {
    return error.code;
  }
  return null;
}

function getDocumentReadFailureMessage(code: string): string {
  return AGENT_DOCUMENT_READ_FAILURE_MESSAGES[code] ?? GENERIC_DOCUMENT_READ_FAILURE_MESSAGE;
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
      maxSteps: this.configService.get<number>(EnvKey.GEMINI_MAX_STEPS) ?? DEFAULT_GEMINI_MAX_STEPS,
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
   * (QUEUED -> RUNNING -> SUCCEEDED | FAILED | CANCELLED).
   */
  async executeTurn(input: ExecuteAgentTurnInput): Promise<ExecuteAgentTurnResult> {
    const limits = this.getExecutionLimits();
    const queuedRun = await this.agentRunsRepository.createRun(input.conversationId);
    const runningRun = await this.agentRunsRepository.markRunning(queuedRun.id, new Date());
    let writtenText = '';

    try {
      const boundedMessages = buildBoundedContext(input.history, {
        maxMessages: limits.maxContextMessages,
        maxChars: limits.maxContextChars,
      });
      const allowImport = hasExplicitImportIntent(getCurrentStudentMessage(input.history));
      const declaredTools = getAgentToolDeclarations(allowImport);
      const systemPrompt = buildSystemPrompt(
        input.recentDocuments ?? [],
        input.importedDocuments ?? [],
        allowImport,
      );
      const workingMessages: LlmMessage[] = [...boundedMessages];
      const stepDeadline = Date.now() + limits.timeoutMs;
      const citations: MessageCitation[] = [];
      const seenCitationKeys = new Set<string>();
      const limitations: string[] = [];
      let answerStatus: string | null = null;
      let documentReadFailureCode: string | null = null;
      let stepsExecuted = 0;

      while (true) {
        input.signal?.throwIfAborted();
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
        const isLastStep = stepsExecuted >= limits.maxSteps;
        const { onProgress } = input;
        writtenText = '';
        onProgress?.({ type: 'thinking' });
        const generation = await this.llmProvider.generateResponse({
          messages: workingMessages,
          systemPrompt,
          maxOutputTokens: limits.maxOutputTokens,
          timeoutMs: remainingTimeoutMs,
          ...(input.signal ? { signal: input.signal } : {}),
          ...(isLastStep ? { disableToolCalling: true } : { tools: [...declaredTools] }),
          // After a failed document read the text is replaced below, so it must never be shown.
          ...(onProgress && !documentReadFailureCode
            ? {
                onTextDelta: (text: string) => {
                  writtenText += text;
                  onProgress({ type: 'delta', text });
                },
              }
            : {}),
        });

        const toolCalls = generation.toolCalls ?? [];
        const hasTextFallbackOnLastStep = isLastStep && generation.text.trim().length > 0;
        if (toolCalls.length === 0 || hasTextFallbackOnLastStep) {
          const finalText = documentReadFailureCode
            ? getDocumentReadFailureMessage(documentReadFailureCode)
            : generation.text;
          const metadata = documentReadFailureCode
            ? buildAssistantMetadata(
                NotesAnswerStatus.INSUFFICIENT_EVIDENCE,
                [],
                ['No se pudo recuperar el contenido del documento seleccionado desde SyncNotes.'],
              )
            : buildAssistantMetadata(answerStatus, citations, limitations);
          const assistantMessage = metadata
            ? await input.persistAssistantMessage(finalText, metadata)
            : await input.persistAssistantMessage(finalText);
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
          const toolStartedAt = Date.now();
          onProgress?.({ type: 'tool', name: call.name, status: 'running' });
          const toolResult = await executeG1AgentTool(call, {
            user: input.user,
            g1CatalogExecutor: this.g1CatalogExecutor,
            documentsUseCase: this.documentsUseCase,
            ...(input.resolveImportedDocument
              ? { resolveImportedDocument: input.resolveImportedDocument }
              : {}),
            ...(input.persistImportReference
              ? { persistImportReference: input.persistImportReference }
              : {}),
            allowImport,
            deadlineMs: stepDeadline,
          });
          const durationMs = Math.max(0, Date.now() - toolStartedAt);
          const errorCode = getToolErrorCode(toolResult.output);
          onProgress?.({
            type: 'tool',
            name: call.name,
            status: errorCode ? 'failed' : 'succeeded',
          });
          const isDocumentTool = DOCUMENT_READ_TOOL_NAMES.has(call.name);
          if (isDocumentTool) {
            if (!errorCode && toolResult.consultation) {
              documentReadFailureCode = null;
            } else if (errorCode) {
              documentReadFailureCode = errorCode;
            }
          }
          try {
            await this.agentRunsRepository.recordToolCall({
              agentRunId: runningRun.id,
              toolName: call.name,
              documentId: toolResult.audit.documentId,
              materialId: toolResult.audit.materialId,
              resultStatus: errorCode
                ? AgentToolResultStatus.FAILED
                : AgentToolResultStatus.SUCCEEDED,
              errorCode,
              durationMs,
            });
          } catch {
            this.logger.warn(
              `Agent tool call audit failed: runId=${runningRun.id} toolName=${call.name} errorCode=${errorCode ?? 'NONE'}`,
            );
          }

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
      if (input.signal?.aborted) {
        return {
          assistantMessage: await input.persistAssistantMessage(
            writtenText.trim() || AGENT_STOPPED_MESSAGE,
          ),
          run: await this.agentRunsRepository.markCancelled(runningRun.id, new Date()),
          model: null,
        };
      }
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
