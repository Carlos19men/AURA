import { HttpStatus } from '@nestjs/common';

/** Dependency injection token for the active LLM provider port. */
export const LLM_PROVIDER = Symbol('LLM_PROVIDER');

/** Dependency injection token for the HTTP fetch function used by the Gemini adapter. */
export const GEMINI_FETCH = Symbol('GEMINI_FETCH');

/** Base URL for the Google Generative Language (Gemini) REST API. */
export const GEMINI_API_BASE_URL = 'https://generativelanguage.googleapis.com/v1beta';

/** HTTP header name used to pass the Gemini API key without exposing it in URLs. */
export const GEMINI_API_KEY_HEADER = 'x-goog-api-key';

/** Supported LLM provider identifiers. */
export const LlmProviderName = {
  GEMINI: 'gemini',
} as const;

export type LlmProviderName = (typeof LlmProviderName)[keyof typeof LlmProviderName];

/** Stable, machine-readable error codes emitted by LLM providers. */
export const LlmErrorCode = {
  LLM_NOT_CONFIGURED: 'LLM_NOT_CONFIGURED',
  LLM_QUOTA_EXCEEDED: 'LLM_QUOTA_EXCEEDED',
  LLM_TIMEOUT: 'LLM_TIMEOUT',
  LLM_PROVIDER_AUTH_ERROR: 'LLM_PROVIDER_AUTH_ERROR',
  LLM_PROVIDER_UNAVAILABLE: 'LLM_PROVIDER_UNAVAILABLE',
  LLM_EMPTY_RESPONSE: 'LLM_EMPTY_RESPONSE',
} as const;

export type LlmErrorCode = (typeof LlmErrorCode)[keyof typeof LlmErrorCode];

/** Human-readable, secret-free error messages for every LLM provider failure. */
export const LLM_ERROR_MESSAGES: Record<LlmErrorCode, string> = {
  [LlmErrorCode.LLM_NOT_CONFIGURED]:
    'The AI assistant provider is not configured on the server.',
  [LlmErrorCode.LLM_QUOTA_EXCEEDED]:
    'The AI assistant quota has been exhausted. Please try again later.',
  [LlmErrorCode.LLM_TIMEOUT]:
    'The AI assistant took too long to respond. Please try again.',
  [LlmErrorCode.LLM_PROVIDER_AUTH_ERROR]:
    'The AI assistant provider rejected the server credentials.',
  [LlmErrorCode.LLM_PROVIDER_UNAVAILABLE]:
    'The AI assistant provider is temporarily unavailable. Please try again later.',
  [LlmErrorCode.LLM_EMPTY_RESPONSE]:
    'The AI assistant returned an empty response. Please rephrase and try again.',
};

/** HTTP status codes mapped to each LLM provider error code. */
export const LLM_ERROR_HTTP_STATUS: Record<LlmErrorCode, HttpStatus> = {
  [LlmErrorCode.LLM_NOT_CONFIGURED]: HttpStatus.SERVICE_UNAVAILABLE,
  [LlmErrorCode.LLM_QUOTA_EXCEEDED]: HttpStatus.TOO_MANY_REQUESTS,
  [LlmErrorCode.LLM_TIMEOUT]: HttpStatus.GATEWAY_TIMEOUT,
  [LlmErrorCode.LLM_PROVIDER_AUTH_ERROR]: HttpStatus.BAD_GATEWAY,
  [LlmErrorCode.LLM_PROVIDER_UNAVAILABLE]: HttpStatus.BAD_GATEWAY,
  [LlmErrorCode.LLM_EMPTY_RESPONSE]: HttpStatus.BAD_GATEWAY,
};
