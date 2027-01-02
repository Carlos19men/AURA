import { createHash } from 'node:crypto';
import type { ContentBlockType } from '@prisma/client';
import {
  type ContentNormalizationErrorCode,
  type ContentNormalizationWarning,
  DEFAULT_MAX_FRAGMENT_CHARS,
  DEFAULT_MIN_NORMALIZED_CHARS,
  MIN_CONFIGURABLE_FRAGMENT_CHARS,
  NORMALIZATION_SCHEMA_VERSION,
  type NormalizationOptions,
  type NormalizeBlocksInput,
  type NormalizedBlockKind,
  type NormalizedFragment,
  type NormalizedSourceFormat,
  type RawContentNormalizationResult,
  type SupportedExtractionResult,
} from '../content-normalization.types.js';
import { inferHeadingLevel } from './content-classification.js';
import { splitFragmentText } from './fragment-splitter.js';
import {
  detectNaturalLanguage,
  resolveSegmentLanguage,
} from './language-detection.js';
import {
  NORMALIZER_DEFAULTS,
  NORMALIZER_ENV,
  NORMALIZER_ERROR_CODE,
  NORMALIZER_ERROR_MESSAGES,
  NORMALIZER_LIMITS,
  NORMALIZER_WARNING_CODE,
} from './normalizer.constants.js';
import { extractTypedSegments } from './segment-extractor.js';
import { buildNormalizedSourceLocator } from './source-locator.js';
import {
  asRecord,
  countMeaningfulChars,
  normalizeLanguageTag,
  parsePositiveIntEnv,
} from './text-cleaning.js';

/** Resolve the effective maximum fragment size in characters. */
export function getMaxFragmentChars(override?: number): number {
  if (
    typeof override === 'number' &&
    Number.isInteger(override) &&
    override >= MIN_CONFIGURABLE_FRAGMENT_CHARS
  ) {
    return override;
  }
  const envVal = parsePositiveIntEnv(
    NORMALIZER_ENV.MAX_FRAGMENT_CHARS,
    DEFAULT_MAX_FRAGMENT_CHARS,
  );
  return Math.max(envVal, MIN_CONFIGURABLE_FRAGMENT_CHARS);
}

/** Resolve the effective minimum normalized character count threshold. */
export function getMinNormalizedChars(override?: number): number {
  if (
    typeof override === 'number' &&
    Number.isInteger(override) &&
    override >= NORMALIZER_LIMITS.MIN_CONFIGURABLE_MIN_CHARS
  ) {
    return override;
  }
  return parsePositiveIntEnv(
    NORMALIZER_ENV.MIN_NORMALIZED_CHARS,
    DEFAULT_MIN_NORMALIZED_CHARS,
  );
}

/** Return true when the extraction result originates from the XLSX extractor. */
export function isXlsxExtractionResult(
  result: SupportedExtractionResult,
): boolean {
  return 'formulaPolicy' in result || 'sheets' in result;
}

/**
 * Pure, decoupled normalization entrypoint for SN-07 (PDF) and SN-08 (XLSX)
 * extraction results. Never executes formulas/macros and never invents text
 * for insufficient or failed extraction inputs.
 */
export function normalizeExtractionOutput(
  result: SupportedExtractionResult,
  options: NormalizationOptions = {},
): RawContentNormalizationResult {
  const format: NormalizedSourceFormat = isXlsxExtractionResult(result)
    ? 'xlsx'
    : 'pdf';

  const mergedOptions: NormalizationOptions = {
    ...options,
    documentId:
      options.documentId ??
      ('documentId' in result ? result.documentId : undefined),
    subjectId:
      options.subjectId ?? ('subjectId' in result ? result.subjectId : undefined),
    periodId:
      options.periodId ?? ('periodId' in result ? result.periodId : undefined),
  };

  return normalizeExtractedBlocks({
    format,
    blocks: result.blocks,
    options: mergedOptions,
    upstreamStatus: result.status,
    upstreamError: result.error
      ? {
          code: result.error.code,
          message: result.error.message,
        }
      : null,
    upstreamWarnings: result.warnings.map((warning) => ({
      code: warning.code,
      message: warning.message,
    })),
    upstreamRequiresReview: result.requiresReview,
  });
}

/**
 * Pure normalization and fragmentation engine over extracted PDF or XLSX blocks.
 */
export function normalizeExtractedBlocks(
  input: NormalizeBlocksInput,
): RawContentNormalizationResult {
  const maxFragmentChars = getMaxFragmentChars(input.options?.maxFragmentChars);
  const minNormalizedChars = getMinNormalizedChars(
    input.options?.minNormalizedChars,
  );
  const declaredDefaultLanguage = normalizeLanguageTag(
    input.options?.defaultLanguage,
  );

  const warnings: ContentNormalizationWarning[] = (
    input.upstreamWarnings ?? []
  ).map((warning) => ({
    code: NORMALIZER_WARNING_CODE.UPSTREAM_EXTRACTION_WARNING,
    message: warning.message,
    upstreamCode: warning.code,
  }));

  if (input.upstreamStatus === 'failed') {
    const error = input.upstreamError ?? {
      code: NORMALIZER_ERROR_CODE.SOURCE_FAILED,
      message: NORMALIZER_ERROR_MESSAGES.SOURCE_FAILED,
    };
    return buildEmptyResult({
      input,
      status: 'failed',
      documentLanguage: declaredDefaultLanguage,
      maxFragmentChars,
      minNormalizedChars,
      defaultLanguage: declaredDefaultLanguage,
      sourceBlockCount: input.blocks.length,
      normalizedCharCount: 0,
      requiresReview: false,
      warnings,
      error,
    });
  }

  if (input.upstreamStatus === 'insufficient_content') {
    const error = input.upstreamError ?? {
      code: NORMALIZER_ERROR_CODE.INSUFFICIENT_CONTENT,
      message: NORMALIZER_ERROR_MESSAGES.INSUFFICIENT_CONTENT,
    };
    return buildEmptyResult({
      input,
      status: 'insufficient_content',
      documentLanguage: declaredDefaultLanguage,
      maxFragmentChars,
      minNormalizedChars,
      defaultLanguage: declaredDefaultLanguage,
      sourceBlockCount: input.blocks.length,
      normalizedCharCount: 0,
      requiresReview: true,
      warnings,
      error,
    });
  }

  const orderedBlocks = [...input.blocks].sort((a, b) => a.ordinal - b.ordinal);

  if (orderedBlocks.length === 0) {
    return buildEmptyResult({
      input,
      status: 'insufficient_content',
      documentLanguage: declaredDefaultLanguage,
      maxFragmentChars,
      minNormalizedChars,
      defaultLanguage: declaredDefaultLanguage,
      sourceBlockCount: 0,
      normalizedCharCount: 0,
      requiresReview: true,
      warnings,
      error: {
        code: NORMALIZER_ERROR_CODE.NO_BLOCKS,
        message: NORMALIZER_ERROR_MESSAGES.NO_BLOCKS,
      },
    });
  }

  const preparedBlocks = orderedBlocks.map((block) => {
    const rawLocator = asRecord(block.sourceLocator);
    const segments = extractTypedSegments(block, rawLocator, input.format);
    return {
      block,
      rawLocator,
      segments,
    };
  });

  const naturalLanguageCorpus = preparedBlocks
    .flatMap((entry) => entry.segments)
    .filter(
      (seg) =>
        seg.kind === 'paragraph' ||
        seg.kind === 'heading' ||
        seg.kind === 'table',
    )
    .map((seg) => seg.text)
    .join('\n');

  const documentLanguage =
    declaredDefaultLanguage ??
    detectNaturalLanguage(naturalLanguageCorpus) ??
    null;

  const fragments = buildNormalizedFragments({
    preparedBlocks,
    input,
    documentLanguage,
    declaredDefaultLanguage,
    maxFragmentChars,
    warnings,
  });

  const normalizedCharCount = countMeaningfulChars(
    fragments.map((fragment) => fragment.text).join(' '),
  );

  const effectiveMinChars =
    input.format === 'xlsx'
      ? Math.min(
          minNormalizedChars,
          NORMALIZER_LIMITS.XLSX_MIN_NORMALIZED_CHARS_CAP,
        )
      : minNormalizedChars;

  if (fragments.length === 0 || normalizedCharCount < effectiveMinChars) {
    const error = {
      code: NORMALIZER_ERROR_CODE.INSUFFICIENT_CONTENT,
      message:
        fragments.length === 0
          ? NORMALIZER_ERROR_MESSAGES.NO_NORMALIZABLE_CONTENT
          : `Normalized content (${normalizedCharCount} characters) is below the minimum threshold of ${effectiveMinChars} characters and requires review`,
    };
    return buildEmptyResult({
      input,
      status: 'insufficient_content',
      documentLanguage,
      maxFragmentChars,
      minNormalizedChars,
      defaultLanguage: declaredDefaultLanguage,
      sourceBlockCount: orderedBlocks.length,
      normalizedCharCount,
      requiresReview: true,
      warnings,
      error,
    });
  }

  const normalizationChecksum = computeNormalizationChecksum({
    format: input.format,
    status: 'normalized',
    maxFragmentChars,
    minNormalizedChars,
    defaultLanguage: declaredDefaultLanguage,
    errorCode: null,
    sourceBlockCount: orderedBlocks.length,
    fragments,
  });

  return {
    status: 'normalized',
    format: input.format,
    documentLanguage,
    normalizationChecksum,
    fragments,
    normalizedCharCount,
    sourceBlockCount: orderedBlocks.length,
    fragmentCount: fragments.length,
    requiresReview: Boolean(input.upstreamRequiresReview),
    warnings,
    error: null,
  };
}

function buildNormalizedFragments(params: {
  preparedBlocks: Array<{
    block: NormalizeBlocksInput['blocks'][number];
    rawLocator: Record<string, unknown>;
    segments: ReturnType<typeof extractTypedSegments>;
  }>;
  input: NormalizeBlocksInput;
  documentLanguage: string | null;
  declaredDefaultLanguage: string | null;
  maxFragmentChars: number;
  warnings: ContentNormalizationWarning[];
}): NormalizedFragment[] {
  const {
    preparedBlocks,
    input,
    documentLanguage,
    declaredDefaultLanguage,
    maxFragmentChars,
    warnings,
  } = params;

  const fragments: NormalizedFragment[] = [];
  let nextOrdinal: number = 0;
  let seenFirstHeading: boolean = false;

  for (const entry of preparedBlocks) {
    const { block, rawLocator, segments } = entry;
    if (segments.length === 0) {
      continue;
    }

    const blockPieces: Array<{
      blockType: ContentBlockType;
      kind: NormalizedBlockKind;
      text: string;
      language: string | null;
      level: number | null;
    }> = [];

    for (const seg of segments) {
      let level: number | null = null;
      if (seg.kind === 'heading') {
        level = inferHeadingLevel(
          seg.text,
          seg.explicitLevel,
          !seenFirstHeading,
        );
        seenFirstHeading = true;
      }

      const language = resolveSegmentLanguage(
        seg,
        input.format,
        documentLanguage,
        declaredDefaultLanguage,
      );

      const splitParts = splitFragmentText(
        seg.text,
        seg.blockType,
        maxFragmentChars,
      );
      for (const part of splitParts) {
        if (countMeaningfulChars(part) === 0) {
          continue;
        }
        blockPieces.push({
          blockType: seg.blockType,
          kind: seg.kind,
          text: part,
          language,
          level,
        });
      }
    }

    if (blockPieces.length === 0) {
      continue;
    }

    if (blockPieces.length > 1) {
      warnings.push({
        code: NORMALIZER_WARNING_CODE.FRAGMENT_SPLIT,
        message: `Source block ${block.ordinal} was split into ${blockPieces.length} traceable fragments`,
        sourceBlockOrdinal: block.ordinal,
      });
    }

    const totalForSourceBlock = blockPieces.length;
    for (let idx: number = 0; idx < totalForSourceBlock; idx += 1) {
      const piece = blockPieces[idx]!;
      const fragmentIndex = idx + 1;

      const sourceLocator = buildNormalizedSourceLocator({
        format: input.format,
        rawLocator,
        sourceBlockOrdinal: block.ordinal,
        sourceBlockId: block.id ?? null,
        kind: piece.kind,
        language: piece.language,
        level: piece.level,
        fragmentIndex,
        fragmentCount: totalForSourceBlock,
        options: input.options,
      });

      fragments.push({
        ordinal: nextOrdinal,
        blockType: piece.blockType,
        kind: piece.kind,
        text: piece.text,
        language: piece.language,
        level: piece.level,
        locator: sourceLocator.localizer,
        sourceLocator,
      });
      nextOrdinal += 1;
    }
  }

  return fragments;
}

function buildEmptyResult(params: {
  input: NormalizeBlocksInput;
  status: 'failed' | 'insufficient_content';
  documentLanguage: string | null;
  maxFragmentChars: number;
  minNormalizedChars: number;
  defaultLanguage: string | null;
  sourceBlockCount: number;
  normalizedCharCount: number;
  requiresReview: boolean;
  warnings: ContentNormalizationWarning[];
  error: { code: ContentNormalizationErrorCode; message: string };
}): RawContentNormalizationResult {
  const checksum = computeNormalizationChecksum({
    format: params.input.format,
    status: params.status,
    maxFragmentChars: params.maxFragmentChars,
    minNormalizedChars: params.minNormalizedChars,
    defaultLanguage: params.defaultLanguage,
    errorCode: params.error.code,
    sourceBlockCount: params.sourceBlockCount,
    fragments: [],
  });

  return {
    status: params.status,
    format: params.input.format,
    documentLanguage: params.documentLanguage,
    normalizationChecksum: checksum,
    fragments: [],
    normalizedCharCount: params.normalizedCharCount,
    sourceBlockCount: params.sourceBlockCount,
    fragmentCount: 0,
    requiresReview: params.requiresReview,
    warnings: params.warnings,
    error: params.error,
  };
}

function computeNormalizationChecksum(payload: {
  format: NormalizedSourceFormat;
  status: 'normalized' | 'insufficient_content' | 'failed';
  maxFragmentChars: number;
  minNormalizedChars: number;
  defaultLanguage: string | null;
  errorCode: ContentNormalizationErrorCode | null;
  sourceBlockCount: number;
  fragments: NormalizedFragment[];
}): string {
  const canonical = {
    schemaVersion: NORMALIZATION_SCHEMA_VERSION,
    format: payload.format,
    status: payload.status,
    options: {
      maxFragmentChars: payload.maxFragmentChars,
      minNormalizedChars: payload.minNormalizedChars,
      defaultLanguage: payload.defaultLanguage,
    },
    errorCode: payload.errorCode,
    sourceBlockCount: payload.sourceBlockCount,
    fragments: payload.fragments.map((fragment) => ({
      ordinal: fragment.ordinal,
      blockType: fragment.blockType,
      kind: fragment.kind,
      text: fragment.text,
      language: fragment.language,
      level: fragment.level,
      localizer: fragment.locator,
    })),
  };

  return createHash(NORMALIZER_DEFAULTS.HASH_ALGORITHM)
    .update(JSON.stringify(canonical))
    .digest(NORMALIZER_DEFAULTS.HASH_ENCODING);
}
