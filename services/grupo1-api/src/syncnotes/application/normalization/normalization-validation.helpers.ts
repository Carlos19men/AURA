import {
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import {
  MaterialVersionStatus,
  OperationType,
  type Prisma,
} from '@prisma/client';
import { MAX_HEADER_ID_LENGTH } from '../../../common/constants/http.constants.js';
import {
  NORMALIZATION_IDEMPOTENCY_KEY_PREFIX,
  PRISMA_UNIQUE_CONSTRAINT_ERROR_CODE,
  SyncnotesErrorCode,
  SyncnotesErrorMessage,
  SyncnotesFormat,
} from '../../syncnotes.constants.js';
import type {
  GetNormalizedFragmentsInput,
  NormalizationOptions,
  NormalizeBlocksInput,
  NormalizedSourceFormat,
  NormalizeExtractionResultInput,
  SupportedExtractionResult,
} from '../../domain/content-normalization.types.js';
import {
  isPlainObject,
  isUuid,
  sanitizeExtractionErrorMessage,
} from '../extraction/extraction-common.helpers.js';
import type {
  LoadedBlockRow,
  LoadedMaterialRecord,
  LoadedOperationSummary,
  LoadedVersionSummary,
} from './normalization-types.js';

/**
 * Returns a plain object record for unknown JSON values, or an empty object otherwise.
 */
export function asRecord(value: unknown): Record<string, unknown> {
  return isPlainObject(value) ? value : {};
}

/**
 * Checks whether a normalization input already contains extracted blocks.
 */
export function isNormalizeBlocksInput(
  input: SupportedExtractionResult | NormalizeBlocksInput,
): input is NormalizeBlocksInput {
  return (
    'format' in input &&
    (input.format === SyncnotesFormat.PDF ||
      input.format === SyncnotesFormat.XLSX)
  );
}

/**
 * Validates and trims an optional idempotency key header value.
 */
export function validateOptionalIdempotencyKey(raw?: string): string | null {
  if (raw === undefined) {
    return null;
  }
  const trimmed = raw.trim();
  if (trimmed.length === 0 || trimmed.length > MAX_HEADER_ID_LENGTH) {
    throw new UnprocessableEntityException({
      code: SyncnotesErrorCode.INVALID_IDEMPOTENCY_KEY,
      message: SyncnotesErrorMessage.INVALID_IDEMPOTENCY_KEY,
    });
  }
  return trimmed;
}

/**
 * Builds the deterministic automatic idempotency key for a normalization run.
 */
export function buildAutoNormalizationKey(
  materialId: string,
  normalizationChecksum: string,
): string {
  return `${NORMALIZATION_IDEMPOTENCY_KEY_PREFIX}${materialId}:${normalizationChecksum}`;
}

/**
 * Checks whether a caught error represents a Prisma unique constraint violation.
 */
export function isUniqueConstraintError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    'code' in error &&
    (error as { code?: unknown }).code === PRISMA_UNIQUE_CONSTRAINT_ERROR_CODE
  );
}

/**
 * Trims and truncates a normalization error message with the default fallback.
 */
export function sanitizeNormalizationErrorMessage(message: string): string {
  return sanitizeExtractionErrorMessage(
    message,
    SyncnotesErrorMessage.NORMALIZATION_DEFAULT_FAILED,
  );
}

/**
 * Checks whether a version already has a NORMALIZE operation attached.
 */
export function isVersionMarkedNormalized(
  version: LoadedVersionSummary,
): boolean {
  return version.operations.some(
    (op) => op.operationType === OperationType.NORMALIZE,
  );
}

/**
 * Finds the most recent operation matching the requested type.
 */
export function findLatestOperationByType(
  operations: LoadedOperationSummary[],
  type: OperationType,
): LoadedOperationSummary | undefined {
  return operations.find((op) => op.operationType === type);
}

/**
 * Resolves the source format (pdf or xlsx) from loaded blocks or primary source metadata.
 */
export function resolveVersionFormat(
  blocks: LoadedBlockRow[],
  source: LoadedMaterialRecord['sources'][number] | undefined,
): NormalizedSourceFormat | null {
  for (const block of blocks) {
    const locator = asRecord(block.sourceLocator);
    if (
      locator.format === SyncnotesFormat.PDF ||
      locator.format === SyncnotesFormat.XLSX
    ) {
      return locator.format;
    }
    if (typeof locator.sheetName === 'string') {
      return SyncnotesFormat.XLSX;
    }
    if (typeof locator.page === 'number') {
      return SyncnotesFormat.PDF;
    }
  }
  return resolveMaterialSourceFormat(source);
}

/**
 * Resolves the source format (pdf or xlsx) from material source metadata or label.
 */
export function resolveMaterialSourceFormat(
  source: LoadedMaterialRecord['sources'][number] | undefined,
): NormalizedSourceFormat | null {
  if (!source) {
    return null;
  }
  const metadata = asRecord(source.metadata);
  if (typeof metadata.format === 'string') {
    const lowered = metadata.format.trim().toLowerCase();
    if (lowered === SyncnotesFormat.PDF || lowered === SyncnotesFormat.XLSX) {
      return lowered;
    }
  }
  if (typeof source.label === 'string') {
    const lowered = source.label.trim().toLowerCase();
    if (lowered === SyncnotesFormat.PDF || lowered === SyncnotesFormat.XLSX) {
      return lowered;
    }
  }
  return null;
}

/**
 * Extracts and lowercases the declared language from material source metadata.
 */
export function extractDeclaredLanguage(
  metadata: Prisma.JsonValue | null,
): string | null {
  const meta = asRecord(metadata);
  const declared = asRecord(meta.declaredMetadata);
  const rawLang =
    typeof declared.language === 'string'
      ? declared.language
      : typeof meta.language === 'string'
        ? meta.language
        : null;
  if (!rawLang || rawLang.trim().length === 0) {
    return null;
  }
  return rawLang.trim().toLowerCase();
}

/**
 * Ensures an in-memory extraction result matches the target study material id.
 */
export function assertMaterialMatchesExtraction(
  extraction: SupportedExtractionResult,
  materialId: string,
): void {
  if (
    'materialId' in extraction &&
    typeof extraction.materialId === 'string' &&
    extraction.materialId !== materialId
  ) {
    throw new UnprocessableEntityException({
      code: SyncnotesErrorCode.MATERIAL_MISMATCH,
      message: SyncnotesErrorMessage.MATERIAL_MISMATCH,
    });
  }
}

/**
 * Resolves and validates the optional source version reference for an extraction result.
 */
export function resolveExtractionSourceVersion(
  material: LoadedMaterialRecord,
  input: NormalizeExtractionResultInput,
): { sourceVersionId: string | null; sourceVersionNumber: number | null } {
  const extraction = input.extractionResult;
  const sourceVersionId =
    input.sourceVersionId ??
    ('versionId' in extraction ? extraction.versionId : null);
  const sourceVersionNumber =
    input.sourceVersionNumber ??
    ('versionNumber' in extraction ? extraction.versionNumber : null);

  if (sourceVersionId !== null) {
    if (!isUuid(sourceVersionId)) {
      throw new NotFoundException({
        code: SyncnotesErrorCode.SOURCE_VERSION_NOT_FOUND,
        message: SyncnotesErrorMessage.SOURCE_VERSION_NOT_FOUND,
      });
    }
    const matched = material.versions.find(
      (version) => version.id === sourceVersionId,
    );
    if (!matched) {
      throw new NotFoundException({
        code: SyncnotesErrorCode.SOURCE_VERSION_NOT_FOUND,
        message: SyncnotesErrorMessage.SOURCE_VERSION_WRONG_MATERIAL,
      });
    }
  }

  return { sourceVersionId, sourceVersionNumber };
}

/**
 * Resolves normalization options combining explicit input, material, and source metadata.
 */
export function buildNormalizationOptions(
  material: LoadedMaterialRecord,
  options: NormalizationOptions | undefined,
  documentId: string | null,
): NormalizationOptions {
  const declaredLanguage = extractDeclaredLanguage(
    material.sources[0]?.metadata ?? null,
  );
  return {
    ...options,
    documentId,
    subjectId: options?.subjectId ?? material.subjectId,
    periodId: options?.periodId ?? material.periodId,
    defaultLanguage:
      options?.defaultLanguage !== undefined
        ? options.defaultLanguage
        : declaredLanguage,
  };
}

/**
 * Resolves the target normalized version for fragment inspection requests.
 */
export function resolveTargetNormalizedVersion(
  material: LoadedMaterialRecord,
  input: GetNormalizedFragmentsInput,
): LoadedVersionSummary {
  let targetVersion: LoadedVersionSummary | undefined;

  if (input.versionId !== undefined) {
    const normalizedVersionId = input.versionId.trim();
    if (!isUuid(normalizedVersionId)) {
      throw new NotFoundException({
        code: SyncnotesErrorCode.NORMALIZED_VERSION_NOT_FOUND,
        message: SyncnotesErrorMessage.NORMALIZED_VERSION_NOT_FOUND,
      });
    }
    targetVersion = material.versions.find(
      (version) => version.id === normalizedVersionId,
    );
  } else if (input.versionNumber !== undefined) {
    if (!Number.isInteger(input.versionNumber) || input.versionNumber <= 0) {
      throw new NotFoundException({
        code: SyncnotesErrorCode.NORMALIZED_VERSION_NOT_FOUND,
        message: SyncnotesErrorMessage.NORMALIZED_VERSION_NOT_FOUND,
      });
    }
    targetVersion = material.versions.find(
      (version) => version.versionNumber === input.versionNumber,
    );
  } else {
    targetVersion = material.versions.find(
      (version) =>
        version.status === MaterialVersionStatus.READY &&
        isVersionMarkedNormalized(version),
    );
  }

  if (!targetVersion) {
    throw new NotFoundException({
      code: SyncnotesErrorCode.NORMALIZED_VERSION_NOT_FOUND,
      message: SyncnotesErrorMessage.NO_NORMALIZED_VERSION_FOR_MATERIAL,
    });
  }

  return targetVersion;
}
