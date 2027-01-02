import { Injectable } from '@nestjs/common';

/** Google Gemini batch embedding endpoint used for SyncNotes semantic indexing. */
export const GEMINI_EMBEDDING_ENDPOINT =
  'https://generativelanguage.googleapis.com/v1beta/models/' +
  'gemini-embedding-2:batchEmbedContents';

/** Gemini embedding model identifier sent in batchEmbedContents requests. */
export const GEMINI_EMBEDDING_MODEL = 'models/gemini-embedding-2';

/** Output embedding vector dimensionality requested from Gemini. */
export const GEMINI_EMBEDDING_DIMENSIONS = 768;

/** Maximum number of texts accepted in a single batchEmbedContents request. */
export const GEMINI_EMBEDDING_MAX_BATCH_SIZE = 100;

/** Abort timeout applied to each Gemini embedding HTTP request. */
export const GEMINI_EMBEDDING_TIMEOUT_MS = 20_000;

/** Header name used to pass the Gemini API key. */
export const GEMINI_API_KEY_HEADER = 'x-goog-api-key';

/** Environment variable name holding the Gemini API key. */
export const GEMINI_API_KEY_ENV = 'GEMINI_API_KEY';

/**
 * gemini-embedding-2 ignores the taskType field: the task goes inside the text.
 * Documents arrive already formatted as "title: ... | text: ...".
 */
export const GEMINI_QUERY_PREFIX = 'task: search result | query: ';

/** Supported Gemini embedding task types. */
export const GeminiEmbeddingTaskType = {
  RETRIEVAL_DOCUMENT: 'RETRIEVAL_DOCUMENT',
  RETRIEVAL_QUERY: 'RETRIEVAL_QUERY',
} as const;

export type GeminiEmbeddingTaskType =
  (typeof GeminiEmbeddingTaskType)[keyof typeof GeminiEmbeddingTaskType];

interface GeminiBatchEmbedResponse {
  embeddings?: Array<{
    values?: unknown;
  }>;
}

/**
 * HTTP client for Google Gemini batchEmbedContents using the global fetch API.
 * Never logs API keys or input text.
 */
@Injectable()
export class GeminiEmbeddingsClient {
  /** Returns true when GEMINI_API_KEY is set to a non-empty value. */
  isConfigured(): boolean {
    return readGeminiApiKey() !== null;
  }

  /** Embeds up to 100 texts in a single batch request with the given task type. */
  async embedBatch(
    texts: readonly string[],
    taskType: GeminiEmbeddingTaskType,
  ): Promise<number[][]> {
    if (texts.length === 0) {
      return [];
    }
    if (texts.length > GEMINI_EMBEDDING_MAX_BATCH_SIZE) {
      throw new Error(
        `Gemini embedding batch exceeds maximum size of ${GEMINI_EMBEDDING_MAX_BATCH_SIZE}`,
      );
    }

    const apiKey = readGeminiApiKey();
    if (!apiKey) {
      throw new Error('GEMINI_API_KEY is not configured');
    }

    const body = {
      requests: texts.map((text) => ({
        model: GEMINI_EMBEDDING_MODEL,
        content: {
          parts: [
            {
              text:
                taskType === GeminiEmbeddingTaskType.RETRIEVAL_QUERY
                  ? `${GEMINI_QUERY_PREFIX}${text}`
                  : text,
            },
          ],
        },
        outputDimensionality: GEMINI_EMBEDDING_DIMENSIONS,
      })),
    };

    const response = await fetch(GEMINI_EMBEDDING_ENDPOINT, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        [GEMINI_API_KEY_HEADER]: apiKey,
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(GEMINI_EMBEDDING_TIMEOUT_MS),
    });

    if (!response.ok) {
      throw new Error(
        `Gemini embedding request failed with status ${response.status}`,
      );
    }

    const payload = (await response.json()) as GeminiBatchEmbedResponse;
    return extractEmbeddingVectors(payload, texts.length);
  }
}

/** Returns the trimmed Gemini key, or null when it is not set. */
export function readGeminiApiKey(): string | null {
  const raw = process.env[GEMINI_API_KEY_ENV];
  if (typeof raw !== 'string') {
    return null;
  }
  const trimmed = raw.trim();
  return trimmed.length > 0 ? trimmed : null;
}

function extractEmbeddingVectors(
  payload: GeminiBatchEmbedResponse,
  expectedCount: number,
): number[][] {
  if (
    !Array.isArray(payload.embeddings) ||
    payload.embeddings.length !== expectedCount
  ) {
    throw new Error(
      'Gemini embedding response count did not match request count',
    );
  }

  return payload.embeddings.map((item) => {
    if (
      !Array.isArray(item?.values) ||
      !item.values.every(
        (value) => typeof value === 'number' && Number.isFinite(value),
      )
    ) {
      throw new Error(
        'Gemini embedding response contained invalid vector values',
      );
    }
    return item.values as number[];
  });
}
