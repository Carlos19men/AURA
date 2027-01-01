import { Injectable, Logger } from '@nestjs/common';
import { MaterialStatus, MaterialVersionStatus } from '@prisma/client';
import type { ConsultationCandidateMaterial } from '../domain/consultation/consultation.types.js';
import {
  GEMINI_EMBEDDING_MAX_BATCH_SIZE,
  GeminiEmbeddingsClient,
  GeminiEmbeddingTaskType,
} from '../infrastructure/gemini-embeddings.client.js';
import { SyncnotesRepository } from '../infrastructure/persistence/syncnotes.repository.js';

/** Maximum number of newly indexed content blocks per consultation request. */
export const MAX_NEW_EMBEDDINGS_PER_REQUEST = 2000;

interface EligibleSemanticBlock {
  id: string;
  materialTitle: string;
  text: string;
  embedding: number[];
}

/**
 * Lazily embeds unindexed content blocks and computes cosine similarity scores
 * between a consultation question and authorized READY blocks.
 * Never throws so consultation can always fall back to lexical ranking.
 */
@Injectable()
export class SyncnotesSemanticSearchService {
  private readonly logger = new Logger(SyncnotesSemanticSearchService.name);

  constructor(
    private readonly embeddingsClient: GeminiEmbeddingsClient,
    private readonly repository: SyncnotesRepository,
  ) {}

  /**
   * Returns a map of blockId -> cosine similarity for the given question and materials.
   * Returns an empty map if GEMINI_API_KEY is unset or if the query cannot be embedded.
   */
  async computeSemanticScores(
    question: string,
    materials: readonly ConsultationCandidateMaterial[],
  ): Promise<Map<string, number>> {
    if (!this.embeddingsClient.isConfigured() || materials.length === 0) {
      return new Map();
    }

    const blocks = collectEligibleBlocks(materials);
    if (blocks.length === 0) {
      return new Map();
    }

    const vectorsByBlockId = new Map<string, number[]>();
    const blocksToIndex: EligibleSemanticBlock[] = [];

    for (const block of blocks) {
      if (block.embedding.length > 0) {
        vectorsByBlockId.set(block.id, block.embedding);
      } else {
        blocksToIndex.push(block);
      }
    }

    const warningState = { emitted: false };
    await this.indexMissingBlocks(
      blocksToIndex.slice(0, MAX_NEW_EMBEDDINGS_PER_REQUEST),
      vectorsByBlockId,
      warningState,
    );

    if (vectorsByBlockId.size === 0) {
      return new Map();
    }

    let queryVector: number[];
    try {
      const [embedded] = await this.embeddingsClient.embedBatch(
        [question],
        GeminiEmbeddingTaskType.RETRIEVAL_QUERY,
      );
      if (!embedded || embedded.length === 0) {
        return new Map();
      }
      queryVector = embedded;
    } catch {
      this.logWarningOnce(
        warningState,
        'Semantic query embedding failed; falling back to lexical consultation.',
      );
      return new Map();
    }

    const scores = new Map<string, number>();
    for (const [blockId, vector] of vectorsByBlockId) {
      scores.set(blockId, cosineSimilarity(queryVector, vector));
    }
    return scores;
  }

  private async indexMissingBlocks(
    blocksToIndex: readonly EligibleSemanticBlock[],
    vectorsByBlockId: Map<string, number[]>,
    warningState: { emitted: boolean },
  ): Promise<void> {
    for (
      let offset = 0;
      offset < blocksToIndex.length;
      offset += GEMINI_EMBEDDING_MAX_BATCH_SIZE
    ) {
      const batch = blocksToIndex.slice(
        offset,
        offset + GEMINI_EMBEDDING_MAX_BATCH_SIZE,
      );
      const texts = batch.map((block) => `${block.materialTitle}: ${block.text}`);

      try {
        const vectors = await this.embeddingsClient.embedBatch(
          texts,
          GeminiEmbeddingTaskType.RETRIEVAL_DOCUMENT,
        );
        const updates: Array<{ id: string; embedding: number[] }> = [];
        for (let i = 0; i < batch.length; i += 1) {
          const vector = vectors[i];
          const block = batch[i]!;
          if (vector && vector.length > 0) {
            vectorsByBlockId.set(block.id, vector);
            updates.push({ id: block.id, embedding: vector });
          }
        }
        await this.repository.updateContentBlockEmbeddings(updates);
      } catch {
        this.logWarningOnce(
          warningState,
          'Semantic block indexing or persistence failed; continuing with available embeddings.',
        );
        return;
      }
    }
  }

  private logWarningOnce(state: { emitted: boolean }, message: string): void {
    if (state.emitted) {
      return;
    }
    state.emitted = true;
    this.logger.warn(message);
  }
}

function collectEligibleBlocks(
  materials: readonly ConsultationCandidateMaterial[],
): EligibleSemanticBlock[] {
  const result: EligibleSemanticBlock[] = [];

  for (const material of materials) {
    if (material.status !== MaterialStatus.ACTIVE) {
      continue;
    }
    const latestReady = material.versions
      .filter((version) => version.status === MaterialVersionStatus.READY)
      .sort((a, b) => b.versionNumber - a.versionNumber)[0];
    if (!latestReady) {
      continue;
    }
    for (const block of latestReady.blocks) {
      if (block.text.trim().length === 0) {
        continue;
      }
      result.push({
        id: block.id,
        materialTitle: material.title,
        text: block.text,
        embedding: block.embedding ?? [],
      });
    }
  }

  return result;
}

/** Computes cosine similarity between two equal-length numeric vectors. */
export function cosineSimilarity(
  a: readonly number[],
  b: readonly number[],
): number {
  if (a.length === 0 || a.length !== b.length) {
    return 0;
  }

  let dot = 0;
  let normA = 0;
  let normB = 0;

  for (let i = 0; i < a.length; i += 1) {
    const valA = a[i]!;
    const valB = b[i]!;
    dot += valA * valB;
    normA += valA * valA;
    normB += valB * valB;
  }

  const denominator = Math.sqrt(normA) * Math.sqrt(normB);
  if (denominator === 0) {
    return 0;
  }
  return dot / denominator;
}
