import { UnprocessableEntityException } from '@nestjs/common';
import {
  ContentBlockType,
  MaterialVersionStatus,
  Prisma,
  SourceType,
} from '@prisma/client';
import {
  MaterialContentBlockDto,
  MaterialContentQueryDto,
  MaterialSourceDetailDto,
  MaterialVersionSummaryDto,
} from '../presentation/dto/material-content.dto.js';
import {
  SYNCNOTES_BASE_PATH,
  SyncnotesErrorCode,
  SyncnotesErrorMessage,
  SyncnotesErrorMessageBuilder,
  SyncnotesFieldBounds,
  SyncnotesNormalizedKind,
  SyncnotesVersionStatusValue,
} from '../syncnotes.constants.js';
import { PRISMA_VERSION_STATUS_TO_DTO } from './material-list.utils.js';

const MAX_VERSION_ID_LENGTH = SyncnotesFieldBounds.MAX_ID_LENGTH;

export interface ParsedMaterialContentVersionQuery {
  versionId?: string;
  versionNumber?: number;
}

export interface MaterialSourceRecordLike {
  id: string;
  sourceType: SourceType;
  reference: string | null;
  label: string | null;
  metadata: Prisma.JsonValue | null;
  createdAt: Date;
}

export interface MaterialVersionRecordLike {
  id: string;
  materialId: string;
  versionNumber: number;
  status: MaterialVersionStatus;
  checksum: string | null;
  createdAt: Date;
  _count?: {
    blocks?: number;
  };
}

export interface ContentBlockRecordLike {
  id: string;
  versionId: string;
  ordinal: number;
  blockType: ContentBlockType;
  text: string;
  embedding?: number[];
  sourceLocator: Prisma.JsonValue;
  createdAt: Date;
}

export function buildMaterialContentUrl(
  materialId: string,
  versionNumber?: number,
): string {
  const base = `/${SYNCNOTES_BASE_PATH}/materials/${materialId}/content`;
  if (
    versionNumber !== undefined &&
    Number.isInteger(versionNumber) &&
    versionNumber > 0
  ) {
    return `${base}?versionNumber=${versionNumber}`;
  }
  return base;
}

export function parseMaterialContentVersionQuery(
  raw?: MaterialContentQueryDto,
): ParsedMaterialContentVersionQuery {
  const input = (raw ?? {}) as Record<string, unknown>;
  const rawVersionId = input.versionId;
  const rawVersionNumber = input.versionNumber;

  let versionId: string | undefined;
  if (rawVersionId !== undefined) {
    if (typeof rawVersionId !== 'string') {
      throw createInvalidVersionSelectorException(
        SyncnotesErrorMessage.VERSION_ID_NOT_STRING,
      );
    }
    const trimmed = rawVersionId.trim();
    if (trimmed.length === 0 || trimmed.length > MAX_VERSION_ID_LENGTH) {
      throw createInvalidVersionSelectorException(
        SyncnotesErrorMessageBuilder.versionIdLength(MAX_VERSION_ID_LENGTH),
      );
    }
    versionId = trimmed;
  }

  let versionNumber: number | undefined;
  if (rawVersionNumber !== undefined) {
    let parsed: number;
    if (typeof rawVersionNumber === 'number') {
      parsed = rawVersionNumber;
    } else if (typeof rawVersionNumber === 'string') {
      const trimmed = rawVersionNumber.trim();
      if (!/^\d+$/.test(trimmed)) {
        throw createInvalidVersionSelectorException(
          SyncnotesErrorMessage.VERSION_NUMBER_INVALID,
        );
      }
      parsed = Number(trimmed);
    } else {
      throw createInvalidVersionSelectorException(
        SyncnotesErrorMessage.VERSION_NUMBER_INVALID,
      );
    }

    if (!Number.isSafeInteger(parsed) || parsed < 1) {
      throw createInvalidVersionSelectorException(
        SyncnotesErrorMessage.VERSION_NUMBER_INVALID,
      );
    }
    versionNumber = parsed;
  }

  if (versionId !== undefined && versionNumber !== undefined) {
    throw createInvalidVersionSelectorException(
      SyncnotesErrorMessage.VERSION_SELECTOR_MUTUALLY_EXCLUSIVE,
    );
  }

  return { versionId, versionNumber };
}

export function buildMaterialSourceDetail(
  source: MaterialSourceRecordLike,
): MaterialSourceDetailDto {
  const metadata = asPlainRecord(source.metadata);

  const fileName =
    metadata && typeof metadata.fileName === 'string'
      ? metadata.fileName
      : null;
  const fileSize =
    metadata &&
    typeof metadata.fileSize === 'number' &&
    Number.isFinite(metadata.fileSize)
      ? metadata.fileSize
      : null;
  const purpose =
    metadata && typeof metadata.purpose === 'string' ? metadata.purpose : null;
  const mediaType =
    metadata && typeof metadata.mediaType === 'string'
      ? metadata.mediaType
      : null;
  const extension =
    metadata && typeof metadata.extension === 'string'
      ? metadata.extension
      : null;
  const declaredMetadata = metadata
    ? asPlainRecord(metadata.declaredMetadata)
    : null;
  const format =
    source.label ??
    (metadata && typeof metadata.format === 'string' ? metadata.format : null);

  return {
    sourceId: source.id,
    sourceType: source.sourceType,
    documentId: source.reference ?? null,
    format,
    fileName,
    fileSize,
    purpose,
    mediaType,
    extension,
    declaredMetadata: declaredMetadata ? cloneJsonRecord(declaredMetadata) : null,
    createdAt: source.createdAt.toISOString(),
  };
}

export function buildMaterialVersionSummary(
  version: MaterialVersionRecordLike,
  blockCountOverride?: number,
): MaterialVersionSummaryDto {
  const blockCount =
    blockCountOverride !== undefined
      ? blockCountOverride
      : typeof version._count?.blocks === 'number'
        ? version._count.blocks
        : 0;

  return {
    versionId: version.id,
    materialId: version.materialId,
    versionNumber: version.versionNumber,
    status: PRISMA_VERSION_STATUS_TO_DTO[version.status],
    checksum: version.checksum ?? null,
    blockCount,
    contentUrl: buildMaterialContentUrl(
      version.materialId,
      version.versionNumber,
    ),
    createdAt: version.createdAt.toISOString(),
  };
}

/**
 * Selects the current consultable version from a descending-sorted version
 * list: prefers the latest `ready` version and falls back to the latest
 * registered version when none is ready yet.
 */
export function selectCurrentVersion(
  availableVersions: readonly MaterialVersionSummaryDto[],
): MaterialVersionSummaryDto | null {
  if (availableVersions.length === 0) {
    return null;
  }

  const ordered = [...availableVersions].sort(
    (a, b) => b.versionNumber - a.versionNumber,
  );
  const latestReady = ordered.find(
    (version) => version.status === SyncnotesVersionStatusValue.READY,
  );
  return latestReady ?? ordered[0] ?? null;
}

export function buildMaterialContentBlock(
  block: ContentBlockRecordLike,
  context: {
    materialId: string;
    versionId: string;
    versionNumber: number;
    primarySource: MaterialSourceDetailDto | null;
  },
): MaterialContentBlockDto {
  const rawLocator = preserveSourceLocator(block.sourceLocator);
  const locatorRecord = asPlainRecord(block.sourceLocator);

  const kind = resolveBlockKind(locatorRecord?.kind, block.blockType);
  const language =
    locatorRecord &&
    typeof locatorRecord.language === 'string' &&
    locatorRecord.language.trim().length > 0
      ? locatorRecord.language.trim()
      : null;
  const level =
    locatorRecord &&
    typeof locatorRecord.level === 'number' &&
    Number.isInteger(locatorRecord.level) &&
    locatorRecord.level >= SyncnotesFieldBounds.MIN_HEADING_LEVEL &&
    locatorRecord.level <= SyncnotesFieldBounds.MAX_HEADING_LEVEL
      ? locatorRecord.level
      : null;

  const locator = deriveCanonicalLocator(block.sourceLocator);
  const documentId =
    locatorRecord &&
    typeof locatorRecord.documentId === 'string' &&
    locatorRecord.documentId.trim().length > 0
      ? locatorRecord.documentId.trim()
      : (context.primarySource?.documentId ?? null);

  return {
    blockId: block.id,
    materialId: context.materialId,
    versionId: context.versionId,
    versionNumber: context.versionNumber,
    ordinal: block.ordinal,
    blockType: block.blockType,
    kind,
    text: block.text,
    language,
    level,
    locator,
    sourceLocator: rawLocator,
    sourceId: context.primarySource?.sourceId ?? null,
    documentId,
    createdAt: block.createdAt.toISOString(),
  };
}

export function deriveCanonicalLocator(
  sourceLocator: Prisma.JsonValue,
): string | null {
  if (typeof sourceLocator === 'string') {
    const trimmed = sourceLocator.trim();
    return trimmed.length > 0 ? trimmed : null;
  }

  const record = asPlainRecord(sourceLocator);
  if (!record) {
    return null;
  }

  if (
    typeof record.localizer === 'string' &&
    record.localizer.trim().length > 0
  ) {
    return record.localizer.trim();
  }

  if (typeof record.locator === 'string' && record.locator.trim().length > 0) {
    return record.locator.trim();
  }

  if (
    typeof record.sheetRange === 'string' &&
    record.sheetRange.trim().length > 0
  ) {
    return `sheet:${record.sheetRange.trim()}`;
  }

  if (
    typeof record.sheetName === 'string' &&
    record.sheetName.trim().length > 0
  ) {
    const sheet = record.sheetName.trim();
    if (typeof record.range === 'string' && record.range.trim().length > 0) {
      return `sheet:${sheet}!${record.range.trim()}`;
    }
    if (typeof record.cell === 'string' && record.cell.trim().length > 0) {
      return `sheet:${sheet}!${record.cell.trim()}`;
    }
    if (typeof record.row === 'number' && Number.isInteger(record.row)) {
      return `sheet:${sheet}#row:${record.row}`;
    }
    return `sheet:${sheet}`;
  }

  if (typeof record.page === 'number' && Number.isInteger(record.page)) {
    if (
      typeof record.blockIndexOnPage === 'number' &&
      Number.isInteger(record.blockIndexOnPage)
    ) {
      return `page:${record.page}#block:${record.blockIndexOnPage}`;
    }
    return `page:${record.page}`;
  }

  return null;
}

function preserveSourceLocator(
  value: Prisma.JsonValue,
): Record<string, unknown> | string | null {
  if (value === null || value === undefined) {
    return null;
  }
  if (typeof value === 'string') {
    return value;
  }
  const record = asPlainRecord(value);
  if (record) {
    return cloneJsonRecord(record);
  }
  return { value };
}

function resolveBlockKind(
  rawKind: unknown,
  blockType: ContentBlockType,
): string {
  if (typeof rawKind === 'string' && rawKind.trim().length > 0) {
    return rawKind.trim();
  }
  switch (blockType) {
    case ContentBlockType.CODE:
      return SyncnotesNormalizedKind.CODE;
    case ContentBlockType.FORMULA:
      return SyncnotesNormalizedKind.MATH;
    case ContentBlockType.TABLE:
      return SyncnotesNormalizedKind.TABLE;
    default:
      return SyncnotesNormalizedKind.PARAGRAPH;
  }
}

function asPlainRecord(value: unknown): Record<string, unknown> | null {
  if (typeof value === 'object' && value !== null && !Array.isArray(value)) {
    return value as Record<string, unknown>;
  }
  return null;
}

function cloneJsonRecord(
  record: Record<string, unknown>,
): Record<string, unknown> {
  return JSON.parse(JSON.stringify(record)) as Record<string, unknown>;
}

function createInvalidVersionSelectorException(
  message: string,
): UnprocessableEntityException {
  return new UnprocessableEntityException({
    code: SyncnotesErrorCode.INVALID_VERSION_SELECTOR,
    message,
  });
}
