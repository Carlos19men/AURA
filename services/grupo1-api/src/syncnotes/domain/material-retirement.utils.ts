import { UnprocessableEntityException } from '@nestjs/common';
import {
  MaterialPurgePolicyDto,
  MaterialRetirementAffectedResourcesDto,
  RetireMaterialQueryDto,
  SYNCNOTES_RETIREMENT_PURGE_POLICY_MODE,
  SYNCNOTES_RETIREMENT_PURGE_POLICY_STATUS,
} from '../presentation/dto/retire-material.dto.js';
import {
  SyncnotesErrorCode,
  SyncnotesErrorMessage,
  SyncnotesErrorMessageBuilder,
  SyncnotesProblemDefaults,
  SyncnotesRetirementLimits,
  SyncnotesRetirementText,
} from '../syncnotes.constants.js';
import { parseWriteIdempotencyKey } from './syncnotes-idempotency.utils.js';

export const MAX_RETIREMENT_CONFIRMATION_ID_LENGTH =
  SyncnotesRetirementLimits.MAX_CONFIRMATION_ID_LENGTH;
export const MAX_RETIREMENT_IDEMPOTENCY_KEY_LENGTH =
  SyncnotesRetirementLimits.MAX_IDEMPOTENCY_KEY_LENGTH;

export const RETIREMENT_PURGE_POLICY_SUMMARY =
  SyncnotesRetirementText.PURGE_POLICY_SUMMARY;

export const RETIREMENT_DERIVED_PRODUCTS_NOTE =
  SyncnotesRetirementText.DERIVED_PRODUCTS_NOTE;

export interface ValidatedRetireMaterialInput {
  expectedVersion: number;
  confirmationId: string;
  idempotencyKey: string | null;
}

export function validateRetireMaterialInput(params: {
  query?: RetireMaterialQueryDto;
  confirmationIdHeader?: string | string[];
  idempotencyKeyHeader?: string | string[];
}): ValidatedRetireMaterialInput {
  const confirmationId = parseExplicitConfirmation(
    params.confirmationIdHeader,
    params.query,
  );
  const expectedVersion = parseExpectedVersion(params.query);
  const idempotencyKey = parseWriteIdempotencyKey(params.idempotencyKeyHeader);

  return {
    expectedVersion,
    confirmationId,
    idempotencyKey,
  };
}

export function resolveMaterialConcurrencyVersion(
  versions: ReadonlyArray<{ versionNumber: number }>,
): number {
  let latest = 0;
  for (const version of versions) {
    if (
      Number.isSafeInteger(version.versionNumber) &&
      version.versionNumber > latest
    ) {
      latest = version.versionNumber;
    }
  }

  return latest >= 1 ? latest : 1;
}

export function buildMaterialPurgePolicy(
  retentionUntil: Date | null,
): MaterialPurgePolicyDto {
  return {
    mode: SYNCNOTES_RETIREMENT_PURGE_POLICY_MODE,
    status: SYNCNOTES_RETIREMENT_PURGE_POLICY_STATUS,
    physicalPurgePerformed: false,
    externalOriginalsDeleted: false,
    retentionUntil: retentionUntil ? retentionUntil.toISOString() : null,
    summary: RETIREMENT_PURGE_POLICY_SUMMARY,
  };
}

export function buildRetirementAffectedResources(params: {
  versionsBlocked: number;
  contentBlocksBlocked: number;
  viewerPermissionsBlocked: number;
  operationsBlocked: number;
  sourceReferences: ReadonlyArray<string | null | undefined>;
}): MaterialRetirementAffectedResourcesDto {
  const externalSourceDocumentIds: string[] = [];
  const seen = new Set<string>();

  for (const reference of params.sourceReferences) {
    if (typeof reference !== 'string') {
      continue;
    }
    const trimmed = reference.trim();
    if (trimmed.length === 0 || seen.has(trimmed)) {
      continue;
    }
    seen.add(trimmed);
    externalSourceDocumentIds.push(trimmed);
  }

  return {
    versionsBlocked: Math.max(0, params.versionsBlocked),
    contentBlocksBlocked: Math.max(0, params.contentBlocksBlocked),
    viewerPermissionsBlocked: Math.max(0, params.viewerPermissionsBlocked),
    operationsBlocked: Math.max(0, params.operationsBlocked),
    externalSourceDocumentIds,
    derivedProductsNote: RETIREMENT_DERIVED_PRODUCTS_NOTE,
  };
}

function parseExplicitConfirmation(
  rawConfirmationHeader: string | string[] | undefined,
  query?: RetireMaterialQueryDto,
): string {
  const rawQuery = (query ?? {}) as unknown as Record<string, unknown>;
  const rawConfirm = rawQuery.confirm;

  if (rawConfirm !== undefined) {
    if (Array.isArray(rawConfirm)) {
      throw new UnprocessableEntityException({
        code: SyncnotesErrorCode.CONFIRMATION_REQUIRED,
        message: SyncnotesErrorMessage.CONFIRMATION_SINGLE_TRUE,
      });
    }

    const isExplicitTrue =
      rawConfirm === true ||
      (typeof rawConfirm === 'string' &&
        rawConfirm.trim().toLowerCase() === 'true');

    if (!isExplicitTrue) {
      throw new UnprocessableEntityException({
        code: SyncnotesErrorCode.CONFIRMATION_REQUIRED,
        message: SyncnotesErrorMessage.CONFIRMATION_MUST_BE_TRUE,
      });
    }
  }

  if (rawConfirmationHeader === undefined) {
    throw new UnprocessableEntityException({
      code: SyncnotesErrorCode.CONFIRMATION_REQUIRED,
      message: SyncnotesErrorMessage.CONFIRMATION_HEADER_REQUIRED,
    });
  }

  if (typeof rawConfirmationHeader !== 'string') {
    throw new UnprocessableEntityException({
      code: SyncnotesErrorCode.INVALID_CONFIRMATION_ID,
      message: SyncnotesErrorMessage.CONFIRMATION_ID_NOT_STRING,
    });
  }

  const trimmed = rawConfirmationHeader.trim();
  if (trimmed.length === 0) {
    throw new UnprocessableEntityException({
      code: SyncnotesErrorCode.CONFIRMATION_REQUIRED,
      message: SyncnotesErrorMessage.CONFIRMATION_HEADER_EMPTY,
    });
  }

  if (
    trimmed.length > MAX_RETIREMENT_CONFIRMATION_ID_LENGTH ||
    hasControlCharacters(trimmed)
  ) {
    throw new UnprocessableEntityException({
      code: SyncnotesErrorCode.INVALID_CONFIRMATION_ID,
      message: SyncnotesErrorMessageBuilder.confirmationIdLength(
        MAX_RETIREMENT_CONFIRMATION_ID_LENGTH,
      ),
    });
  }

  return trimmed;
}

function parseExpectedVersion(query?: RetireMaterialQueryDto): number {
  const rawQuery = (query ?? {}) as unknown as Record<string, unknown>;
  const rawExpectedVersion = rawQuery.expectedVersion;

  if (
    rawExpectedVersion === undefined ||
    rawExpectedVersion === null ||
    (typeof rawExpectedVersion === 'string' &&
      rawExpectedVersion.trim().length === 0)
  ) {
    throw new UnprocessableEntityException({
      code: SyncnotesErrorCode.EXPECTED_VERSION_REQUIRED,
      message: SyncnotesErrorMessage.EXPECTED_VERSION_REQUIRED,
    });
  }

  let parsed: number;
  if (typeof rawExpectedVersion === 'number') {
    parsed = rawExpectedVersion;
  } else if (typeof rawExpectedVersion === 'string') {
    const trimmed = rawExpectedVersion.trim();
    if (!/^\d+$/.test(trimmed)) {
      throw new UnprocessableEntityException({
        code: SyncnotesErrorCode.INVALID_EXPECTED_VERSION,
        message: SyncnotesErrorMessage.EXPECTED_VERSION_INVALID,
      });
    }
    parsed = Number(trimmed);
  } else {
    throw new UnprocessableEntityException({
      code: SyncnotesErrorCode.INVALID_EXPECTED_VERSION,
      message: SyncnotesErrorMessage.EXPECTED_VERSION_INVALID,
    });
  }

  if (!Number.isSafeInteger(parsed) || parsed < 1) {
    throw new UnprocessableEntityException({
      code: SyncnotesErrorCode.INVALID_EXPECTED_VERSION,
      message: SyncnotesErrorMessage.EXPECTED_VERSION_MIN,
    });
  }

  return parsed;
}

function hasControlCharacters(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (
      code < SyncnotesProblemDefaults.CONTROL_CHAR_MAX ||
      code === SyncnotesProblemDefaults.DEL_CHAR_CODE
    ) {
      return true;
    }
  }
  return false;
}
