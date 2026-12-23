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
  buildContiguousPhrases,
  extractLiteralExpressions,
  extractMeaningfulTerms,
} from './consultation-text.js';

/** Evaluates an extractive consultation across authorized candidate materials. */
export function evaluateExtractiveConsultation(params: {
  question: string;
  appliedFilters: ConsultationAppliedFiltersDto;
  materials: readonly ConsultationCandidateMaterial[];
  maxCitations: number;
}): ConsultationResponseDto {
  const { question, appliedFilters, materials, maxCitations } = params;

  const eligibleEntries: Array<{
    material: ConsultationCandidateMaterial;
    version: ConsultationCandidateVersion;
    block: ContentBlockRecordLike;
  }> = [];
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
  if (queryTerms.length === 0) {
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

  const scored: ScoredCandidate[] = [];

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
      scored.push(evaluated);
    }
  }

  if (scored.length === 0) {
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

  scored.sort(compareScoredCandidates);
  const selected = scored.slice(0, maxCitations);

  const citations: ConsultationCitationDto[] = selected.map((candidate) =>
    buildConsultationCitation(candidate),
  );
  const answer = buildExtractiveAnswer(citations);
  const limitations: string[] = [];

  if (unavailableSourcesLimitation) {
    limitations.push(unavailableSourcesLimitation);
  }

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

  return {
    answerStatus: 'answered',
    answer,
    citations,
    limitations,
    question,
    appliedFilters,
  };
}
