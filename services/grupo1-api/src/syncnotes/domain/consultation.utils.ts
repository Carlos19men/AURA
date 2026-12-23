import {
  HttpException,
  ServiceUnavailableException,
  UnprocessableEntityException,
} from '@nestjs/common';
import {
  ContentBlockType,
  MaterialStatus,
  MaterialVersionStatus,
  OperationStatus,
  Prisma,
  SourceType,
} from '@prisma/client';
import {
  ConsultationAppliedFiltersDto,
  ConsultationCitationDto,
  ConsultationResponseDto,
  DEFAULT_MAX_CONSULTATION_CITATIONS,
  MAX_CONSULTATION_CITATIONS,
  MAX_CONSULTATION_QUESTION_LENGTH,
  MIN_CONSULTATION_CITATIONS,
  MIN_CONSULTATION_QUESTION_LENGTH,
} from '../presentation/dto/consultation.dto.js';
import {
  buildMaterialContentBlock,
  buildMaterialContentUrl,
  buildMaterialSourceDetail,
  type ContentBlockRecordLike,
  type MaterialSourceRecordLike,
} from './material-content.utils.js';

const MAX_FILTER_ID_LENGTH = 128;
const MAX_EXCERPT_LENGTH = 480;
const MAX_REPORTED_MISSING_TERMS = 8;
const MAX_REPORTED_TERM_LENGTH = 40;
const MAX_REPORTED_UNAVAILABLE_MATERIALS = 5;

const PRISMA_UNAVAILABLE_ERROR_CODES: ReadonlySet<string> = new Set([
  'P1000',
  'P1001',
  'P1002',
  'P1008',
  'P1017',
  'P2024',
]);

const STOPWORDS: ReadonlySet<string> = new Set([
  // Spanish function words and generic question auxiliaries
  'el',
  'la',
  'los',
  'las',
  'un',
  'una',
  'unos',
  'unas',
  'de',
  'del',
  'al',
  'a',
  'ante',
  'bajo',
  'con',
  'contra',
  'desde',
  'en',
  'entre',
  'hacia',
  'hasta',
  'para',
  'por',
  'segun',
  'sin',
  'sobre',
  'tras',
  'y',
  'e',
  'o',
  'u',
  'ni',
  'que',
  'cual',
  'cuales',
  'quien',
  'quienes',
  'como',
  'cuando',
  'donde',
  'cuanto',
  'cuanta',
  'cuantos',
  'cuantas',
  'porque',
  'si',
  'no',
  'es',
  'son',
  'era',
  'eran',
  'fue',
  'fueron',
  'ser',
  'estar',
  'esta',
  'estan',
  'estaba',
  'hay',
  'tiene',
  'tienen',
  'hace',
  'hacen',
  'dice',
  'dicen',
  'explica',
  'explican',
  'habla',
  'hablan',
  'trata',
  'tratan',
  'se',
  'su',
  'sus',
  'mi',
  'mis',
  'tu',
  'tus',
  'me',
  'te',
  'le',
  'les',
  'lo',
  'nos',
  'este',
  'estos',
  'estas',
  'ese',
  'esa',
  'esos',
  'esas',
  'aquel',
  'aquella',
  'todo',
  'toda',
  'todos',
  'todas',
  'mas',
  'menos',
  'muy',
  'tambien',
  'pero',
  'sino',
  'ya',
  'solo',
  'uno',
  'esto',
  'eso',
  // English function words and generic question auxiliaries
  'the',
  'an',
  'of',
  'to',
  'in',
  'on',
  'at',
  'for',
  'with',
  'by',
  'from',
  'about',
  'into',
  'through',
  'during',
  'before',
  'after',
  'above',
  'below',
  'and',
  'or',
  'not',
  'is',
  'are',
  'was',
  'were',
  'be',
  'been',
  'being',
  'do',
  'does',
  'did',
  'have',
  'has',
  'had',
  'can',
  'could',
  'would',
  'should',
  'will',
  'shall',
  'may',
  'might',
  'must',
  'what',
  'which',
  'who',
  'whom',
  'where',
  'when',
  'why',
  'how',
  'this',
  'that',
  'these',
  'those',
  'it',
  'its',
  'my',
  'your',
  'our',
  'their',
  'his',
  'her',
  'they',
  'them',
  'we',
  'you',
  'me',
  'say',
  'says',
  'explain',
  'explains',
]);

export interface ValidatedConsultationInput {
  question: string;
  subjectId?: string;
  periodId?: string;
  materialId?: string;
  maxCitations: number;
  ownerId?: string;
}

export interface ConsultationCandidateVersion {
  id: string;
  materialId: string;
  versionNumber: number;
  status: MaterialVersionStatus;
  blocks: ContentBlockRecordLike[];
}

export interface ConsultationCandidateOperation {
  id: string;
  status: OperationStatus;
  errorCode: string | null;
  errorMessage: string | null;
}

export type UnavailableMaterialReason =
  | 'FAILED'
  | 'PROCESSING'
  | 'NO_READY_VERSION';

export interface UnavailableConsultationMaterial {
  materialId: string;
  title: string;
  reason: UnavailableMaterialReason;
}

export interface ConsultationCandidateMaterial {
  id: string;
  ownerId: string;
  subjectId: string;
  periodId: string;
  title: string;
  status: MaterialStatus;
  owner: {
    id: string;
    externalId: string;
    displayName: string | null;
  };
  sources: MaterialSourceRecordLike[];
  versions: ConsultationCandidateVersion[];
  operations?: ConsultationCandidateOperation[];
}

interface ScoredCandidate {
  material: ConsultationCandidateMaterial;
  version: ConsultationCandidateVersion;
  block: ContentBlockRecordLike;
  score: number;
  blockMatches: number;
  coverage: number;
  matchedTerms: ReadonlySet<string>;
}

export function validateConsultationInput(
  raw: unknown,
): ValidatedConsultationInput {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    throw createInvalidConsultationInputException(
      'Consultation payload must be a JSON object',
    );
  }

  const record = raw as Record<string, unknown>;
  const rawQuestion = record.question;
  if (typeof rawQuestion !== 'string') {
    throw createInvalidConsultationInputException(
      'question is required and must be a string',
    );
  }

  const trimmedQuestion = rawQuestion.trim();
  if (trimmedQuestion.length < MIN_CONSULTATION_QUESTION_LENGTH) {
    throw createInvalidConsultationInputException(
      `question must contain at least ${MIN_CONSULTATION_QUESTION_LENGTH} non-whitespace character`,
    );
  }

  if (
    rawQuestion.length > MAX_CONSULTATION_QUESTION_LENGTH ||
    trimmedQuestion.length > MAX_CONSULTATION_QUESTION_LENGTH
  ) {
    throw createInvalidConsultationInputException(
      `question must not exceed ${MAX_CONSULTATION_QUESTION_LENGTH} characters`,
    );
  }

  const subjectId = parseOptionalIdentifier(record.subjectId, 'subjectId');
  const periodId = parseOptionalIdentifier(record.periodId, 'periodId');
  const materialId = parseOptionalIdentifier(record.materialId, 'materialId');

  let ownerId: string | undefined;
  if (record.ownerId !== undefined && record.ownerId !== null) {
    if (typeof record.ownerId !== 'string') {
      throw createInvalidConsultationInputException(
        'ownerId must be a string when provided',
      );
    }
    ownerId = record.ownerId;
  }

  let maxCitations = DEFAULT_MAX_CONSULTATION_CITATIONS;
  if (record.maxCitations !== undefined && record.maxCitations !== null) {
    if (
      typeof record.maxCitations !== 'number' ||
      !Number.isInteger(record.maxCitations) ||
      record.maxCitations < MIN_CONSULTATION_CITATIONS ||
      record.maxCitations > MAX_CONSULTATION_CITATIONS
    ) {
      throw createInvalidConsultationInputException(
        `maxCitations must be an integer between ${MIN_CONSULTATION_CITATIONS} and ${MAX_CONSULTATION_CITATIONS}`,
      );
    }
    maxCitations = record.maxCitations;
  }

  return {
    question: trimmedQuestion,
    subjectId,
    periodId,
    materialId,
    maxCitations,
    ownerId,
  };
}

export function normalizeConsultationText(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

export function tokenizeNormalizedText(normalized: string): string[] {
  const matches = normalized.match(/[a-z0-9_]+/g);
  return matches ? matches : [];
}

export function extractMeaningfulTerms(question: string): string[] {
  const normalized = normalizeConsultationText(question);
  const allTokens = tokenizeNormalizedText(normalized);
  if (allTokens.length === 0) {
    return [];
  }

  const filtered: string[] = [];
  const seen = new Set<string>();
  for (const token of allTokens) {
    if (token.length < 2) {
      continue;
    }
    if (STOPWORDS.has(token)) {
      continue;
    }
    if (!seen.has(token)) {
      seen.add(token);
      filtered.push(token);
    }
  }

  if (filtered.length > 0) {
    return filtered;
  }

  // Fallback for 1-character explicit symbol/variable queries (e.g. "x" or "2")
  // when there are no longer non-stopword tokens and no multi-char stopwords.
  const hasMultiCharStopword = allTokens.some(
    (token) => token.length >= 2 && STOPWORDS.has(token),
  );
  if (hasMultiCharStopword) {
    return [];
  }

  const singleCharTerms: string[] = [];
  for (const token of allTokens) {
    if (token.length === 1 && !STOPWORDS.has(token) && !seen.has(token)) {
      seen.add(token);
      singleCharTerms.push(token);
    }
  }
  return singleCharTerms;
}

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
  let readyMaterialCount = 0;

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

function scoreCandidateBlock(
  material: ConsultationCandidateMaterial,
  version: ConsultationCandidateVersion,
  block: ContentBlockRecordLike,
  queryTerms: readonly string[],
  queryPhrases: readonly string[],
  literalExpressions: readonly string[],
): ScoredCandidate | null {
  const normalizedBlockText = normalizeConsultationText(block.text);
  const blockTokens = tokenizeNormalizedText(normalizedBlockText);
  if (blockTokens.length === 0) {
    return null;
  }

  const contextText = extractCandidateContextText(material, block);
  const normalizedContextText = normalizeConsultationText(contextText);
  const contextTokens = tokenizeNormalizedText(normalizedContextText);

  let blockWeightSum = 0;
  let contextWeightSum = 0;
  let effectiveWeightSum = 0;
  let blockMatches = 0;
  let contextMatches = 0;
  const matchedTerms = new Set<string>();

  for (const term of queryTerms) {
    const blockMatch = bestTokenMatchScore(term, blockTokens);
    const contextMatch = bestTokenMatchScore(term, contextTokens);

    if (blockMatch > 0) {
      blockMatches += 1;
      blockWeightSum += blockMatch;
      matchedTerms.add(term);
    }
    if (contextMatch > 0) {
      contextMatches += 1;
      contextWeightSum += contextMatch;
      matchedTerms.add(term);
    }

    const effective =
      blockMatch > 0 ? blockMatch : contextMatch > 0 ? contextMatch * 0.45 : 0;
    effectiveWeightSum += effective;
  }

  const coverage = effectiveWeightSum / queryTerms.length;

  let phraseBonus = 0;
  const compactBlock = blockTokens.join(' ');
  for (const phrase of queryPhrases) {
    if (compactBlock.includes(phrase)) {
      phraseBonus += 0.5;
    }
  }

  let literalMatchCount = 0;
  for (const expr of literalExpressions) {
    if (
      normalizedBlockText.includes(expr) ||
      normalizedContextText.includes(expr)
    ) {
      literalMatchCount += 1;
      for (const exprToken of tokenizeNormalizedText(expr)) {
        if (queryTerms.includes(exprToken)) {
          matchedTerms.add(exprToken);
        }
      }
    }
  }

  const isSupported = isEvidenceSufficient({
    queryTermCount: queryTerms.length,
    blockMatches,
    contextMatches,
    coverage,
    literalMatchCount,
    blockType: block.blockType,
  });

  if (!isSupported) {
    return null;
  }

  const kind = extractLocatorKind(block.sourceLocator);
  const substantiveBonus =
    kind === 'heading' ? 0 : block.text.trim().length >= 30 ? 0.2 : 0.1;

  const rawScore =
    blockWeightSum * 2.0 +
    contextWeightSum * 0.5 +
    coverage * 1.5 +
    phraseBonus +
    literalMatchCount * 1.25 +
    substantiveBonus;

  return {
    material,
    version,
    block,
    score: Math.round(rawScore * 1_000_000) / 1_000_000,
    blockMatches,
    coverage: Math.round(coverage * 1_000_000) / 1_000_000,
    matchedTerms,
  };
}

function isEvidenceSufficient(params: {
  queryTermCount: number;
  blockMatches: number;
  contextMatches: number;
  coverage: number;
  literalMatchCount: number;
  blockType: ContentBlockType;
}): boolean {
  const {
    queryTermCount,
    blockMatches,
    contextMatches,
    coverage,
    literalMatchCount,
    blockType,
  } = params;

  if (literalMatchCount >= 1) {
    return true;
  }

  if (queryTermCount === 1) {
    if (blockMatches >= 1) {
      return true;
    }
    return blockType !== ContentBlockType.TEXT && contextMatches >= 1;
  }

  if (blockMatches >= 2 && coverage >= 0.3) {
    return true;
  }

  if (blockMatches >= 1 && coverage >= 0.34) {
    return true;
  }

  // Structured non-text blocks (FORMULA, TABLE, CODE) can be addressed by their
  // sheet/range/heading/language metadata when block text is purely symbolic.
  if (
    blockType !== ContentBlockType.TEXT &&
    contextMatches >= 1 &&
    coverage >= 0.45
  ) {
    return true;
  }

  return false;
}

function bestTokenMatchScore(
  queryTerm: string,
  candidateTokens: readonly string[],
): number {
  let best = 0;
  for (const token of candidateTokens) {
    if (token === queryTerm) {
      return 1;
    }
    if (best < 0.75 && isConservativeInflectionMatch(queryTerm, token)) {
      best = 0.75;
    }
  }
  return best;
}

function isConservativeInflectionMatch(a: string, b: string): boolean {
  const minLen = Math.min(a.length, b.length);
  const maxLen = Math.max(a.length, b.length);

  if (minLen < 4) {
    return false;
  }

  // Simple plural check (e.g. "nota"/"notas", "celda"/"celdas", "hoja"/"hojas")
  if (a + 's' === b || b + 's' === a || a + 'es' === b || b + 'es' === a) {
    return true;
  }

  if (minLen < 5) {
    return false;
  }

  let sharedPrefix = 0;
  while (sharedPrefix < minLen && a[sharedPrefix] === b[sharedPrefix]) {
    sharedPrefix += 1;
  }

  return sharedPrefix >= 5 && sharedPrefix / maxLen >= 0.7;
}

function buildContiguousPhrases(queryTerms: readonly string[]): string[] {
  const phrases: string[] = [];
  for (let i = 0; i < queryTerms.length - 1; i += 1) {
    phrases.push(`${queryTerms[i]} ${queryTerms[i + 1]}`);
  }
  return phrases;
}

function extractLiteralExpressions(question: string): string[] {
  const normalized = normalizeConsultationText(question);
  const results = new Set<string>();

  // Excel formulas like =sum(b3:c3) or cell ranges like a3:d3
  const formulaMatches = normalized.match(/=[a-z0-9_]+\([^)]*\)/g);
  if (formulaMatches) {
    for (const match of formulaMatches) {
      results.add(match);
    }
  }

  const rangeMatches = normalized.match(/\b[a-z]{1,3}\d+:[a-z]{1,3}\d+\b/g);
  if (rangeMatches) {
    for (const match of rangeMatches) {
      results.add(match);
    }
  }

  return [...results];
}

function extractCandidateContextText(
  material: ConsultationCandidateMaterial,
  block: ContentBlockRecordLike,
): string {
  const parts: string[] = [material.title];
  const record = asPlainRecord(block.sourceLocator);
  if (record) {
    for (const key of [
      'heading',
      'sheetName',
      'sheetRange',
      'range',
      'cell',
      'localizer',
      'locator',
      'language',
    ]) {
      const value = record[key];
      if (typeof value === 'string' && value.trim().length > 0) {
        parts.push(value);
      }
    }
  }
  return parts.join(' ');
}

function extractLocatorKind(sourceLocator: Prisma.JsonValue): string | null {
  const record = asPlainRecord(sourceLocator);
  if (record && typeof record.kind === 'string' && record.kind.trim().length > 0) {
    return record.kind.trim();
  }
  return null;
}

function compareScoredCandidates(
  a: ScoredCandidate,
  b: ScoredCandidate,
): number {
  if (b.score !== a.score) {
    return b.score - a.score;
  }
  if (b.blockMatches !== a.blockMatches) {
    return b.blockMatches - a.blockMatches;
  }
  if (b.coverage !== a.coverage) {
    return b.coverage - a.coverage;
  }
  const materialOrder = a.material.id.localeCompare(b.material.id);
  if (materialOrder !== 0) {
    return materialOrder;
  }
  if (b.version.versionNumber !== a.version.versionNumber) {
    return b.version.versionNumber - a.version.versionNumber;
  }
  if (a.block.ordinal !== b.block.ordinal) {
    return a.block.ordinal - b.block.ordinal;
  }
  return a.block.id.localeCompare(b.block.id);
}

function buildConsultationCitation(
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
    authorId: candidate.material.owner.externalId,
    title: candidate.material.title,
    subjectId: candidate.material.subjectId,
    periodId: candidate.material.periodId,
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

function buildExtractiveAnswer(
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

function buildInsufficientEvidenceResponse(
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

export function classifyUnavailableMaterialReason(
  material: Pick<ConsultationCandidateMaterial, 'versions' | 'operations'>,
): UnavailableMaterialReason {
  const sortedVersions = [...material.versions].sort(
    (a, b) => b.versionNumber - a.versionNumber,
  );
  const latestVersion = sortedVersions[0];
  const latestOperation = material.operations?.[0];

  if (
    latestVersion?.status === MaterialVersionStatus.FAILED ||
    (!latestVersion && latestOperation?.status === OperationStatus.FAILED)
  ) {
    return 'FAILED';
  }

  if (
    latestVersion?.status === MaterialVersionStatus.PROCESSING ||
    latestOperation?.status === OperationStatus.QUEUED ||
    latestOperation?.status === OperationStatus.PROCESSING
  ) {
    return 'PROCESSING';
  }

  if (
    sortedVersions.some(
      (version) => version.status === MaterialVersionStatus.FAILED,
    )
  ) {
    return 'FAILED';
  }

  if (
    sortedVersions.some(
      (version) => version.status === MaterialVersionStatus.PROCESSING,
    )
  ) {
    return 'PROCESSING';
  }

  return 'NO_READY_VERSION';
}

export function rethrowConsultationDependencyError(error: unknown): never {
  if (error instanceof HttpException) {
    throw error;
  }

  if (isDatabaseUnavailableError(error)) {
    throw new ServiceUnavailableException({
      code: 'DEPENDENCY_UNAVAILABLE',
      message: 'SyncNotes database source is temporarily unavailable',
    });
  }

  throw error;
}

function isDatabaseUnavailableError(error: unknown): boolean {
  if (error instanceof Prisma.PrismaClientInitializationError) {
    return true;
  }

  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    return PRISMA_UNAVAILABLE_ERROR_CODES.has(error.code);
  }

  if (typeof error === 'object' && error !== null) {
    const record = error as { name?: unknown; code?: unknown };
    if (record.name === 'PrismaClientInitializationError') {
      return true;
    }
    if (
      typeof record.code === 'string' &&
      PRISMA_UNAVAILABLE_ERROR_CODES.has(record.code)
    ) {
      return true;
    }
  }

  return false;
}

function createSourceUnavailableException(
  unavailableMaterials: readonly UnavailableConsultationMaterial[],
  appliedFilters: ConsultationAppliedFiltersDto,
): ServiceUnavailableException {
  const summary = formatUnavailableMaterialsSummary(unavailableMaterials);
  const scope = formatAppliedFiltersScope(appliedFilters);
  const scopeSuffix = scope ? ` (${scope})` : '';

  const message =
    appliedFilters.materialId !== null
      ? `La fuente del material solicitado no está disponible para consulta${scopeSuffix}: ${summary}.`
      : `Ninguna fuente autorizada en el alcance consultado está disponible en estado READY${scopeSuffix}: ${summary}.`;

  return new ServiceUnavailableException({
    code: 'SOURCE_UNAVAILABLE',
    message,
  });
}

function buildNoMaterialsLimitation(
  appliedFilters: ConsultationAppliedFiltersDto,
): string {
  const scope = formatAppliedFiltersScope(appliedFilters);
  if (!scope) {
    return 'No se encontraron materiales autorizados con contenido en estado READY para el alcance consultado.';
  }
  return `No se encontraron materiales autorizados con contenido en estado READY para el alcance consultado (${scope}).`;
}

function buildMissingTermsLimitation(terms: readonly string[]): string {
  const formatted = formatReportedTerms(terms);
  return `Información faltante en el material autorizado para los términos consultados: ${formatted}.`;
}

function buildPartialTermCoverageLimitation(
  uncoveredTerms: readonly string[],
): string {
  const formatted = formatReportedTerms(uncoveredTerms);
  return `Cobertura parcial: los materiales autorizados respaldan solo parte de la pregunta; falta evidencia verificable para: ${formatted}.`;
}

function buildPartialUnavailableSourcesLimitation(
  unavailableMaterials: readonly UnavailableConsultationMaterial[],
): string {
  const count = unavailableMaterials.length;
  const noun =
    count === 1
      ? '1 material autorizado en el alcance no está disponible'
      : `${count} materiales autorizados en el alcance no están disponibles`;
  const summary = formatUnavailableMaterialsSummary(unavailableMaterials);
  return `Cobertura parcial: ${noun} para consulta (${summary}); la respuesta puede estar incompleta.`;
}

function formatUnavailableMaterialsSummary(
  unavailableMaterials: readonly UnavailableConsultationMaterial[],
): string {
  const shown = unavailableMaterials
    .slice(0, MAX_REPORTED_UNAVAILABLE_MATERIALS)
    .map(
      (item) =>
        `"${item.title}" [${describeUnavailableReason(item.reason)}]`,
    );
  const remaining =
    unavailableMaterials.length - MAX_REPORTED_UNAVAILABLE_MATERIALS;
  if (remaining > 0) {
    shown.push(`y ${remaining} más`);
  }
  return shown.join(', ');
}

function describeUnavailableReason(reason: UnavailableMaterialReason): string {
  switch (reason) {
    case 'FAILED':
      return 'fallo en procesamiento de fuente';
    case 'PROCESSING':
      return 'fuente en procesamiento';
    case 'NO_READY_VERSION':
      return 'sin versión READY disponible';
  }
}

function formatAppliedFiltersScope(
  appliedFilters: ConsultationAppliedFiltersDto,
): string {
  const parts: string[] = [];
  if (appliedFilters.subjectId) {
    parts.push(`subjectId=${appliedFilters.subjectId}`);
  }
  if (appliedFilters.periodId) {
    parts.push(`periodId=${appliedFilters.periodId}`);
  }
  if (appliedFilters.materialId) {
    parts.push(`materialId=${appliedFilters.materialId}`);
  }
  return parts.join(', ');
}

function formatReportedTerms(terms: readonly string[]): string {
  const shown = terms.slice(0, MAX_REPORTED_MISSING_TERMS).map((term) =>
    term.length > MAX_REPORTED_TERM_LENGTH
      ? `${term.slice(0, MAX_REPORTED_TERM_LENGTH)}...`
      : term,
  );
  const remaining = terms.length - MAX_REPORTED_MISSING_TERMS;
  if (remaining > 0) {
    shown.push(`y ${remaining} término(s) adicional(es)`);
  }
  return shown.join(', ');
}

function parseOptionalIdentifier(
  raw: unknown,
  fieldName: string,
): string | undefined {
  if (raw === undefined || raw === null) {
    return undefined;
  }
  if (typeof raw !== 'string') {
    throw createInvalidConsultationInputException(
      `${fieldName} must be a non-empty string`,
    );
  }
  const trimmed = raw.trim();
  if (trimmed.length === 0 || trimmed.length > MAX_FILTER_ID_LENGTH) {
    throw createInvalidConsultationInputException(
      `${fieldName} must be between 1 and ${MAX_FILTER_ID_LENGTH} characters`,
    );
  }
  return trimmed;
}

function asPlainRecord(value: unknown): Record<string, unknown> | null {
  if (typeof value === 'object' && value !== null && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }
  return null;
}

function createInvalidConsultationInputException(
  message: string,
): UnprocessableEntityException {
  return new UnprocessableEntityException({
    code: 'INVALID_CONSULTATION_INPUT',
    message,
  });
}

// Re-export type guard helper for callers constructing material source stubs
export type ConsultationSourceType = SourceType;
