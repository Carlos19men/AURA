import { UnprocessableEntityException } from '@nestjs/common';
import {
  MaterialPurgePolicyDto,
  MaterialRetirementAffectedResourcesDto,
  RetireMaterialQueryDto,
  SYNCNOTES_RETIREMENT_PURGE_POLICY_MODE,
  SYNCNOTES_RETIREMENT_PURGE_POLICY_STATUS,
} from './dto/retire-material.dto.js';

export const MAX_RETIREMENT_CONFIRMATION_ID_LENGTH = 128;
export const MAX_RETIREMENT_IDEMPOTENCY_KEY_LENGTH = 128;

export const RETIREMENT_PURGE_POLICY_SUMMARY =
  'Logical retirement applied immediately (status REVOKED). Physical purge of internal records and external originals is not performed by this endpoint and remains pending platform custody and retention policy.';

export const RETIREMENT_DERIVED_PRODUCTS_NOTE =
  'Derived study products (guides/transcriptions) are not enabled in this phase; any future derived product referencing this material must remain blocked while status is REVOKED.';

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
  const idempotencyKey = parseOptionalIdempotencyKey(
    params.idempotencyKeyHeader,
  );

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
        code: 'CONFIRMATION_REQUIRED',
        message: 'Explicit retirement confirmation must be a single true value',
      });
    }

    const isExplicitTrue =
      rawConfirm === true ||
      (typeof rawConfirm === 'string' &&
        rawConfirm.trim().toLowerCase() === 'true');

    if (!isExplicitTrue) {
      throw new UnprocessableEntityException({
        code: 'CONFIRMATION_REQUIRED',
        message:
          'Explicit retirement confirmation is required (confirm must be true when provided)',
      });
    }
  }

  if (rawConfirmationHeader === undefined) {
    throw new UnprocessableEntityException({
      code: 'CONFIRMATION_REQUIRED',
      message:
        'Explicit retirement confirmation header X-Confirmation-Id is required',
    });
  }

  if (typeof rawConfirmationHeader !== 'string') {
    throw new UnprocessableEntityException({
      code: 'INVALID_CONFIRMATION_ID',
      message: 'X-Confirmation-Id header must be a single non-empty string',
    });
  }

  const trimmed = rawConfirmationHeader.trim();
  if (trimmed.length === 0) {
    throw new UnprocessableEntityException({
      code: 'CONFIRMATION_REQUIRED',
      message:
        'Explicit retirement confirmation header X-Confirmation-Id must not be empty',
    });
  }

  if (
    trimmed.length > MAX_RETIREMENT_CONFIRMATION_ID_LENGTH ||
    hasControlCharacters(trimmed)
  ) {
    throw new UnprocessableEntityException({
      code: 'INVALID_CONFIRMATION_ID',
      message: `X-Confirmation-Id must be between 1 and ${MAX_RETIREMENT_CONFIRMATION_ID_LENGTH} printable characters`,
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
      code: 'EXPECTED_VERSION_REQUIRED',
      message:
        'expectedVersion query parameter is required and must be a positive integer',
    });
  }

  let parsed: number;
  if (typeof rawExpectedVersion === 'number') {
    parsed = rawExpectedVersion;
  } else if (typeof rawExpectedVersion === 'string') {
    const trimmed = rawExpectedVersion.trim();
    if (!/^\d+$/.test(trimmed)) {
      throw new UnprocessableEntityException({
        code: 'INVALID_EXPECTED_VERSION',
        message: 'expectedVersion must be a positive integer',
      });
    }
    parsed = Number(trimmed);
  } else {
    throw new UnprocessableEntityException({
      code: 'INVALID_EXPECTED_VERSION',
      message: 'expectedVersion must be a positive integer',
    });
  }

  if (!Number.isSafeInteger(parsed) || parsed < 1) {
    throw new UnprocessableEntityException({
      code: 'INVALID_EXPECTED_VERSION',
      message: 'expectedVersion must be a positive integer (>= 1)',
    });
  }

  return parsed;
}

function parseOptionalIdempotencyKey(
  rawHeader: string | string[] | undefined,
): string | null {
  if (rawHeader === undefined) {
    return null;
  }

  if (typeof rawHeader !== 'string') {
    throw new UnprocessableEntityException({
      code: 'INVALID_IDEMPOTENCY_KEY',
      message: 'Idempotency-Key must be a single non-empty string up to 128 characters',
    });
  }

  const trimmed = rawHeader.trim();
  if (
    trimmed.length === 0 ||
    trimmed.length > MAX_RETIREMENT_IDEMPOTENCY_KEY_LENGTH ||
    hasControlCharacters(trimmed)
  ) {
    throw new UnprocessableEntityException({
      code: 'INVALID_IDEMPOTENCY_KEY',
      message: `Idempotency-Key must be a non-empty string up to ${MAX_RETIREMENT_IDEMPOTENCY_KEY_LENGTH} printable characters`,
    });
  }

  return trimmed;
}

function hasControlCharacters(value: string): boolean {
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code < 0x20 || code === 0x7f) {
      return true;
    }
  }
  return false;
}
