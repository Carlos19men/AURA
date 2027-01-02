import { ContentBlockType } from '@prisma/client';
import type {
  ConsultationAppliedFiltersDto,
  ConsultationCitationDto,
  ConsultationResponseDto,
} from '../../presentation/dto/consultation.dto.js';
import {
  buildMaterialContentBlock,
  buildMaterialContentUrl,
  buildMaterialSourceDetail,
} from '../material-content.utils.js';
import { MAX_EXCERPT_LENGTH } from './consultation.constants.js';
import type { ScoredCandidate } from './consultation.types.js';

/** Builds a public citation DTO from a scored consultation candidate. */
export function buildConsultationCitation(
  candidate: ScoredCandidate,
): ConsultationCitationDto {
  const primarySource =
    candidate.material.sources.length > 0
      ? buildMaterialSourceDetail(candidate.material.sources[0]!)
      : null;

  const contentBlock = buildMaterialContentBlock(candidate.block, {
    materialId: candidate.material.id,
    versionId: candidate.version.id,
    versionNumber: candidate.version.versionNumber,
    primarySource,
  });

  const locator =
    contentBlock.locator && contentBlock.locator.trim().length > 0
      ? contentBlock.locator
      : `block:${candidate.block.ordinal}`;

  const protectedContentUrl = buildMaterialContentUrl(
    candidate.material.id,
    candidate.version.versionNumber,
  );

  const excerpt = formatExcerpt(candidate.block.text, candidate.block.blockType);

  return {
    materialId: candidate.material.id,
    fragmentId: contentBlock.blockId,
    blockId: contentBlock.blockId,
    versionId: candidate.version.id,
    versionNumber: candidate.version.versionNumber,
    sourceVersion: candidate.version.versionNumber,
    ownerId: candidate.material.owner.id,
    ownerExternalId: candidate.material.owner.externalId,
    ownerDisplayName: candidate.material.owner.displayName,
    contributorName: candidate.material.owner.displayName ?? null,
    authorId: candidate.material.owner.externalId,
    title: candidate.material.title,
    subjectId: candidate.material.subjectId,
    periodId: candidate.material.periodId,
    nrc: candidate.material.nrc ?? null,
    teacherName: candidate.material.teacherName ?? null,
    termCut: candidate.material.termCut ?? null,
    topic: candidate.material.topic ?? null,
    ordinal: contentBlock.ordinal,
    blockType: contentBlock.blockType,
    kind: contentBlock.kind,
    locator,
    sourceLocator: contentBlock.sourceLocator,
    url: protectedContentUrl,
    contentUrl: protectedContentUrl,
    sourceId: contentBlock.sourceId,
    documentId: contentBlock.documentId,
    excerpt,
  };
}

/** Formats an extractive answer string from the selected citations. */
export function buildExtractiveAnswer(
  citations: readonly ConsultationCitationDto[],
): string {
  if (citations.length === 1) {
    const citation = citations[0]!;
    return `Según "${citation.title}" (${citation.locator}): ${citation.excerpt}`;
  }

  const lines = citations.map(
    (citation, index) =>
      `[${index + 1}] "${citation.title}" (${citation.locator}): ${citation.excerpt}`,
  );
  return `Evidencia encontrada en los materiales autorizados:\n${lines.join('\n')}`;
}

/** Builds an insufficient-evidence response with normalized limitations. */
export function buildInsufficientEvidenceResponse(
  question: string,
  appliedFilters: ConsultationAppliedFiltersDto,
  limitations: string[],
): ConsultationResponseDto {
  const normalizedLimitations = limitations
    .map((entry) => entry.trim())
    .filter((entry) => entry.length > 0);
  const safeLimitations =
    normalizedLimitations.length > 0
      ? normalizedLimitations
      : [
          'Los fragmentos autorizados consultados no contienen evidencia suficiente para responder la pregunta sin inventar información.',
        ];

  return {
    answerStatus: 'insufficient_evidence',
    answer:
      'Evidencia insuficiente en los materiales autorizados para responder la pregunta.',
    citations: [],
    limitations: safeLimitations,
    question,
    appliedFilters,
  };
}

function formatExcerpt(text: string, blockType: ContentBlockType): string {
  const normalized =
    blockType === ContentBlockType.CODE ? text.trimEnd() : text.trim();
  if (normalized.length <= MAX_EXCERPT_LENGTH) {
    return normalized;
  }

  const sliced = normalized.slice(0, MAX_EXCERPT_LENGTH);
  if (blockType === ContentBlockType.CODE) {
    return `${sliced.trimEnd()}...`;
  }
  const lastSpace = sliced.lastIndexOf(' ');
  const boundary = lastSpace >= Math.floor(MAX_EXCERPT_LENGTH * 0.7)
    ? sliced.slice(0, lastSpace)
    : sliced;
  return `${boundary.trimEnd()}...`;
}
