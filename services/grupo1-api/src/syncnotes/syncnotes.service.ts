import {
  ForbiddenException,
  HttpException,
  HttpStatus,
  Injectable,
  Optional,
} from '@nestjs/common';
import { MaterialStatus, OperationStatus, Prisma } from '@prisma/client';
import { PrismaService } from './prisma.service.js';
import {
  ImportMaterialAcceptedDto,
  ImportMaterialDto,
} from './dto/import-material.dto.js';
import {
  ListMaterialsQueryDto,
  ListMaterialsResponseDto,
  MaterialListItemDto,
  MaterialSourceSummaryDto,
} from './dto/list-materials.dto.js';
import {
  OperationStatusDto,
  SyncnotesOperationStatus,
} from './dto/operation-status.dto.js';
import { validateImportMaterialInput } from './import-validation.js';
import {
  buildMaterialUrl,
  buildOperationStatusUrl,
  calculateOperationRetentionUntil,
  SyncnotesImportWorker,
} from './import-worker.service.js';
import { MaterialAccessService } from './material-access.service.js';
import type { SyncnotesActorIdentityInput } from './material-access.types.js';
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
} from './material-list.utils.js';

const OPERATION_STATUS_MAP: Record<OperationStatus, SyncnotesOperationStatus> =
  {
    QUEUED: 'queued',
    PROCESSING: 'processing',
    SUCCEEDED: 'succeeded',
    FAILED: 'failed',
  };

@Injectable()
export class SyncnotesService {
  private readonly access: MaterialAccessService;

  constructor(
    private readonly prisma: PrismaService,
    private readonly importWorker: SyncnotesImportWorker,
    @Optional()
    materialAccess?: MaterialAccessService,
  ) {
    this.access = materialAccess ?? new MaterialAccessService(this.prisma);
  }

  getHealth() {
    return {
      status: 'ok',
      service: process.env.SYNCNOTES_SERVICE_NAME ?? 'g1.syncnotes',
      module: 'syncnotes',
    };
  }

  async importMaterial(
    dto: ImportMaterialDto,
  ): Promise<ImportMaterialAcceptedDto> {
    const validated = validateImportMaterialInput(dto);

    const owner = await this.access.findOwnerByIdentifier(validated.ownerId);
    if (!owner) {
      throw new ForbiddenException({
        code: 'DOCUMENT_NOT_AUTHORIZED',
        message: 'The document does not belong to the requesting user',
      });
    }

    const existingSource = await this.prisma.source.findFirst({
      where: { reference: validated.documentId },
      include: { material: { select: { ownerId: true } } },
    });
    if (existingSource && existingSource.material.ownerId !== owner.id) {
      throw new ForbiddenException({
        code: 'DOCUMENT_NOT_AUTHORIZED',
        message: 'The document does not belong to the requesting user',
      });
    }

    const sourceMetadata = JSON.parse(
      JSON.stringify({
        purpose: validated.purpose,
        fileName: validated.fileName,
        fileSize: validated.fileSize,
        format: validated.format,
        mediaType: validated.mediaType,
        extension: validated.extension,
        declaredMetadata: validated.metadata ?? null,
      }),
    ) as Prisma.InputJsonValue;

    const retentionUntil = calculateOperationRetentionUntil();

    const created = await this.prisma.studyMaterial.create({
      data: {
        ownerId: owner.id,
        subjectId: validated.subjectId,
        periodId: validated.periodId,
        title: validated.title,
        visibility: this.access.getDefaultVisibility(),
        status: MaterialStatus.ACTIVE,
        sources: {
          create: {
            sourceType: 'EXTERNAL_REFERENCE',
            reference: validated.documentId,
            label: validated.format,
            metadata: sourceMetadata,
          },
        },
        operations: {
          create: {
            operationType: 'INGEST',
            status: 'QUEUED',
            retentionUntil,
          },
        },
      },
      include: { operations: true },
    });

    const operation = created.operations[0];
    if (!operation) {
      throw new HttpException(
        { code: 'IMPORT_NOT_REGISTERED', message: 'Import was not registered' },
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }

    this.importWorker.enqueue(operation.id);

    return {
      operationId: operation.id,
      status: 'queued',
      statusUrl: buildOperationStatusUrl(operation.id),
      materialId: created.id,
      expiresAt: (operation.retentionUntil ?? retentionUntil).toISOString(),
    };
  }

  async listMaterials(
    query?: ListMaterialsQueryDto,
    requester?: string | SyncnotesActorIdentityInput,
  ): Promise<ListMaterialsResponseDto> {
    const rawOwnerId = (query as Record<string, unknown> | undefined)?.ownerId;
    if (Array.isArray(rawOwnerId)) {
      throw new ForbiddenException({
        code: 'MATERIAL_NOT_AUTHORIZED',
        message: 'Conflicting actor identifiers provided',
      });
    }

    const actorInput: SyncnotesActorIdentityInput =
      typeof requester === 'string'
        ? { actorId: requester }
        : requester !== undefined
          ? requester
          : typeof rawOwnerId === 'string'
            ? { queryActorId: rawOwnerId }
            : {};

    const actor = await this.access.resolveActor(actorInput, {
      unauthorizedCode: 'MATERIAL_NOT_AUTHORIZED',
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

    const rows = await this.prisma.studyMaterial.findMany({
      where,
      orderBy: buildMaterialOrderBy(validated.sortBy, validated.sortOrder),
      take: validated.limit + 1,
      include: {
        owner: {
          select: {
            id: true,
            externalId: true,
            displayName: true,
          },
        },
        sources: {
          orderBy: { createdAt: 'asc' },
          take: 1,
          select: {
            id: true,
            sourceType: true,
            reference: true,
            label: true,
            metadata: true,
          },
        },
        versions: {
          orderBy: { versionNumber: 'desc' },
          take: 1,
          select: {
            versionNumber: true,
            status: true,
          },
        },
      },
    });

    const hasMore = rows.length > validated.limit;
    const pageRows = hasMore ? rows.slice(0, validated.limit) : rows;
    const items: MaterialListItemDto[] = pageRows.map((row) => {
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
        status: 'ACTIVE',
        accessRole: row.ownerId === actor.ownerId ? 'OWNER' : 'VIEWER',
        version: latestVersion ? latestVersion.versionNumber : null,
        versionStatus: latestVersion
          ? PRISMA_VERSION_STATUS_TO_DTO[latestVersion.status]
          : null,
        url: buildMaterialUrl(row.id),
        source: sourceSummary,
        createdAt: row.createdAt.toISOString(),
        updatedAt: row.updatedAt.toISOString(),
      };
    });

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

    return {
      items,
      nextCursor,
      hasMore,
    };
  }

  async getOperationStatus(
    operationId: string,
    requester?: string | SyncnotesActorIdentityInput,
  ): Promise<OperationStatusDto> {
    const actorInput: SyncnotesActorIdentityInput =
      typeof requester === 'string'
        ? { actorId: requester }
        : (requester ?? {});

    const { operation } = await this.access.authorizeOperationRead(
      operationId,
      actorInput,
    );

    const hasErrorMetadata =
      Boolean(operation.errorCode) || Boolean(operation.errorMessage);
    const status: SyncnotesOperationStatus =
      operation.status === 'FAILED' || hasErrorMetadata
        ? 'failed'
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
        status === 'succeeded'
          ? [
              {
                kind: 'material',
                resourceId: operation.materialId,
                url: buildMaterialUrl(operation.materialId),
              },
            ]
          : [],
      error:
        status === 'failed'
          ? {
              code: operation.errorCode ?? 'IMPORT_PROCESSING_FAILED',
              message:
                operation.errorMessage ??
                'Asynchronous import processing failed',
            }
          : null,
    };
  }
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
