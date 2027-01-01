import { ForbiddenException } from '@nestjs/common';
import { MaterialStatus, OperationStatus, Prisma } from '@prisma/client';
import {
  SyncnotesAccessRole,
  SyncnotesErrorCode,
  SyncnotesErrorMessage,
  SyncnotesOperationStatusValue,
  SyncnotesResultRefKind,
} from '../../syncnotes.constants.js';
import type { ConsultationRequestDto } from '../../presentation/dto/consultation.dto.js';
import type {
  MaterialListItemDto,
  MaterialSourceSummaryDto,
} from '../../presentation/dto/list-materials.dto.js';
import type {
  MaterialContentResponseDto,
  MaterialDetailResponseDto,
} from '../../presentation/dto/material-content.dto.js';
import type {
  OperationStatusDto,
  SyncnotesOperationStatus,
} from '../../presentation/dto/operation-status.dto.js';
import {
  buildMaterialUrl,
  buildOperationStatusUrl,
} from '../../infrastructure/import-worker.service.js';
import type { MaterialAccessService } from '../material-access.service.js';
import type { SyncnotesActorIdentityInput } from '../../domain/material-access.types.js';
import {
  buildMaterialContentBlock,
  buildMaterialContentUrl,
  buildMaterialSourceDetail,
  buildMaterialVersionSummary,
  selectCurrentVersion,
} from '../../domain/material-content.utils.js';
import { PRISMA_VERSION_STATUS_TO_DTO } from '../../domain/material-list.utils.js';
import type { SyncnotesRepository } from '../../infrastructure/persistence/syncnotes.repository.js';

const OPERATION_STATUS_MAP: Record<OperationStatus, SyncnotesOperationStatus> =
  {
    [OperationStatus.QUEUED]: SyncnotesOperationStatusValue.QUEUED,
    [OperationStatus.PROCESSING]: SyncnotesOperationStatusValue.PROCESSING,
    [OperationStatus.SUCCEEDED]: SyncnotesOperationStatusValue.SUCCEEDED,
    [OperationStatus.FAILED]: SyncnotesOperationStatusValue.FAILED,
  };

type MaterialPageRow = Awaited<
  ReturnType<SyncnotesRepository['findMaterialsPage']>
>[number];

type SourceDetailRow = Awaited<
  ReturnType<SyncnotesRepository['findSourcesByMaterial']>
>[number];

type VersionSummaryRow = Awaited<
  ReturnType<SyncnotesRepository['findVersionsWithBlockCounts']>
>[number];

type AuthorizedMaterialRead = Awaited<
  ReturnType<MaterialAccessService['authorizeMaterialRead']>
>;

type AuthorizedBlocksRead = Awaited<
  ReturnType<MaterialAccessService['authorizeContentBlocksRead']>
>;

type AuthorizedOperation = Awaited<
  ReturnType<MaterialAccessService['authorizeOperationRead']>
>['operation'];

/** Resolves the actor identity input from query parameters and requester. */
export function resolveQueryActorInput(
  query: unknown,
  requester?: string | SyncnotesActorIdentityInput,
): SyncnotesActorIdentityInput {
  const rawOwnerId = (query as Record<string, unknown> | undefined)?.ownerId;
  if (Array.isArray(rawOwnerId)) {
    throw new ForbiddenException({
      code: SyncnotesErrorCode.MATERIAL_NOT_AUTHORIZED,
      message: SyncnotesErrorMessage.CONFLICTING_ACTOR_IDENTIFIERS,
    });
  }

  if (typeof requester === 'string') {
    return { actorId: requester };
  }
  if (requester !== undefined) {
    return requester;
  }
  if (typeof rawOwnerId === 'string') {
    return { queryActorId: rawOwnerId };
  }
  return {};
}

/** Resolves the actor identity input for extractive consultation requests. */
export function resolveConsultActorInput(
  dto?: ConsultationRequestDto,
  requester?: string | SyncnotesActorIdentityInput,
): SyncnotesActorIdentityInput {
  const bodyRecord =
    typeof dto === 'object' && dto !== null && !Array.isArray(dto)
      ? (dto as unknown as Record<string, unknown>)
      : undefined;
  const rawBodyOwnerId = bodyRecord?.ownerId;

  if (typeof requester === 'string') {
    return { actorId: requester };
  }
  if (requester !== undefined) {
    return requester;
  }
  if (typeof rawBodyOwnerId === 'string') {
    return { ownerId: rawBodyOwnerId };
  }
  return {};
}

/** Maps a persisted study material row into a list item DTO. */
export function mapMaterialListItem(
  row: MaterialPageRow,
  actorOwnerId: string,
): MaterialListItemDto {
  const primarySource = row.sources[0] ?? null;
  const latestVersion = row.versions[0] ?? null;
  const sourceSummary = primarySource
    ? buildMaterialSourceSummary(primarySource)
    : null;

  return {
    materialId: row.id,
    ownerId: row.ownerId,
    ownerExternalId: row.owner.externalId,
    contributorName: row.owner.displayName ?? null,
    ownedByMe: row.ownerId === actorOwnerId,
    subjectId: row.subjectId,
    periodId: row.periodId,
    nrc: row.nrc ?? null,
    teacherName: row.teacherName ?? null,
    termCut: row.termCut ?? null,
    topic: row.topic ?? null,
    title: row.title,
    visibility: row.visibility,
    status: MaterialStatus.ACTIVE,
    accessRole:
      row.ownerId === actorOwnerId
        ? SyncnotesAccessRole.OWNER
        : SyncnotesAccessRole.VIEWER,
    version: latestVersion ? latestVersion.versionNumber : null,
    versionStatus: latestVersion
      ? PRISMA_VERSION_STATUS_TO_DTO[latestVersion.status]
      : null,
    url: buildMaterialUrl(row.id),
    source: sourceSummary,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

/** Builds a source summary DTO from a study material source record. */
export function buildMaterialSourceSummary(source: {
  id: string;
  sourceType: 'UPLOAD' | 'EXTERNAL_REFERENCE';
  reference: string | null;
  label: string | null;
  metadata: Prisma.JsonValue | null;
}): MaterialSourceSummaryDto {
  const metadata =
    typeof source.metadata === 'object' &&
    source.metadata !== null &&
    !Array.isArray(source.metadata)
      ? (source.metadata as Record<string, unknown>)
      : null;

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

  return {
    sourceId: source.id,
    sourceType: source.sourceType,
    documentId: source.reference ?? null,
    format: source.label ?? null,
    fileName,
    fileSize,
    purpose,
  };
}

/** Builds a material detail response DTO from authorized material data. */
export function buildMaterialDetailResponse(
  authorized: AuthorizedMaterialRead,
  sourceRows: SourceDetailRow[],
  versionRows: VersionSummaryRow[],
): MaterialDetailResponseDto {
  const sources = sourceRows.map((source) => buildMaterialSourceDetail(source));
  const primarySource = sources[0] ?? null;
  const availableVersions = versionRows.map((version) =>
    buildMaterialVersionSummary(version),
  );
  const currentVersion = selectCurrentVersion(availableVersions);

  return {
    materialId: authorized.material.id,
    ownerId: authorized.material.ownerId,
    ownerExternalId: authorized.material.owner.externalId,
    ownerDisplayName: authorized.material.owner.displayName,
    contributorName: authorized.material.owner.displayName ?? null,
    subjectId: authorized.material.subjectId,
    periodId: authorized.material.periodId,
    nrc: authorized.material.nrc ?? null,
    teacherName: authorized.material.teacherName ?? null,
    termCut: authorized.material.termCut ?? null,
    topic: authorized.material.topic ?? null,
    title: authorized.material.title,
    visibility: authorized.material.visibility,
    status: MaterialStatus.ACTIVE,
    accessRole: authorized.accessRole,
    retentionUntil: authorized.material.retentionUntil
      ? authorized.material.retentionUntil.toISOString()
      : null,
    version: currentVersion ? currentVersion.versionNumber : null,
    versionStatus: currentVersion ? currentVersion.status : null,
    currentVersion,
    availableVersions,
    source: primarySource,
    sources,
    url: buildMaterialUrl(authorized.material.id),
    contentUrl: buildMaterialContentUrl(authorized.material.id),
    createdAt: authorized.material.createdAt.toISOString(),
    updatedAt: authorized.material.updatedAt.toISOString(),
  };
}

/** Builds a material content response DTO including hydrated blocks and version metadata. */
export function buildMaterialContentResponse(
  blocksAccess: AuthorizedBlocksRead,
  sourceRows: SourceDetailRow[],
  versionRows: VersionSummaryRow[],
): MaterialContentResponseDto {
  const sources = sourceRows.map((source) => buildMaterialSourceDetail(source));
  const primarySource = sources[0] ?? null;

  const availableVersions = versionRows.map((version) =>
    buildMaterialVersionSummary(
      version,
      version.id === blocksAccess.version.id
        ? blocksAccess.blocks.length
        : undefined,
    ),
  );

  const selectedVersion =
    availableVersions.find(
      (version) => version.versionId === blocksAccess.version.id,
    ) ??
    buildMaterialVersionSummary(
      blocksAccess.version,
      blocksAccess.blocks.length,
    );

  const normalizedAvailableVersions = availableVersions.some(
    (version) => version.versionId === selectedVersion.versionId,
  )
    ? availableVersions
    : [selectedVersion, ...availableVersions].sort(
        (a, b) => b.versionNumber - a.versionNumber,
      );

  const currentVersion = selectCurrentVersion(normalizedAvailableVersions);
  const blocks = blocksAccess.blocks.map((block) =>
    buildMaterialContentBlock(block, {
      materialId: blocksAccess.material.id,
      versionId: blocksAccess.version.id,
      versionNumber: blocksAccess.version.versionNumber,
      primarySource,
    }),
  );

  return {
    materialId: blocksAccess.material.id,
    ownerId: blocksAccess.material.ownerId,
    ownerExternalId: blocksAccess.material.owner.externalId,
    ownerDisplayName: blocksAccess.material.owner.displayName,
    contributorName: blocksAccess.material.owner.displayName ?? null,
    subjectId: blocksAccess.material.subjectId,
    periodId: blocksAccess.material.periodId,
    title: blocksAccess.material.title,
    visibility: blocksAccess.material.visibility,
    status: MaterialStatus.ACTIVE,
    accessRole: blocksAccess.accessRole,
    retentionUntil: blocksAccess.material.retentionUntil
      ? blocksAccess.material.retentionUntil.toISOString()
      : null,
    url: buildMaterialUrl(blocksAccess.material.id),
    contentUrl: buildMaterialContentUrl(blocksAccess.material.id),
    version: selectedVersion,
    currentVersion,
    availableVersions: normalizedAvailableVersions,
    source: primarySource,
    sources,
    blockCount: blocks.length,
    blocks,
    createdAt: blocksAccess.material.createdAt.toISOString(),
    updatedAt: blocksAccess.material.updatedAt.toISOString(),
  };
}

/** Builds an operation status DTO from an authorized processing operation. */
export function buildOperationStatusResponse(
  operation: AuthorizedOperation,
): OperationStatusDto {
  const hasErrorMetadata =
    Boolean(operation.errorCode) || Boolean(operation.errorMessage);
  const status: SyncnotesOperationStatus =
    operation.status === OperationStatus.FAILED || hasErrorMetadata
      ? SyncnotesOperationStatusValue.FAILED
      : OPERATION_STATUS_MAP[operation.status];

  const updatedAt =
    operation.completedAt ?? operation.startedAt ?? operation.createdAt;

  return {
    operationId: operation.id,
    status,
    statusUrl: buildOperationStatusUrl(operation.id),
    materialId: operation.materialId,
    createdAt: operation.createdAt.toISOString(),
    updatedAt: updatedAt.toISOString(),
    startedAt: operation.startedAt ? operation.startedAt.toISOString() : null,
    completedAt: operation.completedAt
      ? operation.completedAt.toISOString()
      : null,
    expiresAt: operation.retentionUntil
      ? operation.retentionUntil.toISOString()
      : null,
    resultRefs:
      status === SyncnotesOperationStatusValue.SUCCEEDED
        ? [
            {
              kind: SyncnotesResultRefKind.MATERIAL,
              resourceId: operation.materialId,
              url: buildMaterialUrl(operation.materialId),
            },
          ]
        : [],
    error:
      status === SyncnotesOperationStatusValue.FAILED
        ? {
            code:
              operation.errorCode ??
              SyncnotesErrorCode.IMPORT_PROCESSING_FAILED,
            message:
              operation.errorMessage ??
              SyncnotesErrorMessage.ASYNC_IMPORT_FAILED,
          }
        : null,
  };
}
