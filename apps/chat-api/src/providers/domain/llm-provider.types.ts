import { LLM_ERROR_HTTP_STATUS, LLM_ERROR_MESSAGES, LlmErrorCode } from '../providers.constants.js';

/** Conversation role understood by LLM providers. */
export const LlmRole = {
  USER: 'user',
  ASSISTANT: 'assistant',
  SYSTEM: 'system',
  TOOL: 'tool',
} as const;

export type LlmRole = (typeof LlmRole)[keyof typeof LlmRole];

/** JSON-schema tool declaration exposed to the LLM for function calling. */
export interface LlmToolDeclaration {
  name: string;
  description: string;
  parameters: Record<string, unknown>;
}

/** Single tool invocation requested by the LLM model. */
export interface LlmToolCall {
  id?: string;
  name: string;
  arguments: Record<string, unknown>;
  thoughtSignature?: string;
}

/** Tool invocation result passed back to the LLM model. */
export interface LlmToolResult {
  name: string;
  result: unknown;
}

/** Inline binary attachment (such as a PDF) sent directly to the LLM provider. */
export interface LlmInlineData {
  mimeType: string;
  dataBase64: string;
}

/** Single chat turn or tool exchange passed to an LLM provider. */
export interface LlmMessage {
  role: LlmRole;
  content: string;
  inlineData?: LlmInlineData[];
  toolCalls?: LlmToolCall[];
  toolResult?: LlmToolResult;
}

/** Input contract for generating a single assistant reply. */
export interface LlmGenerateInput {
  messages: LlmMessage[];
  systemPrompt?: string;
  maxOutputTokens?: number;
  timeoutMs?: number;
  temperature?: number;
  responseMimeType?: string;
  responseSchema?: Record<string, unknown>;
  tools?: LlmToolDeclaration[];
  disableToolCalling?: boolean;
  /** When present, the provider streams and reports each visible text fragment as it arrives. */
  onTextDelta?: (delta: string) => void;
  /** Cancels the request from outside, on top of `timeoutMs`. */
  signal?: AbortSignal;
}

/** Optional token usage metadata reported by the provider. */
export interface LlmUsage {
  promptTokens?: number;
  outputTokens?: number;
  totalTokens?: number;
}

/** Normalized assistant output returned by an LLM provider. */
export interface LlmGenerateResult {
  text: string;
  model: string;
  finishReason?: string;
  usage?: LlmUsage;
  toolCalls?: LlmToolCall[];
}

/** Sanitized error thrown by LLM providers without leaking secrets or raw credentials. */
export class LlmProviderError extends Error {
  readonly code: LlmErrorCode;
  readonly httpStatus: number;
  readonly retryable: boolean;

  constructor(code: LlmErrorCode, options?: { message?: string; retryable?: boolean }) {
    super(options?.message ?? LLM_ERROR_MESSAGES[code]);
    this.name = 'LlmProviderError';
    this.code = code;
    this.httpStatus = LLM_ERROR_HTTP_STATUS[code];
    this.retryable =
      options?.retryable ??
      (code === LlmErrorCode.LLM_QUOTA_EXCEEDED ||
        code === LlmErrorCode.LLM_TIMEOUT ||
        code === LlmErrorCode.LLM_PROVIDER_UNAVAILABLE);
  }
}
