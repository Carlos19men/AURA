import { Injectable, Logger } from '@nestjs/common';
import { MaterialStatus, MaterialVersionStatus } from '@prisma/client';
import type { ConsultationCandidateMaterial } from '../domain/consultation/consultation.types.js';
import {
  GeminiEmbeddingsClient,
  GeminiEmbeddingTaskType,
} from '../infrastructure/gemini-embeddings.client.js';
import { asPlainRecord } from '../domain/consultation/consultation-text.js';
import { SyncnotesRepository } from '../infrastructure/persistence/syncnotes.repository.js';

/** Maximum number of newly indexed content blocks per consultation request. */
export const MAX_NEW_EMBEDDINGS_PER_REQUEST = 2000;
/** Half the free tier's per-minute quota, so one batch never exhausts it. */
const INDEX_BATCH_SIZE = 50;

interface EligibleSemanticBlock {
  id: string;
  context: string;
  text: string;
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

    // The question goes first: if indexing exhausts the quota, indexed blocks still serve.
    const warningState = { emitted: false };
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

    // pgvector compares the stored vectors; only blocks it does not return need indexing.
    let scores: Map<string, number>;
    try {
      scores = await this.repository.findContentBlockSimilarities(
        blocks.map((block) => block.id),
        queryVector,
      );
    } catch {
      this.logWarningOnce(
        warningState,
        'Vector search failed; falling back to lexical consultation.',
      );
      return new Map();
    }

    await this.indexMissingBlocks(
      blocks
        .filter((block) => !scores.has(block.id))
        .slice(0, MAX_NEW_EMBEDDINGS_PER_REQUEST),
      queryVector,
      scores,
      warningState,
    );
    return scores;
  }

  private async indexMissingBlocks(
    blocksToIndex: readonly EligibleSemanticBlock[],
    queryVector: readonly number[],
    scores: Map<string, number>,
    warningState: { emitted: boolean },
  ): Promise<void> {
    for (
      let offset = 0;
      offset < blocksToIndex.length;
      offset += INDEX_BATCH_SIZE
    ) {
      const batch = blocksToIndex.slice(
        offset,
        offset + INDEX_BATCH_SIZE,
      );
      const texts = batch.map(
        (block) => `title: ${block.context} | text: ${block.text}`,
      );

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
            scores.set(block.id, cosineSimilarity(queryVector, vector));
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
    // Without a heading path (PDF), the section is the last heading seen.
    let lastHeading: string | undefined;
    for (const block of [...latestReady.blocks].sort(
      (a, b) => a.ordinal - b.ordinal,
    )) {
      if (block.text.trim().length === 0) {
        continue;
      }
      const locator = asPlainRecord(block.sourceLocator);
      if (locator?.kind === 'heading') {
        lastHeading = block.text.trim();
      }
      result.push({
        id: block.id,
        context: buildBlockContext(material.title, locator, lastHeading),
        text: block.text,
      });
    }
  }

  return result;
}

/** Document name plus section path, so a short block keeps its topic. */
function buildBlockContext(
  title: string,
  locator: Record<string, unknown> | null,
  lastHeading: string | undefined,
): string {
  const name = title.replace(/\.[a-z0-9]+$/i, '').replace(/[-_]+/g, ' ');
  const path = Array.isArray(locator?.headingPath)
    ? locator.headingPath.filter((part) => typeof part === 'string')
    : [lastHeading ?? ''];
  return [...new Set([name, ...path])].filter(Boolean).join(' > ');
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
