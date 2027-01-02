import { describe, expect, it, vi } from 'vitest';
import {
  ContentBlockType,
  MaterialStatus,
  MaterialVersionStatus,
  SourceType,
} from '@prisma/client';
import type { ConsultationCandidateMaterial } from '../domain/consultation/consultation.types.js';
import {
  GeminiEmbeddingsClient,
  GeminiEmbeddingTaskType,
} from '../infrastructure/gemini-embeddings.client.js';
import type { SyncnotesRepository } from '../infrastructure/persistence/syncnotes.repository.js';
import { SyncnotesSemanticSearchService } from './syncnotes-semantic-search.service.js';

function makeMaterial(): ConsultationCandidateMaterial {
  const now = new Date('2027-01-01T00:00:00.000Z');
  return {
    id: 'mat-1',
    ownerId: 'owner-1',
    subjectId: 'subj-1',
    periodId: 'per-1',
    title: 'Algebra',
    status: MaterialStatus.ACTIVE,
    owner: { id: 'owner-1', externalId: 'ext-1', displayName: 'Student' },
    sources: [
      {
        id: 'src-1',
        sourceType: SourceType.EXTERNAL_REFERENCE,
        reference: 'doc-1',
        label: 'pdf',
        metadata: null,
        createdAt: now,
      },
    ],
    versions: [
      {
        id: 'ver-1',
        materialId: 'mat-1',
        versionNumber: 1,
        status: MaterialVersionStatus.READY,
        blocks: [
          {
            id: 'block-indexed',
            versionId: 'ver-1',
            ordinal: 0,
            blockType: ContentBlockType.TEXT,
            text: 'Already indexed content',
            sourceLocator: { page: 1 },
            createdAt: now,
          },
          {
            id: 'block-missing',
            versionId: 'ver-1',
            ordinal: 1,
            blockType: ContentBlockType.TEXT,
            text: 'Needs lazy embedding',
            sourceLocator: { page: 2 },
            createdAt: now,
          },
        ],
      },
    ],
  };
}

describe('SyncnotesSemanticSearchService', () => {
  it('should skip already indexed blocks and persist new embeddings when unindexed blocks exist', async () => {
    const embedBatch = vi
      .fn()
      .mockResolvedValueOnce([[1, 0]])
      .mockResolvedValueOnce([[0, 1]]);
    const client = {
      isConfigured: vi.fn().mockReturnValue(true),
      embedBatch,
    } as unknown as GeminiEmbeddingsClient;
    const updateContentBlockEmbeddings = vi.fn().mockResolvedValue(undefined);
    const findContentBlockSimilarities = vi
      .fn()
      .mockResolvedValue(new Map([['block-indexed', 1]]));
    const repository = {
      updateContentBlockEmbeddings,
      findContentBlockSimilarities,
    } as unknown as SyncnotesRepository;
    const service = new SyncnotesSemanticSearchService(client, repository);

    const scores = await service.computeSemanticScores('question', [
      makeMaterial(),
    ]);

    expect(embedBatch).toHaveBeenNthCalledWith(
      1,
      ['question'],
      GeminiEmbeddingTaskType.RETRIEVAL_QUERY,
    );
    expect(embedBatch).toHaveBeenNthCalledWith(
      2,
      ['title: Algebra | text: Needs lazy embedding'],
      GeminiEmbeddingTaskType.RETRIEVAL_DOCUMENT,
    );
    expect(updateContentBlockEmbeddings).toHaveBeenCalledTimes(1);
    expect(updateContentBlockEmbeddings).toHaveBeenCalledWith([
      { id: 'block-missing', embedding: [0, 1] },
    ]);
    expect(scores.get('block-indexed')).toBeCloseTo(1, 5);
    expect(scores.get('block-missing')).toBeCloseTo(0, 5);
  });

  it('should return an empty map without throwing when provider fails', async () => {
    const client = {
      isConfigured: vi.fn().mockReturnValue(true),
      embedBatch: vi.fn().mockRejectedValue(new Error('network error')),
    } as unknown as GeminiEmbeddingsClient;
    const updateContentBlockEmbeddings = vi.fn().mockResolvedValue(undefined);
    const repository = {
      updateContentBlockEmbeddings,
    } as unknown as SyncnotesRepository;
    const service = new SyncnotesSemanticSearchService(client, repository);

    const scores = await service.computeSemanticScores('question', [
      makeMaterial(),
    ]);

    expect(scores.size).toBe(0);
    expect(updateContentBlockEmbeddings).not.toHaveBeenCalled();
  });
});
