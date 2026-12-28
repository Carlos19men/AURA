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
  LlmUsage,
} from '../domain/llm-provider.types.js';
import {
  GEMINI_API_BASE_URL,
  GEMINI_API_KEY_HEADER,
  GEMINI_FETCH,
  LlmErrorCode,
  LlmProviderName,
} from '../providers.constants.js';

interface GeminiContentPart {
  text?: string;
}

interface GeminiContent {
  role: 'user' | 'model';
  parts: Array<{ text: string }>;
}

interface GeminiGenerateRequest {
  contents: GeminiContent[];
  systemInstruction?: {
    parts: Array<{ text: string }>;
  };
  generationConfig?: {
    maxOutputTokens?: number;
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

function mapMessagesToGeminiContents(messages: LlmMessage[]): GeminiContent[] {
  return messages
    .filter((message) => message.role !== LlmRole.SYSTEM && message.content.trim().length > 0)
    .map((message) => ({
      role: message.role === LlmRole.ASSISTANT ? 'model' : 'user',
      parts: [{ text: message.content }],
    }));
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

function extractResponseText(payload: GeminiGenerateResponse): {
  text: string;
  finishReason?: string;
} {
  const firstCandidate = payload.candidates?.[0];
  const parts = firstCandidate?.content?.parts ?? [];
  const text = parts
    .map((part) => (typeof part.text === 'string' ? part.text : ''))
    .join('')
    .trim();

  return {
    text,
    finishReason: firstCandidate?.finishReason,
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
      },
    };

    if (input.systemPrompt && input.systemPrompt.trim().length > 0) {
      requestBody.systemInstruction = {
        parts: [{ text: input.systemPrompt.trim() }],
      };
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

    const { text, finishReason } = extractResponseText(payload);
    if (text.length === 0) {
      throw new LlmProviderError(LlmErrorCode.LLM_EMPTY_RESPONSE);
    }

    return {
      text,
      model: payload.modelVersion ?? model,
      finishReason,
      usage: mapUsage(payload.usageMetadata),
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
