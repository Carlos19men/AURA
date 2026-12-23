import {
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { MaterialVersionStatus, type OperationStatus } from '@prisma/client';
import {
  SyncnotesErrorCode,
  SyncnotesErrorMessage,
} from '../../syncnotes.constants.js';
import type { NormalizationRepository } from '../../infrastructure/persistence/normalization.repository.js';
import type {
  MaterialNormalizationResult,
  NormalizedSourceFormat,
  NormalizeMaterialVersionInput,
  RawContentNormalizationResult,
} from '../../domain/content-normalization.types.js';
import { isUuid } from '../extraction/extraction-common.helpers.js';
import type {
  LoadedMaterialRecord,
  LoadedVersionSummary,
} from './normalization-types.js';
import {
  asRecord,
  isVersionMarkedNormalized,
} from './normalization-validation.helpers.js';
import { buildExistingNormalizationResult } from './normalization-mapping.helpers.js';

/** Builds a normalization result from an already persisted normalized version. */
export async function buildResultFromExistingNormalizedVersion(
  repository: NormalizationRepository,
  params: {
    material: LoadedMaterialRecord;
    version: LoadedVersionSummary;
    existingOperation?: {
      id: string;
      status: OperationStatus;
      errorCode: string | null;
      errorMessage: string | null;
    };
    deduplicated: boolean;
    fallbackFormat: NormalizedSourceFormat | null;
    fallbackSourceVersionId?: string | null;
    fallbackSourceVersionNumber?: number | null;
    fallbackWarnings?: RawContentNormalizationResult['warnings'];
    fallbackDocumentLanguage?: string | null;
    fallbackSourceBlockCount?: number;
  },
): Promise<MaterialNormalizationResult> {
  const blocks = await repository.findContentBlocksByVersion(params.version.id);
  return buildExistingNormalizationResult({ ...params, blocks });
}

/** Checks whether a material version already contains normalized fragments. */
export async function isVersionNormalized(
  repository: NormalizationRepository,
  version: LoadedVersionSummary,
): Promise<boolean> {
  if (isVersionMarkedNormalized(version)) {
    return true;
  }
  if (version.status !== MaterialVersionStatus.READY) {
    return false;
  }
  const sampleBlocks = await repository.findFirstContentBlockByVersion(
    version.id,
  );
  const first = sampleBlocks[0];
  if (!first) {
    return false;
  }
  return asRecord(first.sourceLocator).normalized === true;
}

/** Resolves the source material version to normalize or returns an already-normalized one. */
export async function resolveNormalizationSourceVersion(
  repository: NormalizationRepository,
  material: LoadedMaterialRecord,
  input: NormalizeMaterialVersionInput,
): Promise<{ version: LoadedVersionSummary; alreadyNormalized: boolean }> {
  if (input.sourceVersionId !== undefined) {
    const trimmedId = input.sourceVersionId.trim();
    if (!isUuid(trimmedId)) {
      throw new NotFoundException({
        code: SyncnotesErrorCode.SOURCE_VERSION_NOT_FOUND,
        message: SyncnotesErrorMessage.SOURCE_VERSION_NOT_FOUND,
      });
    }
    const matched = material.versions.find(
      (version) => version.id === trimmedId,
    );
    if (!matched) {
      throw new NotFoundException({
        code: SyncnotesErrorCode.SOURCE_VERSION_NOT_FOUND,
        message: SyncnotesErrorMessage.SOURCE_VERSION_NOT_FOUND,
      });
    }
    const alreadyNormalized = await isVersionNormalized(repository, matched);
    return { version: matched, alreadyNormalized };
  }

  if (input.sourceVersionNumber !== undefined) {
    const isValidVersionNumber =
      Number.isInteger(input.sourceVersionNumber) &&
      input.sourceVersionNumber > 0;
    if (!isValidVersionNumber) {
      throw new NotFoundException({
        code: SyncnotesErrorCode.SOURCE_VERSION_NOT_FOUND,
        message: SyncnotesErrorMessage.SOURCE_VERSION_NOT_FOUND,
      });
    }
    const matched = material.versions.find(
      (version) => version.versionNumber === input.sourceVersionNumber,
    );
    if (!matched) {
      throw new NotFoundException({
        code: SyncnotesErrorCode.SOURCE_VERSION_NOT_FOUND,
        message: SyncnotesErrorMessage.SOURCE_VERSION_NOT_FOUND,
      });
    }
    const alreadyNormalized = await isVersionNormalized(repository, matched);
    return { version: matched, alreadyNormalized };
  }

  for (const version of material.versions) {
    if (!(await isVersionNormalized(repository, version))) {
      return { version, alreadyNormalized: false };
    }
  }

  if (!input.forceNewVersion && material.versions.length > 0) {
    return { version: material.versions[0]!, alreadyNormalized: true };
  }

  throw new UnprocessableEntityException({
    code: SyncnotesErrorCode.SOURCE_VERSION_NOT_FOUND,
    message: SyncnotesErrorMessage.NO_EXTRACTED_VERSION_AVAILABLE,
  });
}
