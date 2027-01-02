import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  DEFAULT_GEMINI_MAX_OUTPUT_TOKENS,
  DEFAULT_GEMINI_MODEL,
  DEFAULT_GEMINI_TIMEOUT_MS,
  EnvKey,
} from '../../common/constants/app.constants.js';
import { LlmProviderError, LlmRole } from '../domain/llm-provider.types.js';
import {
  GEMINI_API_BASE_URL,
  GEMINI_API_KEY_HEADER,
  LlmErrorCode,
} from '../providers.constants.js';
import { GeminiLlmAdapter } from './gemini-llm.adapter.js';

const FAKE_API_KEY = 'fake-gemini-secret-key-do-not-leak';

function createConfig(overrides: Record<string, unknown> = {}): ConfigService {
  const values: Record<string, unknown> = {
    [EnvKey.GEMINI_API_KEY]: FAKE_API_KEY,
    [EnvKey.GEMINI_MODEL]: DEFAULT_GEMINI_MODEL,
    [EnvKey.GEMINI_TIMEOUT_MS]: DEFAULT_GEMINI_TIMEOUT_MS,
    [EnvKey.GEMINI_MAX_OUTPUT_TOKENS]: DEFAULT_GEMINI_MAX_OUTPUT_TOKENS,
    ...overrides,
  };
  return new ConfigService(values);
}

describe('GeminiLlmAdapter', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('should report isConfigured=false and throw LLM_NOT_CONFIGURED when API key is missing', async () => {
    const fetchMock = vi.fn<typeof fetch>();
    const adapter = new GeminiLlmAdapter(createConfig({ [EnvKey.GEMINI_API_KEY]: '' }), fetchMock);

    expect(adapter.isConfigured()).toBe(false);

    await expect(
      adapter.generateResponse({
        messages: [{ role: LlmRole.USER, content: 'Hola' }],
      }),
    ).rejects.toMatchObject({
      code: LlmErrorCode.LLM_NOT_CONFIGURED,
      httpStatus: 503,
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('should call Gemini REST endpoint with x-goog-api-key header (never in URL) and return normalized text', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(
        JSON.stringify({
          candidates: [
            {
              content: { parts: [{ text: 'Hola, soy AURA.' }] },
              finishReason: 'STOP',
            },
          ],
          usageMetadata: {
            promptTokenCount: 10,
            candidatesTokenCount: 5,
            totalTokenCount: 15,
          },
          modelVersion: 'gemini-3.5-flash-lite',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );

    const adapter = new GeminiLlmAdapter(
      createConfig({ [EnvKey.GEMINI_MODEL]: 'gemini-3.5-flash-lite' }),
      fetchMock,
    );

    expect(adapter.isConfigured()).toBe(true);

    const result = await adapter.generateResponse({
      systemPrompt: 'Eres AURA.',
      messages: [
        { role: LlmRole.USER, content: 'Hola' },
        { role: LlmRole.ASSISTANT, content: 'Bienvenido' },
        { role: LlmRole.USER, content: 'Quien eres?' },
      ],
      maxOutputTokens: 512,
      timeoutMs: 5000,
    });

    expect(result).toEqual({
      text: 'Hola, soy AURA.',
      model: 'gemini-3.5-flash-lite',
      finishReason: 'STOP',
      usage: {
        promptTokens: 10,
        outputTokens: 5,
        totalTokens: 15,
      },
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [calledUrl, calledInit] = fetchMock.mock.calls[0];
    expect(typeof calledUrl).toBe('string');
    const urlText = calledUrl as string;
    expect(urlText).toBe(`${GEMINI_API_BASE_URL}/models/gemini-3.5-flash-lite:generateContent`);
    expect(urlText).not.toContain(FAKE_API_KEY);
    expect(calledInit?.headers).toMatchObject({
      'Content-Type': 'application/json',
      [GEMINI_API_KEY_HEADER]: FAKE_API_KEY,
    });

    expect(typeof calledInit?.body).toBe('string');
    const parsedBody = JSON.parse(calledInit?.body as string) as {
      systemInstruction?: { parts: Array<{ text: string }> };
      contents: Array<{ role: string; parts: Array<{ text: string }> }>;
      generationConfig?: { maxOutputTokens: number };
    };
    expect(parsedBody.systemInstruction?.parts[0]?.text).toBe('Eres AURA.');
    expect(parsedBody.contents).toEqual([
      { role: 'user', parts: [{ text: 'Hola' }] },
      { role: 'model', parts: [{ text: 'Bienvenido' }] },
      { role: 'user', parts: [{ text: 'Quien eres?' }] },
    ]);
    expect(parsedBody.generationConfig?.maxOutputTokens).toBe(512);
  });

  it('should map 429 RESOURCE_EXHAUSTED to LLM_QUOTA_EXCEEDED without leaking API key in error or logs', async () => {
    const warnSpy = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(
        JSON.stringify({
          error: {
            code: 429,
            status: 'RESOURCE_EXHAUSTED',
            message: `Quota exceeded for key ${FAKE_API_KEY}`,
          },
        }),
        { status: 429, headers: { 'Content-Type': 'application/json' } },
      ),
    );

    const adapter = new GeminiLlmAdapter(createConfig(), fetchMock);

    try {
      await adapter.generateResponse({
        messages: [{ role: LlmRole.USER, content: 'Hola' }],
      });
      expect.unreachable('Expected LlmProviderError');
    } catch (error) {
      expect(error).toBeInstanceOf(LlmProviderError);
      const llmError = error as LlmProviderError;
      expect(llmError.code).toBe(LlmErrorCode.LLM_QUOTA_EXCEEDED);
      expect(llmError.httpStatus).toBe(429);
      expect(llmError.message).not.toContain(FAKE_API_KEY);
    }

    expect(warnSpy).toHaveBeenCalled();
    for (const call of warnSpy.mock.calls) {
      expect(JSON.stringify(call)).not.toContain(FAKE_API_KEY);
    }
  });

  it('should map 401 and 403 responses to LLM_PROVIDER_AUTH_ERROR without leaking API key in error or logs', async () => {
    const warnSpy = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);

    for (const [status, upstreamStatus] of [
      [401, 'UNAUTHENTICATED'],
      [403, 'PERMISSION_DENIED'],
    ] as const) {
      const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
        new Response(
          JSON.stringify({
            error: {
              code: status,
              status: upstreamStatus,
              message: `Invalid key ${FAKE_API_KEY}`,
            },
          }),
          { status, headers: { 'Content-Type': 'application/json' } },
        ),
      );

      const adapter = new GeminiLlmAdapter(createConfig(), fetchMock);

      try {
        await adapter.generateResponse({
          messages: [{ role: LlmRole.USER, content: 'Hola' }],
        });
        expect.unreachable('Expected LlmProviderError');
      } catch (error) {
        expect(error).toBeInstanceOf(LlmProviderError);
        const llmError = error as LlmProviderError;
        expect(llmError.code).toBe(LlmErrorCode.LLM_PROVIDER_AUTH_ERROR);
        expect(llmError.httpStatus).toBe(502);
        expect(llmError.message).not.toContain(FAKE_API_KEY);
      }
    }

    expect(warnSpy).toHaveBeenCalled();
    for (const call of warnSpy.mock.calls) {
      expect(JSON.stringify(call)).not.toContain(FAKE_API_KEY);
    }
  });

  it('should map AbortError to LLM_TIMEOUT (504)', async () => {
    const abortError = new Error('The operation was aborted');
    abortError.name = 'AbortError';
    const fetchMock = vi.fn<typeof fetch>().mockRejectedValue(abortError);
    const adapter = new GeminiLlmAdapter(createConfig(), fetchMock);

    await expect(
      adapter.generateResponse({
        messages: [{ role: LlmRole.USER, content: 'Hola' }],
        timeoutMs: 50,
      }),
    ).rejects.toMatchObject({
      code: LlmErrorCode.LLM_TIMEOUT,
      httpStatus: 504,
    });
  });

  it('should map network failures and upstream 503 responses to LLM_PROVIDER_UNAVAILABLE (502)', async () => {
    const networkFetchMock = vi.fn<typeof fetch>().mockRejectedValue(new TypeError('fetch failed'));
    const networkAdapter = new GeminiLlmAdapter(createConfig(), networkFetchMock);

    await expect(
      networkAdapter.generateResponse({
        messages: [{ role: LlmRole.USER, content: 'Hola' }],
      }),
    ).rejects.toMatchObject({
      code: LlmErrorCode.LLM_PROVIDER_UNAVAILABLE,
      httpStatus: 502,
    });

    const unavailableFetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(
        JSON.stringify({
          error: {
            code: 503,
            status: 'UNAVAILABLE',
            message: `Upstream failure for ${FAKE_API_KEY}`,
          },
        }),
        { status: 503, headers: { 'Content-Type': 'application/json' } },
      ),
    );
    const unavailableAdapter = new GeminiLlmAdapter(createConfig(), unavailableFetchMock);

    try {
      await unavailableAdapter.generateResponse({
        messages: [{ role: LlmRole.USER, content: 'Hola' }],
      });
      expect.unreachable('Expected LlmProviderError');
    } catch (error) {
      expect(error).toBeInstanceOf(LlmProviderError);
      const llmError = error as LlmProviderError;
      expect(llmError.code).toBe(LlmErrorCode.LLM_PROVIDER_UNAVAILABLE);
      expect(llmError.httpStatus).toBe(502);
      expect(llmError.message).not.toContain(FAKE_API_KEY);
    }
  });

  it('should send tool declarations, map tool call history, and return functionCall parts with thoughtSignature', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(
        JSON.stringify({
          candidates: [
            {
              content: {
                parts: [
                  { thought: true, text: 'internal reasoning' },
                  {
                    functionCall: {
                      name: 'syncnotes_consultar_apuntes',
                      args: { question: '¿Qué es serverless?' },
                    },
                    thoughtSignature: 'sig-abc',
                  },
                ],
              },
              finishReason: 'STOP',
            },
          ],
          modelVersion: 'gemini-3.5-flash-lite',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );
    const adapter = new GeminiLlmAdapter(createConfig(), fetchMock);

    const result = await adapter.generateResponse({
      systemPrompt: 'Eres AURA.',
      messages: [
        { role: LlmRole.USER, content: 'Consulta mis apuntes' },
        {
          role: LlmRole.ASSISTANT,
          content: '',
          toolCalls: [
            {
              name: 'syncnotes_consultar_apuntes',
              arguments: { question: 'x' },
              thoughtSignature: 'sig-prev',
            },
          ],
        },
        {
          role: LlmRole.TOOL,
          content: '',
          toolResult: {
            name: 'syncnotes_consultar_apuntes',
            result: { answer: 'ok', citations: [] },
          },
        },
      ],
      tools: [
        {
          name: 'syncnotes_consultar_apuntes',
          description: 'Consulta apuntes',
          parameters: {
            type: 'object',
            additionalProperties: false,
            properties: { question: { type: 'string' } },
            required: ['question'],
          },
        },
      ],
    });

    expect(result).toEqual({
      text: '',
      model: 'gemini-3.5-flash-lite',
      finishReason: 'STOP',
      usage: undefined,
      toolCalls: [
        {
          name: 'syncnotes_consultar_apuntes',
          arguments: { question: '¿Qué es serverless?' },
          thoughtSignature: 'sig-abc',
        },
      ],
    });

    const parsedBody = JSON.parse(fetchMock.mock.calls[0]?.[1]?.body as string) as {
      tools?: unknown;
      contents?: unknown;
    };
    expect(parsedBody.tools).toEqual([
      {
        functionDeclarations: [
          {
            name: 'syncnotes_consultar_apuntes',
            description: 'Consulta apuntes',
            parameters: {
              type: 'OBJECT',
              properties: { question: { type: 'STRING' } },
              required: ['question'],
            },
          },
        ],
      },
    ]);
    expect(parsedBody.contents).toEqual([
      { role: 'user', parts: [{ text: 'Consulta mis apuntes' }] },
      {
        role: 'model',
        parts: [
          {
            functionCall: { name: 'syncnotes_consultar_apuntes', args: { question: 'x' } },
            thoughtSignature: 'sig-prev',
          },
        ],
      },
      {
        role: 'user',
        parts: [
          {
            functionResponse: {
              name: 'syncnotes_consultar_apuntes',
              response: { answer: 'ok', citations: [] },
            },
          },
        ],
      },
    ]);
  });

  it('should set functionCallingConfig mode NONE and omit tools when disableToolCalling is true', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(
        JSON.stringify({
          candidates: [{ content: { parts: [{ text: 'Resumen final.' }] }, finishReason: 'STOP' }],
          modelVersion: 'gemini-3.5-flash-lite',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );
    const adapter = new GeminiLlmAdapter(createConfig(), fetchMock);

    await adapter.generateResponse({
      messages: [{ role: LlmRole.USER, content: 'Resume' }],
      disableToolCalling: true,
      tools: [
        {
          name: 'syncnotes_consultar_material',
          description: 'Lee material',
          parameters: { type: 'object', properties: {} },
        },
      ],
    });

    const parsedBody = JSON.parse(fetchMock.mock.calls[0]?.[1]?.body as string) as {
      tools?: unknown;
      toolConfig?: unknown;
    };
    expect(parsedBody.tools).toBeUndefined();
    expect(parsedBody.toolConfig).toEqual({
      functionCallingConfig: { mode: 'NONE' },
    });
  });

  it('should forward inlineData, temperature, responseMimeType, and responseSchema', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(
        JSON.stringify({
          candidates: [{ content: { parts: [{ text: '{"ok":true}' }] }, finishReason: 'STOP' }],
          modelVersion: 'gemini-3.5-flash-lite',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );
    const adapter = new GeminiLlmAdapter(createConfig(), fetchMock);

    await adapter.generateResponse({
      messages: [
        {
          role: LlmRole.USER,
          content: 'Extract',
          inlineData: [{ mimeType: 'application/pdf', dataBase64: 'JVBERg==' }],
        },
      ],
      temperature: 0,
      responseMimeType: 'application/json',
      responseSchema: { type: 'object', properties: { ok: { type: 'boolean' } } },
      disableToolCalling: true,
    });

    const parsedBody = JSON.parse(fetchMock.mock.calls[0]?.[1]?.body as string) as {
      contents: Array<{ parts: unknown[] }>;
      generationConfig: Record<string, unknown>;
      toolConfig?: unknown;
    };
    expect(parsedBody.contents[0]?.parts).toEqual([
      { text: 'Extract' },
      { inlineData: { mimeType: 'application/pdf', data: 'JVBERg==' } },
    ]);
    expect(parsedBody.generationConfig).toMatchObject({
      temperature: 0,
      responseMimeType: 'application/json',
      responseSchema: { type: 'OBJECT', properties: { ok: { type: 'BOOLEAN' } } },
    });
    expect(parsedBody.toolConfig).toEqual({ functionCallingConfig: { mode: 'NONE' } });
  });

  it('should map empty candidate text to LLM_EMPTY_RESPONSE (502)', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(JSON.stringify({ candidates: [{ content: { parts: [] } }] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );

    const adapter = new GeminiLlmAdapter(createConfig(), fetchMock);

    await expect(
      adapter.generateResponse({
        messages: [{ role: LlmRole.USER, content: 'Hola' }],
      }),
    ).rejects.toMatchObject({
      code: LlmErrorCode.LLM_EMPTY_RESPONSE,
      httpStatus: 502,
    });
  });

  it('should report text as it arrives and return the whole answer when a listener is given', async () => {
    const events = [
      { candidates: [{ content: { parts: [{ text: 'razonando', thought: true }] } }] },
      { candidates: [{ content: { parts: [{ text: 'La nube ' }] } }] },
      {
        candidates: [
          {
            content: {
              parts: [
                { text: 'es rápida ñ' },
                { functionCall: { name: 'agenda', args: { a: 1 } } },
              ],
            },
            finishReason: 'STOP',
          },
        ],
        usageMetadata: { promptTokenCount: 3, candidatesTokenCount: 4, totalTokenCount: 7 },
      },
    ];
    const bytes = new TextEncoder().encode(
      events.map((event) => `data: ${JSON.stringify(event)}\r\n\r\n`).join(''),
    );
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(
        new ReadableStream({
          start(controller) {
            // One byte at a time: every line and the multi-byte letters get split.
            bytes.forEach((byte) => controller.enqueue(Uint8Array.of(byte)));
            controller.close();
          },
        }),
      ),
    );
    const onTextDelta = vi.fn<(delta: string) => void>();

    const result = await new GeminiLlmAdapter(createConfig(), fetchMock).generateResponse({
      messages: [{ role: LlmRole.USER, content: 'Hola' }],
      onTextDelta,
    });

    expect(String(fetchMock.mock.calls[0][0])).toContain(':streamGenerateContent?alt=sse');
    expect(onTextDelta.mock.calls.flat()).toEqual(['La nube ', 'es rápida ñ']);
    expect(result.text).toBe('La nube es rápida ñ');
    expect(result.toolCalls?.[0]).toMatchObject({ name: 'agenda', arguments: { a: 1 } });
    expect(result.usage?.totalTokens).toBe(7);
  });

  it('should throw LLM_TIMEOUT when the answer stalls halfway', async () => {
    const fetchMock = vi.fn<typeof fetch>().mockImplementation(async (_url, init) => {
      const body = new ReadableStream({
        start(controller) {
          init?.signal?.addEventListener('abort', () =>
            controller.error(new DOMException('Aborted', 'AbortError')),
          );
        },
      });
      return new Response(body);
    });

    await expect(
      new GeminiLlmAdapter(createConfig(), fetchMock).generateResponse({
        messages: [{ role: LlmRole.USER, content: 'Hola' }],
        timeoutMs: 20,
        onTextDelta: vi.fn(),
      }),
    ).rejects.toMatchObject({ code: LlmErrorCode.LLM_TIMEOUT });
  });
});
