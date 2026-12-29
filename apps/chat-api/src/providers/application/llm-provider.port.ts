import type { LlmGenerateInput, LlmGenerateResult } from '../domain/llm-provider.types.js';
import type { LlmProviderName } from '../providers.constants.js';

/** Swappable backend port abstracting LLM inference behind a vendor-neutral interface. */
export interface LlmProviderPort {
  readonly providerName: LlmProviderName;
  isConfigured(): boolean;
  generateResponse(input: LlmGenerateInput): Promise<LlmGenerateResult>;
}
