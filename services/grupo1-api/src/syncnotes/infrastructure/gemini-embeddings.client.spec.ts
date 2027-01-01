import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  GEMINI_API_KEY_ENV,
  GEMINI_API_KEY_HEADER,
  GEMINI_EMBEDDING_DIMENSIONS,
  GEMINI_EMBEDDING_ENDPOINT,
  GEMINI_EMBEDDING_MAX_BATCH_SIZE,
  GEMINI_EMBEDDING_MODEL,
  GeminiEmbeddingsClient,
  GeminiEmbeddingTaskType,
} from './gemini-embeddings.client.js';

describe('GeminiEmbeddingsClient', () => {
  const originalKey = process.env[GEMINI_API_KEY_ENV];

  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    if (originalKey === undefined) {
      delete process.env[GEMINI_API_KEY_ENV];
    } else {
      process.env[GEMINI_API_KEY_ENV] = originalKey;
    }
    vi.unstubAllGlobals();
  });

  it('should send batchEmbedContents request with expected shape when GEMINI_API_KEY is set', async () => {
    process.env[GEMINI_API_KEY_ENV] = 'test-key';
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        embeddings: [{ values: [0.1, 0.2] }, { values: [0.3, 0.4] }],
      }),
    });
    vi.stubGlobal('fetch', fetchMock);
    const client = new GeminiEmbeddingsClient();

    const result = await client.embedBatch(
      ['Title: block one', 'Title: block two'],
      GeminiEmbeddingTaskType.RETRIEVAL_DOCUMENT,
    );

    expect(result).toEqual([
      [0.1, 0.2],
      [0.3, 0.4],
    ]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(GEMINI_EMBEDDING_ENDPOINT);
    expect(init.method).toBe('POST');
    expect(init.headers).toMatchObject({
      'content-type': 'application/json',
      [GEMINI_API_KEY_HEADER]: 'test-key',
    });
    expect(init.signal).toBeInstanceOf(AbortSignal);
    expect(JSON.parse(String(init.body))).toEqual({
      requests: [
        {
          model: GEMINI_EMBEDDING_MODEL,
          content: { parts: [{ text: 'Title: block one' }] },
          taskType: GeminiEmbeddingTaskType.RETRIEVAL_DOCUMENT,
          outputDimensionality: GEMINI_EMBEDDING_DIMENSIONS,
        },
        {
          model: GEMINI_EMBEDDING_MODEL,
          content: { parts: [{ text: 'Title: block two' }] },
          taskType: GeminiEmbeddingTaskType.RETRIEVAL_DOCUMENT,
          outputDimensionality: GEMINI_EMBEDDING_DIMENSIONS,
        },
      ],
    });
  });

  it('should not call fetch and report unconfigured when GEMINI_API_KEY is unset', async () => {
    delete process.env[GEMINI_API_KEY_ENV];
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const client = new GeminiEmbeddingsClient();

    expect(client.isConfigured()).toBe(false);
    await expect(
      client.embedBatch(['hello'], GeminiEmbeddingTaskType.RETRIEVAL_QUERY),
    ).rejects.toThrow();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('should reject batches larger than 100 items when calling embedBatch', async () => {
    process.env[GEMINI_API_KEY_ENV] = 'test-key';
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const client = new GeminiEmbeddingsClient();
    const oversized = Array.from(
      { length: GEMINI_EMBEDDING_MAX_BATCH_SIZE + 1 },
      (_, index) => `item-${index}`,
    );

    await expect(
      client.embedBatch(oversized, GeminiEmbeddingTaskType.RETRIEVAL_DOCUMENT),
    ).rejects.toThrow();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
