import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { ConfigService } from '@nestjs/config';
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_GEMINI_MAX_OUTPUT_TOKENS,
  DEFAULT_GEMINI_MODEL,
  DEFAULT_GEMINI_TIMEOUT_MS,
  EnvKey,
} from '../src/common/constants/app.constants.js';
import { LlmProviderError, LlmRole } from '../src/providers/domain/llm-provider.types.js';
import { GeminiLlmAdapter } from '../src/providers/infrastructure/gemini-llm.adapter.js';
import { LlmErrorCode } from '../src/providers/providers.constants.js';

const localEnvPath = resolve(process.cwd(), '.env');
if (existsSync(localEnvPath) && typeof process.loadEnvFile === 'function') {
  process.loadEnvFile(localEnvPath);
}

const runRealGeminiTest = process.env[EnvKey.RUN_REAL_GEMINI_TEST] === 'true';
const realApiKey = process.env[EnvKey.GEMINI_API_KEY]?.trim() ?? '';
const configuredModel = process.env[EnvKey.GEMINI_MODEL]?.trim() || DEFAULT_GEMINI_MODEL;

describe.skipIf(!runRealGeminiTest || realApiKey.length === 0)(
  'GeminiLlmAdapter real API verification (manual)',
  () => {
    it('should receive a real response from Gemini API without exposing the API key', async () => {
      const configService = new ConfigService({
        [EnvKey.GEMINI_API_KEY]: realApiKey,
        [EnvKey.GEMINI_MODEL]: configuredModel,
        [EnvKey.GEMINI_TIMEOUT_MS]: DEFAULT_GEMINI_TIMEOUT_MS,
        [EnvKey.GEMINI_MAX_OUTPUT_TOKENS]: DEFAULT_GEMINI_MAX_OUTPUT_TOKENS,
      });

      const adapter = new GeminiLlmAdapter(configService);
      const result = await adapter.generateResponse({
        systemPrompt: 'Responde en español de forma breve.',
        messages: [{ role: LlmRole.USER, content: 'Responde únicamente con la palabra: PONG' }],
        maxOutputTokens: 64,
      });

      expect(result.text.length).toBeGreaterThan(0);
      expect(result.text).not.toContain(realApiKey);
      expect(result.model.length).toBeGreaterThan(0);
    });

    it('should fail explicitly without leaking credentials when an invalid API key is provided', async () => {
      const invalidKey = 'AIzaSyInvalidKeyForNegativeTest000000000';
      const configService = new ConfigService({
        [EnvKey.GEMINI_API_KEY]: invalidKey,
        [EnvKey.GEMINI_MODEL]: configuredModel,
        [EnvKey.GEMINI_TIMEOUT_MS]: DEFAULT_GEMINI_TIMEOUT_MS,
        [EnvKey.GEMINI_MAX_OUTPUT_TOKENS]: 64,
      });

      const adapter = new GeminiLlmAdapter(configService);

      try {
        await adapter.generateResponse({
          messages: [{ role: LlmRole.USER, content: 'Hola' }],
        });
        expect.unreachable('Expected real Gemini API to reject invalid credentials');
      } catch (error) {
        expect(error).toBeInstanceOf(LlmProviderError);
        const llmError = error as LlmProviderError;
        expect([
          LlmErrorCode.LLM_PROVIDER_AUTH_ERROR,
          LlmErrorCode.LLM_PROVIDER_UNAVAILABLE,
        ]).toContain(llmError.code);
        expect(llmError.message).not.toContain(invalidKey);
      }
    });
  },
);
