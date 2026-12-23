import { ContentBlockType, Prisma } from '@prisma/client';
import type { ContentBlockRecordLike } from '../material-content.utils.js';
import { LOCATOR_CONTEXT_KEYS } from './consultation.constants.js';
import type {
  ConsultationCandidateMaterial,
  ConsultationCandidateVersion,
  ScoredCandidate,
} from './consultation.types.js';
import {
  asPlainRecord,
  normalizeConsultationText,
  tokenizeNormalizedText,
} from './consultation-text.js';

/** Scores a candidate block against query terms, phrases, and literal expressions. */
export function scoreCandidateBlock(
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

  let blockWeightSum: number = 0;
  let contextWeightSum: number = 0;
  let effectiveWeightSum: number = 0;
  let blockMatches: number = 0;
  let contextMatches: number = 0;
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

  let phraseBonus: number = 0;
  const compactBlock = blockTokens.join(' ');
  for (const phrase of queryPhrases) {
    if (compactBlock.includes(phrase)) {
      phraseBonus += 0.5;
    }
  }

  let literalMatchCount: number = 0;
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

/** Deterministic comparator for ordering scored consultation candidates. */
export function compareScoredCandidates(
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
  let best: number = 0;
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

  let sharedPrefix: number = 0;
  while (sharedPrefix < minLen && a[sharedPrefix] === b[sharedPrefix]) {
    sharedPrefix += 1;
  }

  return sharedPrefix >= 5 && sharedPrefix / maxLen >= 0.7;
}

function extractCandidateContextText(
  material: ConsultationCandidateMaterial,
  block: ContentBlockRecordLike,
): string {
  const parts: string[] = [material.title];
  const record = asPlainRecord(block.sourceLocator);
  if (record) {
    for (const key of LOCATOR_CONTEXT_KEYS) {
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
