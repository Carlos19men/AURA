import { describe, expect, it } from 'vitest';
import {
  ContentBlockType,
  MaterialStatus,
  MaterialVersionStatus,
  SourceType,
} from '@prisma/client';
import {
  SEMANTIC_MIN_SIMILARITY,
  SEMANTIC_SCORE_BAND,
} from './consultation.constants.js';
import { evaluateExtractiveConsultation } from './consultation-evaluation.js';
import type { ConsultationCandidateMaterial } from './consultation.types.js';

function makeMaterial(
  blockId: string,
  text: string,
): ConsultationCandidateMaterial {
  const now = new Date('2027-01-01T00:00:00.000Z');
  return {
    id: '00000000-0000-4000-8000-000000000001',
    ownerId: '00000000-0000-4000-8000-000000000010',
    subjectId: 'subject-bio',
    periodId: 'period-2027-1',
    title: 'Cellular Biology',
    status: MaterialStatus.ACTIVE,
    owner: {
      id: '00000000-0000-4000-8000-000000000010',
      externalId: 'student-1',
      displayName: 'Student',
    },
    sources: [
      {
        id: '00000000-0000-4000-8000-000000000020',
        sourceType: SourceType.EXTERNAL_REFERENCE,
        reference: 'doc-bio-1',
        label: 'pdf',
        metadata: null,
        createdAt: now,
      },
    ],
    versions: [
      {
        id: '00000000-0000-4000-8000-000000000030',
        materialId: '00000000-0000-4000-8000-000000000001',
        versionNumber: 1,
        status: MaterialVersionStatus.READY,
        blocks: [
          {
            id: blockId,
            versionId: '00000000-0000-4000-8000-000000000030',
            ordinal: 0,
            blockType: ContentBlockType.TEXT,
            text,
            sourceLocator: { page: 1, blockIndexOnPage: 0 },
            createdAt: now,
          },
        ],
      },
    ],
  };
}

describe('evaluateExtractiveConsultation hybrid semantic ranking', () => {
  it('should return answered for a paraphrased block with no shared words when semantic score meets threshold', () => {
    const blockId = '00000000-0000-4000-8000-000000000101';
    const material = makeMaterial(
      blockId,
      'Plants convert sunlight into chemical energy using chlorophyll.',
    );

    const result = evaluateExtractiveConsultation({
      question: 'How do green leaves make food from light?',
      appliedFilters: { subjectId: null, periodId: null, materialId: null },
      materials: [material],
      maxCitations: 5,
      semanticScores: new Map([[blockId, SEMANTIC_MIN_SIMILARITY]]),
    });

    expect(result.answerStatus).toBe('answered');
    expect(result.citations).toHaveLength(1);
    expect(result.citations[0]?.blockId).toBe(blockId);
    expect(result.limitations).toEqual([]);
  });

  it('should return insufficient_evidence when semantic score is below threshold and no lexical match exists', () => {
    const blockId = '00000000-0000-4000-8000-000000000102';
    const material = makeMaterial(
      blockId,
      'Plants convert sunlight into chemical energy using chlorophyll.',
    );

    const result = evaluateExtractiveConsultation({
      question: 'What is the capital of France?',
      appliedFilters: { subjectId: null, periodId: null, materialId: null },
      materials: [material],
      maxCitations: 5,
      semanticScores: new Map([[blockId, SEMANTIC_MIN_SIMILARITY - 0.01]]),
    });

    expect(result.answerStatus).toBe('insufficient_evidence');
    expect(result.citations).toEqual([]);
  });

  it('should drop blocks far from the best one when ranking by meaning', () => {
    const material = makeMaterial('best', 'Light becomes chemical energy.');
    const [version] = material.versions;
    const [block] = version!.blocks;
    version!.blocks.push(
      {
        ...block!,
        id: 'near',
        ordinal: 1,
        text: 'Chlorophyll absorbs red light.',
      },
      {
        ...block!,
        id: 'far',
        ordinal: 2,
        text: 'Mitochondria release energy.',
      },
    );

    const result = evaluateExtractiveConsultation({
      question: 'How do leaves feed?',
      appliedFilters: { subjectId: null, periodId: null, materialId: null },
      materials: [material],
      maxCitations: 5,
      semanticScores: new Map([
        ['best', 0.9],
        ['near', 0.9 - SEMANTIC_SCORE_BAND / 2],
        ['far', 0.9 - SEMANTIC_SCORE_BAND * 2],
      ]),
    });

    expect(result.citations.map((item) => item.blockId)).toEqual([
      'best',
      'near',
    ]);
  });
});
