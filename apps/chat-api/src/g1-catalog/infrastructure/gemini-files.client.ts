import { createReadStream } from 'node:fs';
import { Readable } from 'node:stream';
import { Injectable } from '@nestjs/common';
import {
  GEMINI_API_BASE_URL,
  GEMINI_API_KEY_HEADER,
} from '../../providers/providers.constants.js';
import {
  RECORDING_FILE_MAX_POLL_ATTEMPTS,
  RECORDING_FILE_POLL_INTERVAL_MS,
  RECORDING_MODEL_TIMEOUT_MS,
  RecordingErrorCode,
  SyncnotesRecordingError,
} from '../domain/syncnotes-recording.constants.js';

const GEMINI_UPLOAD_URL = 'https://generativelanguage.googleapis.com/upload/v1beta/files';
const FILE_STATE_ACTIVE = 'ACTIVE';
const FILE_STATE_FAILED = 'FAILED';

export interface UploadedGeminiFile {
  name: string;
  uri: string;
  mimeType: string;
  state?: string;
}

export interface GeminiTextResult {
  text: string;
  finishReason?: string;
}

interface GeminiFileEnvelope {
  file?: UploadedGeminiFile;
  name?: string;
  uri?: string;
  mimeType?: string;
  state?: string;
}

interface GeminiGenerateEnvelope {
  candidates?: Array<{
    content?: {
      parts?: Array<{ text?: string; thought?: boolean }>;
    };
    finishReason?: string;
  }>;
}

/**
 * Minimal HTTP client for the Gemini Files API and long-timeout generateContent calls.
 * Streams audio files from disk so large recordings are never buffered whole in memory.
 */
@Injectable()
export class GeminiFilesClient {
  async uploadFile(input: {
    filePath: string;
    mimeType: string;
    sizeBytes: number;
    displayName: string;
    apiKey: string;
  }): Promise<UploadedGeminiFile> {
    const startResponse = await this.fetchWithTimeout(GEMINI_UPLOAD_URL, {
      method: 'POST',
      headers: {
        [GEMINI_API_KEY_HEADER]: input.apiKey,
        'X-Goog-Upload-Protocol': 'resumable',
        'X-Goog-Upload-Command': 'start',
        'X-Goog-Upload-Header-Content-Length': String(input.sizeBytes),
        'X-Goog-Upload-Header-Content-Type': input.mimeType,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ file: { display_name: input.displayName } }),
    });

    if (!startResponse.ok) {
      throw new SyncnotesRecordingError(RecordingErrorCode.RECORDING_UPLOAD_FAILED);
    }

    const uploadUrl = startResponse.headers.get('x-goog-upload-url');
    if (!uploadUrl) {
      throw new SyncnotesRecordingError(RecordingErrorCode.RECORDING_UPLOAD_FAILED);
    }

    const nodeStream = createReadStream(input.filePath);
    const webStream = Readable.toWeb(nodeStream) as unknown as BodyInit;
    const uploadResponse = await this.fetchWithTimeout(uploadUrl, {
      method: 'POST',
      headers: {
        'Content-Length': String(input.sizeBytes),
        'X-Goog-Upload-Offset': '0',
        'X-Goog-Upload-Command': 'upload, finalize',
      },
      body: webStream,
      duplex: 'half',
    } as RequestInit);

    if (!uploadResponse.ok) {
      throw new SyncnotesRecordingError(RecordingErrorCode.RECORDING_UPLOAD_FAILED);
    }

    const envelope = (await uploadResponse.json()) as GeminiFileEnvelope;
    const file = envelope.file ?? envelope;
    if (!file.name || !file.uri) {
      throw new SyncnotesRecordingError(RecordingErrorCode.RECORDING_UPLOAD_FAILED);
    }

    return {
      name: file.name,
      uri: file.uri,
      mimeType: file.mimeType ?? input.mimeType,
      state: file.state,
    };
  }

  async waitUntilActive(fileName: string, apiKey: string): Promise<void> {
    const endpoint = `${GEMINI_API_BASE_URL}/${fileName}`;
    for (let attempt = 0; attempt < RECORDING_FILE_MAX_POLL_ATTEMPTS; attempt += 1) {
      const response = await this.fetchWithTimeout(endpoint, {
        method: 'GET',
        headers: { [GEMINI_API_KEY_HEADER]: apiKey },
      });
      if (!response.ok) {
        throw new SyncnotesRecordingError(RecordingErrorCode.RECORDING_PROCESSING_FAILED);
      }
      const data = (await response.json()) as GeminiFileEnvelope;
      const state = data.file?.state ?? data.state;
      if (state === FILE_STATE_ACTIVE) {
        return;
      }
      if (state === FILE_STATE_FAILED) {
        throw new SyncnotesRecordingError(RecordingErrorCode.RECORDING_PROCESSING_FAILED);
      }
      await new Promise((resolve) => setTimeout(resolve, RECORDING_FILE_POLL_INTERVAL_MS));
    }

    throw new SyncnotesRecordingError(RecordingErrorCode.RECORDING_PROCESSING_FAILED);
  }

  async generateFromFile(input: {
    model: string;
    apiKey: string;
    fileUri: string;
    mimeType: string;
    prompt: string;
    maxOutputTokens: number;
  }): Promise<GeminiTextResult> {
    const endpoint = `${GEMINI_API_BASE_URL}/models/${encodeURIComponent(input.model)}:generateContent`;
    const response = await this.fetchWithTimeout(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        [GEMINI_API_KEY_HEADER]: input.apiKey,
      },
      body: JSON.stringify({
        contents: [
          {
            role: 'user',
            parts: [
              { fileData: { mimeType: input.mimeType, fileUri: input.fileUri } },
              { text: input.prompt },
            ],
          },
        ],
        generationConfig: { maxOutputTokens: input.maxOutputTokens },
      }),
    });

    return this.extractTextResult(response);
  }

  async generateText(input: {
    model: string;
    apiKey: string;
    prompt: string;
    maxOutputTokens: number;
  }): Promise<GeminiTextResult> {
    const endpoint = `${GEMINI_API_BASE_URL}/models/${encodeURIComponent(input.model)}:generateContent`;
    const response = await this.fetchWithTimeout(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        [GEMINI_API_KEY_HEADER]: input.apiKey,
      },
      body: JSON.stringify({
        contents: [{ role: 'user', parts: [{ text: input.prompt }] }],
        generationConfig: { maxOutputTokens: input.maxOutputTokens },
      }),
    });

    return this.extractTextResult(response);
  }

  async deleteFile(fileName: string, apiKey: string): Promise<void> {
    const endpoint = `${GEMINI_API_BASE_URL}/${fileName}`;
    await this.fetchWithTimeout(endpoint, {
      method: 'DELETE',
      headers: { [GEMINI_API_KEY_HEADER]: apiKey },
    });
  }

  private async extractTextResult(response: Response): Promise<GeminiTextResult> {
    if (!response.ok) {
      throw new SyncnotesRecordingError(RecordingErrorCode.RECORDING_PROCESSING_FAILED);
    }
    const payload = (await response.json()) as GeminiGenerateEnvelope;
    const candidate = payload.candidates?.[0];
    const parts = candidate?.content?.parts ?? [];
    const text = parts
      .filter((part) => part.thought !== true && typeof part.text === 'string')
      .map((part) => part.text ?? '')
      .join('')
      .trim();

    if (text.length === 0) {
      throw new SyncnotesRecordingError(RecordingErrorCode.RECORDING_PROCESSING_FAILED);
    }

    return { text, finishReason: candidate?.finishReason };
  }

  private async fetchWithTimeout(url: string, init: RequestInit): Promise<Response> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), RECORDING_MODEL_TIMEOUT_MS);
    try {
      return await fetch(url, { ...init, signal: controller.signal });
    } catch {
      throw new SyncnotesRecordingError(RecordingErrorCode.RECORDING_PROCESSING_FAILED);
    } finally {
      clearTimeout(timer);
    }
  }
}
