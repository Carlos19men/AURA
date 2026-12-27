import {
  LLM_ERROR_HTTP_STATUS,
  LLM_ERROR_MESSAGES,
  LlmErrorCode,
} from '../providers.constants.js';

/** Conversation role understood by LLM providers. */
export const LlmRole = {
  USER: 'user',
  ASSISTANT: 'assistant',
  SYSTEM: 'system',
} as const;

export type LlmRole = (typeof LlmRole)[keyof typeof LlmRole];

/** Single chat turn passed to an LLM provider. */
export interface LlmMessage {
  role: LlmRole;
  content: string;
}

/** Input contract for generating a single assistant reply. */
export interface LlmGenerateInput {
  messages: LlmMessage[];
  systemPrompt?: string;
  maxOutputTokens?: number;
  timeoutMs?: number;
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
