import { ForbiddenException, Injectable } from '@nestjs/common';
import { MaterialStatus, OperationStatus, Prisma } from '@prisma/client';
import {
  SyncnotesAccessRole,
  SyncnotesErrorCode,
  SyncnotesErrorMessage,
  SyncnotesOperationStatusValue,
  SyncnotesResultRefKind,
} from '../syncnotes.constants.js';
import {
  ConsultationRequestDto,
  ConsultationResponseDto,
} from '../presentation/dto/consultation.dto.js';
import {
  evaluateExtractiveConsultation,
  rethrowConsultationDependencyError,
  validateConsultationInput,
} from '../domain/consultation.utils.js';
import {
  ListMaterialsQueryDto,
  ListMaterialsResponseDto,
  MaterialListItemDto,
  MaterialSourceSummaryDto,
} from '../presentation/dto/list-materials.dto.js';
import {
  MaterialContentQueryDto,
  MaterialContentResponseDto,
  MaterialDetailResponseDto,
} from '../presentation/dto/material-content.dto.js';
import {
  OperationStatusDto,
  SyncnotesOperationStatus,
} from '../presentation/dto/operation-status.dto.js';
import {
  buildMaterialUrl,
  buildOperationStatusUrl,
} from '../infrastructure/import-worker.service.js';
import { MaterialAccessService } from './material-access.service.js';
import type { SyncnotesActorIdentityInput } from '../domain/material-access.types.js';
import {
  buildMaterialContentBlock,
  buildMaterialContentUrl,
  buildMaterialSourceDetail,
  buildMaterialVersionSummary,
  parseMaterialContentVersionQuery,
  selectCurrentVersion,
} from '../domain/material-content.utils.js';
import {
  PRISMA_VERSION_STATUS_TO_DTO,
  buildMaterialCursorWhereClause,
  buildMaterialFilterWhereClauses,
  buildMaterialOrderBy,
  computeMaterialListFilterHash,
  decodeMaterialListCursor,
  encodeMaterialListCursor,
  extractSortCursorValue,
  validateListMaterialsQuery,
  verifyMaterialListCursorBinding,
} from '../domain/material-list.utils.js';
import { rethrowSyncnotesDependencyError } from '../presentation/syncnotes-problem-details.js';
import { SyncnotesRepository } from '../infrastructure/persistence/syncnotes.repository.js';

const OPERATION_STATUS_MAP: Record<OperationStatus, SyncnotesOperationStatus> =
  {
    [OperationStatus.QUEUED]: SyncnotesOperationStatusValue.QUEUED,
    [OperationStatus.PROCESSING]: SyncnotesOperationStatusValue.PROCESSING,
    [OperationStatus.SUCCEEDED]: SyncnotesOperationStatusValue.SUCCEEDED,
    [OperationStatus.FAILED]: SyncnotesOperationStatusValue.FAILED,
  };

/**
 * Handles read-only SyncNotes material listings, details, content, consultation, and status.
 */
@Injectable()
export class SyncnotesQueryService {
  constructor(
    private readonly repository: SyncnotesRepository,
    private readonly access: MaterialAccessService,
  ) {}

  async listMaterials(
    query?: ListMaterialsQueryDto,
    requester?: string | SyncnotesActorIdentityInput,
  ): Promise<ListMaterialsResponseDto> {
    const actorInput = resolveQueryActorInput(query, requester);

    try {
      const actor = await this.access.resolveActor(actorInput, {
        unauthorizedCode: SyncnotesErrorCode.MATERIAL_NOT_AUTHORIZED,
      });

      const validated = validateListMaterialsQuery(query);
      const filterHash = computeMaterialListFilterHash(validated);
      const decodedCursor =
        validated.cursor !== undefined
          ? decodeMaterialListCursor(validated.cursor)
          : undefined;

      if (decodedCursor) {
        verifyMaterialListCursorBinding(decodedCursor, {
          actorId: actor.ownerId,
          filterHash,
          sortBy: validated.sortBy,
          sortOrder: validated.sortOrder,
        });
      }

      const authorizedWhere = this.access.buildReadableMaterialsWhere(actor);
      const filterClauses = buildMaterialFilterWhereClauses(
        validated,
        actor.ownerId,
      );
      const cursorClause = decodedCursor
        ? buildMaterialCursorWhereClause(decodedCursor)
        : undefined;

      const where: Prisma.StudyMaterialWhereInput = {
        AND: [
          authorizedWhere,
          ...filterClauses,
          ...(cursorClause ? [cursorClause] : []),
        ],
      };

      const rows = await this.repository.findMaterialsPage(
        where,
        buildMaterialOrderBy(validated.sortBy, validated.sortOrder),
        validated.limit + 1,
      );

      const hasMore = rows.length > validated.limit;
      const pageRows = hasMore ? rows.slice(0, validated.limit) : rows;
      const items: MaterialListItemDto[] = pageRows.map((row) =>
        mapMaterialListItem(row, actor.ownerId),
      );

      const lastRow = hasMore ? pageRows[pageRows.length - 1] : undefined;
      const nextCursor = lastRow
        ? encodeMaterialListCursor({
            v: 1,
            actorId: actor.ownerId,
            filterHash,
            sortBy: validated.sortBy,
            sortOrder: validated.sortOrder,
            lastId: lastRow.id,
            lastSortValue: extractSortCursorValue(lastRow, validated.sortBy),
          })
        : null;

      return { items, nextCursor, hasMore };
    } catch (error) {
      rethrowSyncnotesDependencyError(error);
    }
  }

  async getMaterialDetail(
    materialId: string,
    requester?: string | SyncnotesActorIdentityInput,
  ): Promise<MaterialDetailResponseDto> {
    const actorInput: SyncnotesActorIdentityInput =
      typeof requester === 'string'
        ? { actorId: requester }
        : (requester ?? {});

    try {
      const authorized = await this.access.authorizeMaterialRead(
        materialId,
        actorInput,
      );

      const [sourceRows, versionRows] = await Promise.all([
        this.repository.findSourcesByMaterial(authorized.material.id),
        this.repository.findVersionsWithBlockCounts(authorized.material.id),
      ]);

      const sources = sourceRows.map((source) =>
        buildMaterialSourceDetail(source),
      );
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
        subjectId: authorized.material.subjectId,
        periodId: authorized.material.periodId,
        title: authorized.material.title,
        visibility: authorized.material.visibility,
        status: 'ACTIVE',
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
    } catch (error) {
      rethrowSyncnotesDependencyError(error);
    }
  }

  async getMaterialContent(
    materialId: string,
    query?: MaterialContentQueryDto,
    requester?: string | SyncnotesActorIdentityInput,
  ): Promise<MaterialContentResponseDto> {
    const actorInput = resolveQueryActorInput(query, requester);

    try {
      const authorized = await this.access.authorizeMaterialRead(
        materialId,
        actorInput,
      );

      const versionQuery = parseMaterialContentVersionQuery(query);
      const blocksAccess = await this.access.authorizeContentBlocksRead(
        {
          materialId: authorized.material.id,
          versionId: versionQuery.versionId,
          versionNumber: versionQuery.versionNumber,
        },
        actorInput,
      );

      const [sourceRows, versionRows] = await Promise.all([
        this.repository.findSourcesByMaterial(blocksAccess.material.id),
        this.repository.findVersionsWithBlockCounts(blocksAccess.material.id),
      ]);

      const sources = sourceRows.map((source) =>
        buildMaterialSourceDetail(source),
      );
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
        subjectId: blocksAccess.material.subjectId,
        periodId: blocksAccess.material.periodId,
        title: blocksAccess.material.title,
        visibility: blocksAccess.material.visibility,
        status: 'ACTIVE',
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
    } catch (error) {
      rethrowSyncnotesDependencyError(error);
    }
  }

  async consultNotes(
    dto?: ConsultationRequestDto,
    requester?: string | SyncnotesActorIdentityInput,
  ): Promise<ConsultationResponseDto> {
    const bodyRecord =
      typeof dto === 'object' && dto !== null && !Array.isArray(dto)
        ? (dto as unknown as Record<string, unknown>)
        : undefined;
    const rawBodyOwnerId = bodyRecord?.ownerId;

    const actorInput: SyncnotesActorIdentityInput =
      typeof requester === 'string'
        ? { actorId: requester }
        : requester !== undefined
          ? requester
          : typeof rawBodyOwnerId === 'string'
            ? { ownerId: rawBodyOwnerId }
            : {};

    let actor: Awaited<ReturnType<MaterialAccessService['resolveActor']>>;
    try {
      actor = await this.access.resolveActor(actorInput, {
        unauthorizedCode: 'MATERIAL_NOT_AUTHORIZED',
      });
    } catch (error) {
      rethrowConsultationDependencyError(error);
    }

    const validated = validateConsultationInput(dto);
    const appliedFilters = {
      subjectId: validated.subjectId ?? null,
      periodId: validated.periodId ?? null,
      materialId: validated.materialId ?? null,
    };

    if (validated.materialId !== undefined) {
      let authorized: Awaited<
        ReturnType<MaterialAccessService['authorizeMaterialRead']>
      >;
      try {
        authorized = await this.access.authorizeMaterialRead(
          validated.materialId,
          actorInput,
        );
      } catch (error) {
        rethrowConsultationDependencyError(error);
      }

      if (
        (validated.subjectId !== undefined &&
          authorized.material.subjectId !== validated.subjectId) ||
        (validated.periodId !== undefined &&
          authorized.material.periodId !== validated.periodId)
      ) {
        return evaluateExtractiveConsultation({
          question: validated.question,
          appliedFilters,
          materials: [],
          maxCitations: validated.maxCitations,
        });
      }
    }

    const authorizedWhere = this.access.buildReadableMaterialsWhere(actor);
    const filterClauses: Prisma.StudyMaterialWhereInput[] = [];
    if (validated.subjectId !== undefined) {
      filterClauses.push({ subjectId: validated.subjectId });
    }
    if (validated.periodId !== undefined) {
      filterClauses.push({ periodId: validated.periodId });
    }
    if (validated.materialId !== undefined) {
      filterClauses.push({ id: validated.materialId });
    }

    const where: Prisma.StudyMaterialWhereInput =
      filterClauses.length > 0
        ? { AND: [authorizedWhere, ...filterClauses] }
        : authorizedWhere;

    let materials: Parameters<
      typeof evaluateExtractiveConsultation
    >[0]['materials'];
    try {
      materials = await this.repository.findMaterialsForConsultation(where);
    } catch (error) {
      rethrowConsultationDependencyError(error);
    }

    return evaluateExtractiveConsultation({
      question: validated.question,
      appliedFilters,
      materials,
      maxCitations: validated.maxCitations,
    });
  }

  async getOperationStatus(
    operationId: string,
    requester?: string | SyncnotesActorIdentityInput,
  ): Promise<OperationStatusDto> {
    const actorInput: SyncnotesActorIdentityInput =
      typeof requester === 'string'
        ? { actorId: requester }
        : (requester ?? {});

    let operation: Awaited<
      ReturnType<MaterialAccessService['authorizeOperationRead']>
    >['operation'];
    try {
      const authorizedOp = await this.access.authorizeOperationRead(
        operationId,
        actorInput,
      );
      operation = authorizedOp.operation;
    } catch (error) {
      rethrowSyncnotesDependencyError(error);
    }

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
}

function resolveQueryActorInput(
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

type MaterialPageRow = Awaited<
  ReturnType<SyncnotesRepository['findMaterialsPage']>
>[number];

function mapMaterialListItem(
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
    subjectId: row.subjectId,
    periodId: row.periodId,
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

function buildMaterialSourceSummary(source: {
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
