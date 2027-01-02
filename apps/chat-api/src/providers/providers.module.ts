import { Module } from '@nestjs/common';
import { GeminiLlmAdapter } from './infrastructure/gemini-llm.adapter.js';
import { LLM_PROVIDER } from './providers.constants.js';

/** Providers module binding the swappable LLM provider port to the Gemini adapter. */
@Module({
  providers: [
    GeminiLlmAdapter,
    {
      provide: LLM_PROVIDER,
      useExisting: GeminiLlmAdapter,
    },
  ],
  exports: [LLM_PROVIDER, GeminiLlmAdapter],
})
export class ProvidersModule {}
