import { createHash } from 'node:crypto';
import {
  ForbiddenException,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { UUID_V1_TO_V5_PATTERN } from '../../../common/constants/http.constants.js';
import {
  MAX_ERROR_MESSAGE_LENGTH,
  SYNCNOTES_CHECKSUM_ALGORITHM,
  SyncnotesErrorCode,
  SyncnotesErrorMessage,
} from '../../syncnotes.constants.js';

/** Raw persisted source record shape shared by PDF and XLSX extraction. */
export interface PersistedMaterialSourceRecord {
  reference: string | null;
  label: string | null;
  metadata: Prisma.JsonValue | null;
}

/** Validated base source fields before format-specific checks. */
export interface BaseValidatedSource {
  documentId: string;
  metadata: Record<string, unknown>;
}

/**
 * Checks whether an unknown value is a non-null, non-array plain object.
 */
export function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Checks whether a string matches the UUID v1-v5 pattern.
 */
export function isUuid(value: string): boolean {
  return UUID_V1_TO_V5_PATTERN.test(value);
}

/**
 * Normalizes and validates a material identifier, throwing NotFoundException when invalid.
 */
export function assertValidMaterialId(materialId: string | undefined): string {
  const normalized = materialId?.trim();
  if (!normalized || !isUuid(normalized)) {
    throw new NotFoundException({
      code: SyncnotesErrorCode.MATERIAL_NOT_FOUND,
      message: SyncnotesErrorMessage.MATERIAL_NOT_FOUND,
    });
  }
  return normalized;
}

/**
 * Verifies that an optional requester ownerId matches the material owner id or externalId.
 */
export function assertMaterialOwnership(
  owner: { id: string; externalId: string },
  ownerId: string | undefined,
): void {
  if (ownerId === undefined) {
    return;
  }
  const normalizedOwner = ownerId.trim();
  const matchesOwner =
    normalizedOwner.length > 0 &&
    (owner.id === normalizedOwner || owner.externalId === normalizedOwner);

  if (!matchesOwner) {
    throw new ForbiddenException({
      code: SyncnotesErrorCode.MATERIAL_NOT_AUTHORIZED,
      message: SyncnotesErrorMessage.MATERIAL_NOT_OWNED,
    });
  }
}

/**
 * Computes a hex SHA-256 checksum for a buffer, or returns null when absent.
 */
export function computeSha256Checksum(buffer: Buffer | null): string | null {
  if (!buffer) {
    return null;
  }
  return createHash(SYNCNOTES_CHECKSUM_ALGORITHM).update(buffer).digest('hex');
}

/**
 * Converts a Buffer or Uint8Array into a Buffer without copying an existing Buffer.
 */
export function toBuffer(content: Buffer | Uint8Array): Buffer {
  return Buffer.isBuffer(content) ? content : Buffer.from(content);
}

/**
 * Trims and truncates an extraction error message, falling back when blank.
 */
export function sanitizeExtractionErrorMessage(
  message: string,
  fallback: string,
): string {
  const normalized = message.trim();
  if (normalized.length === 0) {
    return fallback;
  }
  return normalized.slice(0, MAX_ERROR_MESSAGE_LENGTH);
}

/**
 * Serializes a source locator object into a Prisma-compatible InputJsonValue.
 */
export function toInputJson(value: unknown): Prisma.InputJsonValue {
  return JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
}

/**
 * Validates common persisted source fields required before format-specific checks.
 */
export function extractBaseSourceFields(
  source: PersistedMaterialSourceRecord | undefined,
): BaseValidatedSource {
  if (!source) {
    throw new UnprocessableEntityException({
      code: SyncnotesErrorCode.INVALID_IMPORT_SOURCE,
      message: SyncnotesErrorMessage.INVALID_IMPORT_SOURCE_MISSING,
    });
  }

  const documentId = source.reference?.trim();
  if (!documentId) {
    throw new UnprocessableEntityException({
      code: SyncnotesErrorCode.INVALID_IMPORT_SOURCE,
      message: SyncnotesErrorMessage.INVALID_IMPORT_SOURCE_REF_MISSING,
    });
  }

  if (!isPlainObject(source.metadata)) {
    throw new UnprocessableEntityException({
      code: SyncnotesErrorCode.INVALID_IMPORT_METADATA,
      message: SyncnotesErrorMessage.INVALID_IMPORT_METADATA,
    });
  }

  return {
    documentId,
    metadata: source.metadata,
  };
}

/**
 * Rejects sources marked as corrupted, encrypted, or password-protected in metadata.
 */
export function assertNotCorruptedOrProtected(
  declaredMetadata: Record<string, unknown> | null,
): void {
  if (declaredMetadata?.corrupted === true) {
    throw new UnprocessableEntityException({
      code: SyncnotesErrorCode.CORRUPTED_DOCUMENT,
      message: SyncnotesErrorMessage.CORRUPTED_DOCUMENT,
    });
  }

  if (
    declaredMetadata?.encrypted === true ||
    declaredMetadata?.passwordProtected === true
  ) {
    throw new UnprocessableEntityException({
      code: SyncnotesErrorCode.DOCUMENT_PROTECTED,
      message: SyncnotesErrorMessage.DOCUMENT_PROTECTED,
    });
  }
}
