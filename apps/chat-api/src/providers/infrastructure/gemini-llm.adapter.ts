import { Inject, Injectable, Logger, Optional } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  DEFAULT_GEMINI_MAX_OUTPUT_TOKENS,
  DEFAULT_GEMINI_MODEL,
  DEFAULT_GEMINI_TIMEOUT_MS,
  EnvKey,
} from '../../common/constants/app.constants.js';
import type { LlmProviderPort } from '../application/llm-provider.port.js';
import {
  LlmGenerateInput,
  LlmGenerateResult,
  LlmMessage,
  LlmProviderError,
  LlmRole,
  LlmToolCall,
  LlmToolDeclaration,
  LlmUsage,
} from '../domain/llm-provider.types.js';
import {
  GEMINI_API_BASE_URL,
  GEMINI_API_KEY_HEADER,
  GEMINI_FETCH,
  LlmErrorCode,
  LlmProviderName,
} from '../providers.constants.js';

interface GeminiFunctionCall {
  id?: string;
  name?: string;
  args?: unknown;
}

interface GeminiContentPart {
  text?: string;
  thought?: boolean;
  thoughtSignature?: string;
  inlineData?: {
    mimeType: string;
    data: string;
  };
  functionCall?: GeminiFunctionCall;
  functionResponse?: {
    id?: string;
    name?: string;
    response?: Record<string, unknown>;
  };
}

interface GeminiContent {
  role: 'user' | 'model';
  parts: GeminiContentPart[];
}

interface GeminiGenerateRequest {
  contents: GeminiContent[];
  systemInstruction?: {
    parts: Array<{ text: string }>;
  };
  generationConfig?: {
    maxOutputTokens?: number;
    temperature?: number;
    responseMimeType?: string;
    responseSchema?: Record<string, unknown>;
  };
  tools?: Array<{
    functionDeclarations: Array<{
      name: string;
      description: string;
      parameters: Record<string, unknown>;
    }>;
  }>;
  toolConfig?: {
    functionCallingConfig: {
      mode: 'NONE';
    };
  };
}

interface GeminiGenerateResponse {
  candidates?: Array<{
    content?: {
      parts?: GeminiContentPart[];
    };
    finishReason?: string;
  }>;
  usageMetadata?: {
    promptTokenCount?: number;
    candidatesTokenCount?: number;
    totalTokenCount?: number;
  };
  modelVersion?: string;
}

interface GeminiErrorEnvelope {
  error?: {
    code?: number;
    status?: string;
  };
}

type FetchFn = typeof fetch;

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Converts JSON Schema keywords into the uppercase type form accepted by Gemini parameters. */
function toGeminiSchema(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(toGeminiSchema);
  }
  if (!isPlainRecord(value)) {
    return value;
  }

  const converted: Record<string, unknown> = {};
  for (const [key, entry] of Object.entries(value)) {
    if (key === 'additionalProperties' || key === '$schema') {
      continue;
    }
    if (key === 'type' && typeof entry === 'string') {
      converted.type = entry.toUpperCase();
      continue;
    }
    converted[key] = toGeminiSchema(entry);
  }
  return converted;
}

function mapDeclarations(
  tools: LlmToolDeclaration[],
): GeminiGenerateRequest['tools'] {
  return [
    {
      functionDeclarations: tools.map((tool) => ({
        name: tool.name,
        description: tool.description,
        parameters: toGeminiSchema(tool.parameters) as Record<string, unknown>,
      })),
    },
  ];
}

function appendContent(
  contents: GeminiContent[],
  role: 'user' | 'model',
  parts: GeminiContentPart[],
): void {
  if (parts.length === 0) {
    return;
  }
  const last = contents[contents.length - 1];
  if (last && last.role === role) {
    last.parts.push(...parts);
    return;
  }
  contents.push({ role, parts });
}

function mapMessagesToGeminiContents(messages: LlmMessage[]): GeminiContent[] {
  const contents: GeminiContent[] = [];

  for (const message of messages) {
    if (message.role === LlmRole.SYSTEM) {
      continue;
    }

    if (message.role === LlmRole.TOOL) {
      if (!message.toolResult) {
        continue;
      }
      const result = message.toolResult.result;
      const response = isPlainRecord(result)
        ? result
        : { result: result === undefined ? null : result };
      appendContent(contents, 'user', [
        {
          functionResponse: {
            name: message.toolResult.name,
            response,
          },
        },
      ]);
      continue;
    }

    const trimmed = message.content.trim();
    if (message.role === LlmRole.ASSISTANT) {
      const parts: GeminiContentPart[] = [];
      if (trimmed.length > 0) {
        parts.push({ text: trimmed });
      }
      for (const call of message.toolCalls ?? []) {
        parts.push({
          functionCall: { name: call.name, args: call.arguments },
          ...(call.thoughtSignature !== undefined
            ? { thoughtSignature: call.thoughtSignature }
            : {}),
        });
      }
      appendContent(contents, 'model', parts);
      continue;
    }

    const userParts: GeminiContentPart[] = [];
    if (trimmed.length > 0) {
      userParts.push({ text: trimmed });
    }
    for (const attachment of message.inlineData ?? []) {
      userParts.push({
        inlineData: {
          mimeType: attachment.mimeType,
          data: attachment.dataBase64,
        },
      });
    }
    appendContent(contents, 'user', userParts);
  }

  return contents;
}

function isAbortError(error: unknown): boolean {
  if (!(error instanceof Error)) {
    return false;
  }
  return error.name === 'AbortError' || error.name === 'TimeoutError';
}

function mapUsage(raw?: GeminiGenerateResponse['usageMetadata']): LlmUsage | undefined {
  if (!raw) {
    return undefined;
  }

  return {
    promptTokens: raw.promptTokenCount,
    outputTokens: raw.candidatesTokenCount,
    totalTokens: raw.totalTokenCount,
  };
}

function extractResponse(payload: GeminiGenerateResponse): {
  text: string;
  finishReason?: string;
  toolCalls: LlmToolCall[];
} {
  const firstCandidate = payload.candidates?.[0];
  const parts = firstCandidate?.content?.parts ?? [];
  const texts: string[] = [];
  const toolCalls: LlmToolCall[] = [];

  for (const part of parts) {
    if (part.thought !== true && typeof part.text === 'string') {
      texts.push(part.text);
    }
    const call = part.functionCall;
    if (call && typeof call.name === 'string' && call.name.trim().length > 0) {
      toolCalls.push({
        ...(typeof call.id === 'string' && call.id.trim().length > 0 ? { id: call.id } : {}),
        name: call.name,
        arguments: isPlainRecord(call.args) ? call.args : {},
        ...(typeof part.thoughtSignature === 'string' && part.thoughtSignature.length > 0
          ? { thoughtSignature: part.thoughtSignature }
          : {}),
      });
    }
  }

  return {
    text: texts.join('').trim(),
    finishReason: firstCandidate?.finishReason,
    toolCalls,
  };
}

/** Gemini REST adapter implementing {@link LlmProviderPort} exclusively from the backend. */
@Injectable()
export class GeminiLlmAdapter implements LlmProviderPort {
  readonly providerName = LlmProviderName.GEMINI;
  private readonly logger = new Logger(GeminiLlmAdapter.name);
  private readonly fetchFn: FetchFn;

  constructor(
    private readonly configService: ConfigService,
    @Optional()
    @Inject(GEMINI_FETCH)
    fetchFn?: FetchFn,
  ) {
    this.fetchFn = fetchFn ?? globalThis.fetch;
  }

  isConfigured(): boolean {
    return this.getApiKey() !== null;
  }

  async generateResponse(input: LlmGenerateInput): Promise<LlmGenerateResult> {
    const apiKey = this.getApiKey();
    if (!apiKey) {
      throw new LlmProviderError(LlmErrorCode.LLM_NOT_CONFIGURED);
    }

    const model = this.getModel();
    const timeoutMs = input.timeoutMs ?? this.getTimeoutMs();
    const maxOutputTokens = input.maxOutputTokens ?? this.getMaxOutputTokens();
    const contents = mapMessagesToGeminiContents(input.messages);

    if (contents.length === 0) {
      throw new LlmProviderError(LlmErrorCode.LLM_EMPTY_RESPONSE);
    }

    const requestBody: GeminiGenerateRequest = {
      contents,
      generationConfig: {
        maxOutputTokens,
        ...(input.temperature !== undefined ? { temperature: input.temperature } : {}),
        ...(input.responseMimeType !== undefined
          ? { responseMimeType: input.responseMimeType }
          : {}),
        ...(input.responseSchema !== undefined
          ? { responseSchema: toGeminiSchema(input.responseSchema) as Record<string, unknown> }
          : {}),
      },
    };

    if (input.systemPrompt && input.systemPrompt.trim().length > 0) {
      requestBody.systemInstruction = {
        parts: [{ text: input.systemPrompt.trim() }],
      };
    }

    if (input.disableToolCalling) {
      requestBody.toolConfig = {
        functionCallingConfig: {
          mode: 'NONE',
        },
      };
    } else if (input.tools && input.tools.length > 0) {
      requestBody.tools = mapDeclarations(input.tools);
    }

    const endpoint = `${GEMINI_API_BASE_URL}/models/${encodeURIComponent(model)}:generateContent`;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      controller.abort();
    }, timeoutMs);

    let response: Response;
    try {
      response = await this.fetchFn(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          [GEMINI_API_KEY_HEADER]: apiKey,
        },
        body: JSON.stringify(requestBody),
        signal: controller.signal,
      });
    } catch (error) {
      if (isAbortError(error)) {
        throw new LlmProviderError(LlmErrorCode.LLM_TIMEOUT);
      }
      throw new LlmProviderError(LlmErrorCode.LLM_PROVIDER_UNAVAILABLE);
    } finally {
      clearTimeout(timer);
    }

    if (!response.ok) {
      throw await this.mapHttpError(response);
    }

    let payload: GeminiGenerateResponse;
    try {
      payload = (await response.json()) as GeminiGenerateResponse;
    } catch {
      throw new LlmProviderError(LlmErrorCode.LLM_PROVIDER_UNAVAILABLE);
    }

    const { text, finishReason, toolCalls } = extractResponse(payload);
    if (text.length === 0 && toolCalls.length === 0) {
      throw new LlmProviderError(LlmErrorCode.LLM_EMPTY_RESPONSE);
    }

    return {
      text,
      model: payload.modelVersion ?? model,
      finishReason,
      usage: mapUsage(payload.usageMetadata),
      ...(toolCalls.length > 0 ? { toolCalls } : {}),
    };
  }

  private getApiKey(): string | null {
    const raw = this.configService.get<string>(EnvKey.GEMINI_API_KEY);
    if (!raw) {
      return null;
    }
    const trimmed = raw.trim();
    return trimmed.length > 0 ? trimmed : null;
  }

  private getModel(): string {
    const raw = this.configService.get<string>(EnvKey.GEMINI_MODEL);
    if (!raw) {
      return DEFAULT_GEMINI_MODEL;
    }
    const trimmed = raw.trim();
    return trimmed.length > 0 ? trimmed : DEFAULT_GEMINI_MODEL;
  }

  private getTimeoutMs(): number {
    return this.configService.get<number>(EnvKey.GEMINI_TIMEOUT_MS) ?? DEFAULT_GEMINI_TIMEOUT_MS;
  }

  private getMaxOutputTokens(): number {
    return (
      this.configService.get<number>(EnvKey.GEMINI_MAX_OUTPUT_TOKENS) ??
      DEFAULT_GEMINI_MAX_OUTPUT_TOKENS
    );
  }

  private async mapHttpError(response: Response): Promise<LlmProviderError> {
    let upstreamStatus: string | undefined;
    try {
      const errorBody = (await response.json()) as GeminiErrorEnvelope;
      upstreamStatus = errorBody.error?.status;
    } catch {
      upstreamStatus = undefined;
    }

    this.logger.warn(
      `Gemini HTTP error: httpStatus=${response.status} upstreamStatus=${upstreamStatus ?? 'UNKNOWN'}`,
    );

    if (response.status === 429 || upstreamStatus === 'RESOURCE_EXHAUSTED') {
      return new LlmProviderError(LlmErrorCode.LLM_QUOTA_EXCEEDED);
    }

    if (
      response.status === 401 ||
      response.status === 403 ||
      upstreamStatus === 'UNAUTHENTICATED' ||
      upstreamStatus === 'PERMISSION_DENIED'
    ) {
      return new LlmProviderError(LlmErrorCode.LLM_PROVIDER_AUTH_ERROR, { retryable: false });
    }

    if (
      response.status === 408 ||
      response.status === 504 ||
      upstreamStatus === 'DEADLINE_EXCEEDED'
    ) {
      return new LlmProviderError(LlmErrorCode.LLM_TIMEOUT);
    }

    return new LlmProviderError(LlmErrorCode.LLM_PROVIDER_UNAVAILABLE);
  }
}
