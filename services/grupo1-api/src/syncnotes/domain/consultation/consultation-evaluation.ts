import { MaterialStatus, MaterialVersionStatus } from '@prisma/client';
import type {
  ConsultationAppliedFiltersDto,
  ConsultationCitationDto,
  ConsultationResponseDto,
} from '../../presentation/dto/consultation.dto.js';
import type { ContentBlockRecordLike } from '../material-content.utils.js';
import type {
  ConsultationCandidateMaterial,
  ConsultationCandidateVersion,
  ScoredCandidate,
  UnavailableConsultationMaterial,
} from './consultation.types.js';
import {
  buildMissingTermsLimitation,
  buildNoMaterialsLimitation,
  buildPartialTermCoverageLimitation,
  buildPartialUnavailableSourcesLimitation,
  classifyUnavailableMaterialReason,
  createSourceUnavailableException,
} from './consultation-limitations.js';
import {
  buildConsultationCitation,
  buildExtractiveAnswer,
  buildInsufficientEvidenceResponse,
} from './consultation-response.js';
import {
  compareScoredCandidates,
  scoreCandidateBlock,
} from './consultation-scoring.js';
import {
  RRF_RANK_CONSTANT,
  SEMANTIC_MIN_SIMILARITY,
} from './consultation.constants.js';
import {
  buildContiguousPhrases,
  extractLiteralExpressions,
  extractMeaningfulTerms,
} from './consultation-text.js';

interface EligibleEntry {
  material: ConsultationCandidateMaterial;
  version: ConsultationCandidateVersion;
  block: ContentBlockRecordLike;
}

interface RankedHybridCandidate {
  candidate: ScoredCandidate;
  isSemanticOnly: boolean;
  rrfScore: number;
}

/** Evaluates an extractive consultation across authorized candidate materials. */
export function evaluateExtractiveConsultation(params: {
  question: string;
  appliedFilters: ConsultationAppliedFiltersDto;
  materials: readonly ConsultationCandidateMaterial[];
  maxCitations: number;
  semanticScores?: ReadonlyMap<string, number>;
}): ConsultationResponseDto {
  const { question, appliedFilters, materials, maxCitations, semanticScores } =
    params;

  const eligibleEntries: EligibleEntry[] = [];
  const unavailableMaterials: UnavailableConsultationMaterial[] = [];
  let readyMaterialCount: number = 0;

  for (const material of materials) {
    if (material.status !== MaterialStatus.ACTIVE) {
      continue;
    }
    const readyVersions = material.versions
      .filter((version) => version.status === MaterialVersionStatus.READY)
      .sort((a, b) => b.versionNumber - a.versionNumber);
    const latestReady = readyVersions[0];
    if (!latestReady) {
      unavailableMaterials.push({
        materialId: material.id,
        title: material.title,
        reason: classifyUnavailableMaterialReason(material),
      });
      continue;
    }

    readyMaterialCount += 1;

    const sortedBlocks = [...latestReady.blocks].sort(
      (a, b) => a.ordinal - b.ordinal || a.id.localeCompare(b.id),
    );
    for (const block of sortedBlocks) {
      if (block.text.trim().length === 0) {
        continue;
      }
      eligibleEntries.push({
        material,
        version: latestReady,
        block,
      });
    }
  }

  unavailableMaterials.sort((a, b) => a.materialId.localeCompare(b.materialId));

  if (readyMaterialCount === 0 && unavailableMaterials.length > 0) {
    throw createSourceUnavailableException(
      unavailableMaterials,
      appliedFilters,
    );
  }

  if (readyMaterialCount === 0) {
    return buildInsufficientEvidenceResponse(question, appliedFilters, [
      buildNoMaterialsLimitation(appliedFilters),
    ]);
  }

  const unavailableSourcesLimitation =
    unavailableMaterials.length > 0
      ? buildPartialUnavailableSourcesLimitation(unavailableMaterials)
      : null;

  if (eligibleEntries.length === 0) {
    const limitations = [
      'Los materiales autorizados en estado READY no contienen bloques de texto consultables para respaldar la pregunta.',
    ];
    if (unavailableSourcesLimitation) {
      limitations.push(unavailableSourcesLimitation);
    }
    return buildInsufficientEvidenceResponse(
      question,
      appliedFilters,
      limitations,
    );
  }

  const queryTerms = extractMeaningfulTerms(question);
  const hasSemanticScores = semanticScores !== undefined && semanticScores.size > 0;
  if (queryTerms.length === 0 && !hasSemanticScores) {
    const limitations = [
      'La pregunta no contiene términos informativos suficientes para identificar evidencia verificable en los materiales autorizados. Especifique conceptos, fórmulas o temas concretos.',
    ];
    if (unavailableSourcesLimitation) {
      limitations.push(unavailableSourcesLimitation);
    }
    return buildInsufficientEvidenceResponse(
      question,
      appliedFilters,
      limitations,
    );
  }

  const queryPhrases = buildContiguousPhrases(queryTerms);
  const literalExpressions = extractLiteralExpressions(question);

  const lexicalScored: ScoredCandidate[] = [];
  if (queryTerms.length > 0) {
    for (const entry of eligibleEntries) {
      const evaluated = scoreCandidateBlock(
        entry.material,
        entry.version,
        entry.block,
        queryTerms,
        queryPhrases,
        literalExpressions,
      );
      if (evaluated) {
        lexicalScored.push(evaluated);
      }
    }
  }
  lexicalScored.sort(compareScoredCandidates);

  let selected: ScoredCandidate[];
  let hasSemanticOnlyCitation = false;

  if (!hasSemanticScores) {
    if (lexicalScored.length === 0) {
      const limitations = [
        'Los fragmentos autorizados consultados no contienen evidencia suficiente para responder la pregunta sin inventar información.',
        buildMissingTermsLimitation(queryTerms),
      ];
      if (unavailableSourcesLimitation) {
        limitations.push(unavailableSourcesLimitation);
      }
      return buildInsufficientEvidenceResponse(
        question,
        appliedFilters,
        limitations,
      );
    }
    selected = lexicalScored.slice(0, maxCitations);
  } else {
    const fused = fuseLexicalAndSemanticCandidates(
      eligibleEntries,
      lexicalScored,
      semanticScores,
    );
    if (fused.length === 0) {
      const limitations = [
        'Los fragmentos autorizados consultados no contienen evidencia suficiente para responder la pregunta sin inventar información.',
        ...(queryTerms.length > 0 ? [buildMissingTermsLimitation(queryTerms)] : []),
      ];
      if (unavailableSourcesLimitation) {
        limitations.push(unavailableSourcesLimitation);
      }
      return buildInsufficientEvidenceResponse(
        question,
        appliedFilters,
        limitations,
      );
    }
    const topFused = fused.slice(0, maxCitations);
    selected = topFused.map((item) => item.candidate);
    hasSemanticOnlyCitation = topFused.some((item) => item.isSemanticOnly);
  }

  const citations: ConsultationCitationDto[] = selected.map((candidate) =>
    buildConsultationCitation(candidate),
  );
  const answer = buildExtractiveAnswer(citations);
  const limitations: string[] = [];

  if (unavailableSourcesLimitation) {
    limitations.push(unavailableSourcesLimitation);
  }

  if (!hasSemanticOnlyCitation && queryTerms.length > 0) {
    const coveredTerms = new Set<string>();
    for (const candidate of selected) {
      for (const term of candidate.matchedTerms) {
        coveredTerms.add(term);
      }
    }
    const uncoveredTerms = queryTerms.filter((term) => !coveredTerms.has(term));
    const aggregateCoverage =
      (queryTerms.length - uncoveredTerms.length) / queryTerms.length;

    if (
      (uncoveredTerms.length >= 2 && aggregateCoverage < 0.75) ||
      (queryTerms.length >= 2 &&
        uncoveredTerms.length >= 1 &&
        aggregateCoverage <= 0.5)
    ) {
      limitations.push(buildPartialTermCoverageLimitation(uncoveredTerms));
    }
  }

  return {
    answerStatus: 'answered',
    answer,
    citations,
    limitations,
    question,
    appliedFilters,
  };
}

function fuseLexicalAndSemanticCandidates(
  eligibleEntries: readonly EligibleEntry[],
  lexicalScored: readonly ScoredCandidate[],
  semanticScores: ReadonlyMap<string, number>,
): RankedHybridCandidate[] {
  const fusedByBlockId = new Map<string, RankedHybridCandidate>();
  const lexicalIds = new Set<string>();

  for (let index = 0; index < lexicalScored.length; index += 1) {
    const candidate = lexicalScored[index]!;
    const rank = index + 1;
    lexicalIds.add(candidate.block.id);
    fusedByBlockId.set(candidate.block.id, {
      candidate,
      isSemanticOnly: false,
      rrfScore: 1 / (RRF_RANK_CONSTANT + rank),
    });
  }

  const semanticEntries = eligibleEntries
    .map((entry) => ({
      entry,
      similarity: semanticScores.get(entry.block.id),
    }))
    .filter(
      (item): item is { entry: EligibleEntry; similarity: number } =>
        item.similarity !== undefined && item.similarity >= SEMANTIC_MIN_SIMILARITY,
    )
    .sort((a, b) => {
      if (b.similarity !== a.similarity) {
        return b.similarity - a.similarity;
      }
      const materialOrder = a.entry.material.id.localeCompare(b.entry.material.id);
      if (materialOrder !== 0) {
        return materialOrder;
      }
      if (b.entry.version.versionNumber !== a.entry.version.versionNumber) {
        return b.entry.version.versionNumber - a.entry.version.versionNumber;
      }
      if (a.entry.block.ordinal !== b.entry.block.ordinal) {
        return a.entry.block.ordinal - b.entry.block.ordinal;
      }
      return a.entry.block.id.localeCompare(b.entry.block.id);
    });

  for (let index = 0; index < semanticEntries.length; index += 1) {
    const { entry, similarity } = semanticEntries[index]!;
    const rank = index + 1;
    const contribution = 1 / (RRF_RANK_CONSTANT + rank);
    const existing = fusedByBlockId.get(entry.block.id);
    if (existing) {
      existing.rrfScore += contribution;
    } else {
      fusedByBlockId.set(entry.block.id, {
        candidate: {
          material: entry.material,
          version: entry.version,
          block: entry.block,
          score: similarity,
          blockMatches: 0,
          coverage: 0,
          matchedTerms: new Set<string>(),
        },
        isSemanticOnly: !lexicalIds.has(entry.block.id),
        rrfScore: contribution,
      });
    }
  }

  return [...fusedByBlockId.values()].sort((a, b) => {
    if (b.rrfScore !== a.rrfScore) {
      return b.rrfScore - a.rrfScore;
    }
    return compareScoredCandidates(a.candidate, b.candidate);
  });
}
