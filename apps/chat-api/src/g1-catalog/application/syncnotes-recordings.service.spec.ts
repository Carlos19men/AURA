import { access, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import type { ConfigService } from '@nestjs/config';
import type { DocumentsUseCase } from '../../documents/application/documents.use-case.js';
import type { GeminiFilesClient } from '../infrastructure/gemini-files.client.js';
import { MemoryRecordingJobQueue } from '../infrastructure/memory-recording-job-queue.js';
import {
  RecordingErrorCode,
  SyncnotesRecordingError,
} from '../domain/syncnotes-recording.constants.js';
import { SyncnotesRecordingsService } from './syncnotes-recordings.service.js';

function createConfigService(apiKey = 'test-key'): ConfigService {
  return {
    get: vi.fn((key: string) => {
      if (key === 'GEMINI_API_KEY') {
        return apiKey;
      }
      return undefined;
    }),
  } as unknown as ConfigService;
}

describe('SyncnotesRecordingsService', () => {
  it('should return not found when another user requests a recording job', async () => {
    const tempPath = join(tmpdir(), `aura-test-${randomUUID()}.mp3`);
    await writeFile(tempPath, Buffer.from([0x49, 0x44, 0x33, 0x03]));
    const geminiFilesClient = {
      uploadFile: vi.fn().mockResolvedValue({
        name: 'files/123',
        uri: 'https://example.invalid/files/123',
        mimeType: 'audio/mpeg',
      }),
      waitUntilActive: vi.fn().mockResolvedValue(undefined),
      generateFromFile: vi
        .fn()
        .mockResolvedValue({ text: 'Transcripción', finishReason: 'STOP' }),
      generateText: vi.fn().mockResolvedValue({ text: '## Resumen ejecutivo\nResumen' }),
      deleteFile: vi.fn().mockResolvedValue(undefined),
    } as unknown as GeminiFilesClient;
    const documentsUseCase = {
      uploadDocument: vi
        .fn()
        .mockResolvedValue({ documentId: 'doc-1', fileName: 'clase.md' }),
    } as unknown as DocumentsUseCase;
    const service = new SyncnotesRecordingsService(
      geminiFilesClient,
      documentsUseCase,
      createConfigService(),
      new MemoryRecordingJobQueue(),
    );

    const { recordingId } = await service.startRecordingJob({
      ownerId: 'owner-1',
      tempFilePath: tempPath,
      originalName: 'clase.mp3',
      mimeType: 'audio/mpeg',
      sizeBytes: 4,
    });

    await expect(service.getJobStatus(recordingId, 'other-user')).rejects.toMatchObject({
      code: RecordingErrorCode.RECORDING_NOT_FOUND,
    });
  });

  it('should delete temp and remote files when final attempt fails', async () => {
    const tempPath = join(tmpdir(), `aura-fail-${randomUUID()}.mp3`);
    await writeFile(tempPath, Buffer.from([0x49, 0x44, 0x33, 0x03]));
    const deleteFile = vi.fn().mockResolvedValue(undefined);
    const geminiFilesClient = {
      uploadFile: vi.fn().mockResolvedValue({
        name: 'files/fail-1',
        uri: 'https://example.invalid/files/fail-1',
        mimeType: 'audio/mpeg',
      }),
      waitUntilActive: vi.fn().mockResolvedValue(undefined),
      generateFromFile: vi
        .fn()
        .mockRejectedValue(
          new SyncnotesRecordingError(RecordingErrorCode.RECORDING_PROCESSING_FAILED),
        ),
      generateText: vi.fn(),
      deleteFile,
    } as unknown as GeminiFilesClient;
    const documentsUseCase = {
      uploadDocument: vi.fn(),
    } as unknown as DocumentsUseCase;
    const service = new SyncnotesRecordingsService(
      geminiFilesClient,
      documentsUseCase,
      createConfigService(),
      new MemoryRecordingJobQueue(),
    );

    const job = {
      recordingId: 'rec-fail',
      ownerId: 'owner-1',
      tempFilePath: tempPath,
      originalName: 'clase.mp3',
      mimeType: 'audio/mpeg',
      sizeBytes: 4,
      vocabulary: [],
    };

    await expect(service.processJob(job, true)).rejects.toMatchObject({
      code: RecordingErrorCode.RECORDING_PROCESSING_FAILED,
    });
    expect(deleteFile).toHaveBeenCalledWith('files/fail-1', 'test-key');
    await expect(access(tempPath)).rejects.toThrow();
  });
});
