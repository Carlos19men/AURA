import {
  ConflictException,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import {
  MaterialStatus,
  OperationStatus,
  OperationType,
  Prisma,
  SourceType,
} from '@prisma/client';
import { HealthStatus } from '../../common/constants/http.constants.js';
import {
  SyncnotesAccessRole,
  SyncnotesCorrelationPrefix,
  SyncnotesErrorCode,
  SyncnotesErrorMessage,
  SyncnotesHealthDefaults,
  SyncnotesMaterialState,
  SyncnotesOperationStatusValue,
  SyncnotesResultRefKind,
} from '../syncnotes.constants.js';
import { PrismaService } from '../infrastructure/prisma.service.js';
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
  ImportMaterialAcceptedDto,
  ImportMaterialDto,
} from '../presentation/dto/import-material.dto.js';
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
  RetireMaterialQueryDto,
  RetireMaterialResponseDto,
} from '../presentation/dto/retire-material.dto.js';
import { validateImportMaterialInput } from '../domain/import-validation.js';
import {
  buildMaterialUrl,
  buildOperationStatusUrl,
  calculateOperationRetentionUntil,
  SyncnotesImportWorker,
} from '../infrastructure/import-worker.service.js';
import { MaterialAccessService } from './material-access.service.js';
import { MaterialAccessRepository } from '../infrastructure/persistence/material-access.repository.js';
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

import {
  buildMaterialPurgePolicy,
  buildRetirementAffectedResources,
  resolveMaterialConcurrencyVersion,
  validateRetireMaterialInput,
} from '../domain/material-retirement.utils.js';
import {
  SYNCNOTES_CLOCK,
  SYSTEM_SYNCNOTES_CLOCK,
  calculateIdempotencyExpiresAt,
  type SyncnotesClock,
} from '../infrastructure/syncnotes.config.js';
import {
  computeCanonicalImportFingerprint,
  extractCanonicalImportFingerprintFromOperation,
  isIdempotencyKeyUniqueViolation,
  isOperationIdempotencyWindowActive,
  parseWriteIdempotencyKey,
  type PersistedImportOperationForIdempotency,
} from '../domain/syncnotes-idempotency.utils.js';
import { rethrowSyncnotesDependencyError } from '../presentation/syncnotes-problem-details.js';
import {
  SyncnotesRetentionCleanupService,
  type SyncnotesCleanupOptions,
  type SyncnotesCleanupReport,
} from '../infrastructure/syncnotes-retention-cleanup.service.js';
import {
  SyncnotesDomainEventPublisherService,
  safePublishSyncnotesEvent,
} from '../infrastructure/domain-event-publisher.service.js';
import {
  SYNCNOTES_DOMAIN_EVENT_PUBLISHER,
  type SyncnotesDomainEventPublisher,
} from '../domain/domain-events.types.js';
import { resolveSyncnotesCorrelationId } from '../domain/domain-events.utils.js';

interface RetirementIdempotencyRecord {
  actorId: string;
  materialId: string;
  expectedVersion: number;
  createdAt: Date;
  expiresAt: Date;
}

const OPERATION_STATUS_MAP: Record<OperationStatus, SyncnotesOperationStatus> =
  {
    [OperationStatus.QUEUED]: SyncnotesOperationStatusValue.QUEUED,
    [OperationStatus.PROCESSING]: SyncnotesOperationStatusValue.PROCESSING,
    [OperationStatus.SUCCEEDED]: SyncnotesOperationStatusValue.SUCCEEDED,
    [OperationStatus.FAILED]: SyncnotesOperationStatusValue.FAILED,
  };

@Injectable()
export class SyncnotesService {
  private readonly logger = new Logger(SyncnotesService.name);
  private readonly access: MaterialAccessService;
  private readonly clock: SyncnotesClock;
  private readonly retentionCleanup: SyncnotesRetentionCleanupService;
  private readonly eventPublisher: SyncnotesDomainEventPublisher;
  private readonly retirementIdempotencyRecords = new Map<
    string,
    RetirementIdempotencyRecord
  >();

  constructor(
    private readonly prisma: PrismaService,
    private readonly importWorker: SyncnotesImportWorker,
    @Optional()
    materialAccess?: MaterialAccessService,
    @Optional()
    @Inject(SYNCNOTES_CLOCK)
    clock?: SyncnotesClock,
    @Optional()
    retentionCleanup?: SyncnotesRetentionCleanupService,
    @Optional()
    @Inject(SYNCNOTES_DOMAIN_EVENT_PUBLISHER)
    eventPublisher?: SyncnotesDomainEventPublisher,
  ) {
    this.access =
      materialAccess ??
      new MaterialAccessService(new MaterialAccessRepository(this.prisma));
    this.clock = clock ?? SYSTEM_SYNCNOTES_CLOCK;
    this.retentionCleanup =
      retentionCleanup ??
      new SyncnotesRetentionCleanupService(this.prisma, this.clock);
    this.eventPublisher =
      eventPublisher ??
      new SyncnotesDomainEventPublisherService(undefined, this.clock);
    this.retentionCleanup.registerInMemoryPruner((now, dryRun) =>
      this.pruneExpiredRetirementIdempotencyRecords(now, dryRun),
    );
  }

  async cleanupExpiredArtifacts(
    options?: SyncnotesCleanupOptions,
  ): Promise<SyncnotesCleanupReport> {
    return this.retentionCleanup.runCleanup(options);
  }

  getHealth() {
    return {
      status: HealthStatus.OK,
      service:
        process.env.SYNCNOTES_SERVICE_NAME ??
        SyncnotesHealthDefaults.SERVICE_NAME,
      module: SyncnotesHealthDefaults.MODULE,
    };
  }

  async importMaterial(
    dto: ImportMaterialDto,
    options?: {
      idempotencyKey?: string | string[];
      correlationId?: string | string[];
    },
  ): Promise<ImportMaterialAcceptedDto> {
    const idempotencyKey = parseWriteIdempotencyKey(options?.idempotencyKey);
    const validated = validateImportMaterialInput(dto);

    try {
      const owner = await this.access.findOwnerByIdentifier(validated.ownerId);
      if (!owner) {
        throw new ForbiddenException({
          code: SyncnotesErrorCode.DOCUMENT_NOT_AUTHORIZED,
          message: SyncnotesErrorMessage.DOCUMENT_NOT_OWNED,
        });
      }

      const existingSource = await this.prisma.source.findFirst({
        where: { reference: validated.documentId },
        include: { material: { select: { ownerId: true } } },
      });
      if (existingSource && existingSource.material.ownerId !== owner.id) {
        throw new ForbiddenException({
          code: SyncnotesErrorCode.DOCUMENT_NOT_AUTHORIZED,
          message: SyncnotesErrorMessage.DOCUMENT_NOT_OWNED,
        });
      }

      const now = this.clock.now();
      let requestFingerprint: string | null = null;

      if (idempotencyKey !== null) {
        this.pruneExpiredRetirementIdempotencyRecords(now, false);
        if (this.retirementIdempotencyRecords.has(idempotencyKey)) {
          throw new ConflictException({
            code: SyncnotesErrorCode.IDEMPOTENCY_KEY_CONFLICT,
            message: SyncnotesErrorMessage.IDEMPOTENCY_DIFFERENT_WRITE,
          });
        }

        requestFingerprint = computeCanonicalImportFingerprint(
          owner.id,
          validated,
        );

        const replayed = await this.resolveExistingImportIdempotency(
          idempotencyKey,
          requestFingerprint,
          now,
        );
        if (replayed) {
          return replayed;
        }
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

      const retentionUntil = calculateOperationRetentionUntil(now);

      let created: Awaited<ReturnType<PrismaService['studyMaterial']['create']>> & {
        operations?: Array<{
          id: string;
          retentionUntil: Date | null;
        }>;
      };
      try {
        created = await this.prisma.studyMaterial.create({
          data: {
            ownerId: owner.id,
            subjectId: validated.subjectId,
            periodId: validated.periodId,
            title: validated.title,
            visibility: this.access.getDefaultVisibility(),
            status: MaterialStatus.ACTIVE,
            sources: {
              create: {
                sourceType: SourceType.EXTERNAL_REFERENCE,
                reference: validated.documentId,
                label: validated.format,
                metadata: sourceMetadata,
              },
            },
            operations: {
              create: {
                operationType: OperationType.INGEST,
                status: OperationStatus.QUEUED,
                retentionUntil,
                ...(idempotencyKey !== null ? { idempotencyKey } : {}),
              },
            },
          },
          include: { operations: true },
        });
      } catch (createError) {
        if (
          idempotencyKey !== null &&
          requestFingerprint !== null &&
          isIdempotencyKeyUniqueViolation(createError)
        ) {
          const racedReplay = await this.resolveExistingImportIdempotency(
            idempotencyKey,
            requestFingerprint,
            now,
          );
          if (racedReplay) {
            return racedReplay;
          }
          throw new ConflictException({
            code: SyncnotesErrorCode.IDEMPOTENCY_KEY_CONFLICT,
            message: SyncnotesErrorMessage.IDEMPOTENCY_DIFFERENT_IMPORT,
          });
        }
        throw createError;
      }

      const operation = created.operations?.[0];
      if (!operation) {
        throw new HttpException(
          {
            code: SyncnotesErrorCode.IMPORT_NOT_REGISTERED,
            message: SyncnotesErrorMessage.IMPORT_NOT_REGISTERED,
          },
          HttpStatus.INTERNAL_SERVER_ERROR,
        );
      }

      if (options?.correlationId !== undefined) {
        this.importWorker.enqueue(operation.id, {
          correlationId: resolveSyncnotesCorrelationId(
            options.correlationId,
            `${SyncnotesCorrelationPrefix.DEFAULT}${operation.id}`,
          ),
        });
      } else {
        this.importWorker.enqueue(operation.id);
      }

      return {
        operationId: operation.id,
        status: SyncnotesOperationStatusValue.QUEUED,
        statusUrl: buildOperationStatusUrl(operation.id),
        materialId: created.id,
        expiresAt: (operation.retentionUntil ?? retentionUntil).toISOString(),
      };
    } catch (error) {
      rethrowSyncnotesDependencyError(error);
    }
  }

  async listMaterials(
    query?: ListMaterialsQueryDto,
    requester?: string | SyncnotesActorIdentityInput,
  ): Promise<ListMaterialsResponseDto> {
    const rawOwnerId = (query as Record<string, unknown> | undefined)?.ownerId;
    if (Array.isArray(rawOwnerId)) {
      throw new ForbiddenException({
        code: SyncnotesErrorCode.MATERIAL_NOT_AUTHORIZED,
        message: SyncnotesErrorMessage.CONFLICTING_ACTOR_IDENTIFIERS,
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
          status: MaterialStatus.ACTIVE,
          accessRole:
            row.ownerId === actor.ownerId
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
        this.prisma.source.findMany({
          where: { materialId: authorized.material.id },
          orderBy: { createdAt: 'asc' },
        }),
        this.prisma.materialVersion.findMany({
          where: { materialId: authorized.material.id },
          orderBy: { versionNumber: 'desc' },
          include: {
            _count: {
              select: { blocks: true },
            },
          },
        }),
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
    const rawOwnerId = (query as Record<string, unknown> | undefined)?.ownerId;
    if (Array.isArray(rawOwnerId)) {
      throw new ForbiddenException({
        code: SyncnotesErrorCode.MATERIAL_NOT_AUTHORIZED,
        message: SyncnotesErrorMessage.CONFLICTING_ACTOR_IDENTIFIERS,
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
        this.prisma.source.findMany({
          where: { materialId: blocksAccess.material.id },
          orderBy: { createdAt: 'asc' },
        }),
        this.prisma.materialVersion.findMany({
          where: { materialId: blocksAccess.material.id },
          orderBy: { versionNumber: 'desc' },
          include: {
            _count: {
              select: { blocks: true },
            },
          },
        }),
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
      materials = await this.prisma.studyMaterial.findMany({
        where,
        orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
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
              createdAt: true,
            },
          },
          versions: {
            orderBy: { versionNumber: 'desc' },
            include: {
              blocks: {
                orderBy: { ordinal: 'asc' },
              },
            },
          },
          operations: {
            orderBy: { createdAt: 'desc' },
            take: 1,
            select: {
              id: true,
              status: true,
              errorCode: true,
              errorMessage: true,
            },
          },
        },
      });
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

  async retireMaterial(
    materialId: string,
    query?: RetireMaterialQueryDto,
    options?: {
      requester?: string | SyncnotesActorIdentityInput;
      confirmationId?: string | string[];
      idempotencyKey?: string | string[];
      correlationId?: string | string[];
    },
  ): Promise<RetireMaterialResponseDto> {
    const rawOwnerId = (
      query as unknown as Record<string, unknown> | undefined
    )?.ownerId;
    if (Array.isArray(rawOwnerId)) {
      throw new ForbiddenException({
        code: SyncnotesErrorCode.MATERIAL_NOT_AUTHORIZED,
        message: SyncnotesErrorMessage.CONFLICTING_ACTOR_IDENTIFIERS,
      });
    }

    const requester = options?.requester;
    const actorInput: SyncnotesActorIdentityInput =
      typeof requester === 'string'
        ? { actorId: requester }
        : requester !== undefined
          ? requester
          : typeof rawOwnerId === 'string'
            ? { queryActorId: rawOwnerId }
            : {};

    try {
      // 1. Always enforce identity & owner-only authorization BEFORE evaluating
      // confirmation, idempotency, or expectedVersion (prevents leaking state or
      // trusting confirmation/scopes without verified ownership).
      const authorized = await this.access.authorizeMaterialRetirement(
        materialId,
        actorInput,
      );

      // 2. Validate explicit confirmation, expectedVersion, and optional Idempotency-Key.
      const validated = validateRetireMaterialInput({
        query,
        confirmationIdHeader: options?.confirmationId,
        idempotencyKeyHeader: options?.idempotencyKey,
      });

      const now = this.clock.now();

      // 3. Enforce Idempotency-Key uniqueness across active retirement requests and
      // active ProcessingOperation idempotency keys when supplied.
      if (validated.idempotencyKey !== null) {
        this.pruneExpiredRetirementIdempotencyRecords(now, false);
        const existingRecord = this.retirementIdempotencyRecords.get(
          validated.idempotencyKey,
        );
        if (
          existingRecord &&
          (existingRecord.actorId !== authorized.actor.ownerId ||
            existingRecord.materialId !== authorized.material.id ||
            existingRecord.expectedVersion !== validated.expectedVersion)
        ) {
          throw new ConflictException({
            code: SyncnotesErrorCode.IDEMPOTENCY_KEY_CONFLICT,
            message: SyncnotesErrorMessage.IDEMPOTENCY_DIFFERENT_RETIRE,
          });
        }

        if (
          typeof this.prisma.processingOperation?.findUnique === 'function'
        ) {
          const existingOperation =
            await this.prisma.processingOperation.findUnique({
              where: { idempotencyKey: validated.idempotencyKey },
              select: {
                id: true,
                status: true,
                createdAt: true,
              },
            });
          if (existingOperation) {
            if (isOperationIdempotencyWindowActive(existingOperation, now)) {
              throw new ConflictException({
                code: SyncnotesErrorCode.IDEMPOTENCY_KEY_CONFLICT,
                message: SyncnotesErrorMessage.IDEMPOTENCY_USED_BY_OPERATION,
              });
            }

            if (
              typeof this.prisma.processingOperation?.updateMany === 'function'
            ) {
              await this.prisma.processingOperation.updateMany({
                where: {
                  id: existingOperation.id,
                  idempotencyKey: validated.idempotencyKey,
                },
                data: {
                  idempotencyKey: null,
                },
              });
            }
          }
        }
      }

      // 4. Load versions, sources, and counts to verify expectedVersion and report
      // affected internal/external references without performing physical deletion.
      const [
        versionRows,
        sourceRows,
        viewerPermissionsBlocked,
        operationsBlocked,
      ] = await Promise.all([
        this.prisma.materialVersion.findMany({
          where: { materialId: authorized.material.id },
          orderBy: { versionNumber: 'desc' },
          select: {
            id: true,
            versionNumber: true,
            _count: {
              select: { blocks: true },
            },
          },
        }),
        this.prisma.source.findMany({
          where: { materialId: authorized.material.id },
          orderBy: { createdAt: 'asc' },
          select: { reference: true },
        }),
        this.prisma.materialPermission.count({
          where: { materialId: authorized.material.id },
        }),
        this.prisma.processingOperation.count({
          where: { materialId: authorized.material.id },
        }),
      ]);

      const currentVersion = resolveMaterialConcurrencyVersion(versionRows);
      if (validated.expectedVersion !== currentVersion) {
        throw new ConflictException({
          code: SyncnotesErrorCode.VERSION_CONFLICT,
          message: `Material version mismatch: expected version ${validated.expectedVersion}, current version is ${currentVersion}`,
        });
      }

      const contentBlocksBlocked = versionRows.reduce(
        (total, version) =>
          total +
          (typeof version._count?.blocks === 'number'
            ? version._count.blocks
            : 0),
        0,
      );

      const affectedResources = buildRetirementAffectedResources({
        versionsBlocked: versionRows.length,
        contentBlocksBlocked,
        viewerPermissionsBlocked,
        operationsBlocked,
        sourceReferences: sourceRows.map((source) => source.reference),
      });

      // 5. Idempotent path: already REVOKED materials never mutate status and
      // never restore access.
      if (authorized.material.status === MaterialStatus.REVOKED) {
        this.recordRetirementIdempotencyKey(
          validated.idempotencyKey,
          authorized.actor.ownerId,
          authorized.material.id,
          currentVersion,
          now,
        );

        return {
          materialId: authorized.material.id,
          ownerId: authorized.material.ownerId,
          ownerExternalId: authorized.material.owner.externalId,
          status: 'REVOKED',
          state: 'revoked',
          previousStatus: 'REVOKED',
          version: currentVersion,
          alreadyRevoked: true,
          idempotentReplay: true,
          confirmationId: validated.confirmationId,
          idempotencyKey: validated.idempotencyKey,
          retiredAt: authorized.material.updatedAt.toISOString(),
          affectedResources,
          purgePolicy: buildMaterialPurgePolicy(
            authorized.material.retentionUntil,
          ),
        };
      }

      // 6. Atomic logical transition to REVOKED guarded against concurrent
      // version increments or concurrent retirement.
      const updateResult = await this.prisma.studyMaterial.updateMany({
        where: {
          id: authorized.material.id,
          ownerId: authorized.actor.ownerId,
          status: { not: MaterialStatus.REVOKED },
          versions: {
            none: {
              versionNumber: { gt: validated.expectedVersion },
            },
          },
        },
        data: {
          status: MaterialStatus.REVOKED,
        },
      });

      const persisted = await this.prisma.studyMaterial.findUnique({
        where: { id: authorized.material.id },
        select: {
          id: true,
          status: true,
          retentionUntil: true,
          updatedAt: true,
          versions: {
            orderBy: { versionNumber: 'desc' },
            take: 1,
            select: { versionNumber: true },
          },
        },
      });

      if (!persisted) {
        throw new NotFoundException({
          code: SyncnotesErrorCode.MATERIAL_NOT_FOUND,
          message: SyncnotesErrorMessage.MATERIAL_NOT_FOUND,
        });
      }

      if (updateResult.count === 0) {
        const persistedVersion = resolveMaterialConcurrencyVersion(
          persisted.versions,
        );
        if (persistedVersion !== validated.expectedVersion) {
          throw new ConflictException({
            code: SyncnotesErrorCode.VERSION_CONFLICT,
            message: `Material version mismatch: expected version ${validated.expectedVersion}, current version is ${persistedVersion}`,
          });
        }

        if (persisted.status === MaterialStatus.REVOKED) {
          this.recordRetirementIdempotencyKey(
            validated.idempotencyKey,
            authorized.actor.ownerId,
            authorized.material.id,
            persistedVersion,
            now,
          );

          return {
            materialId: authorized.material.id,
            ownerId: authorized.material.ownerId,
            ownerExternalId: authorized.material.owner.externalId,
            status: MaterialStatus.REVOKED,
            state: SyncnotesMaterialState.REVOKED,
            previousStatus: MaterialStatus.REVOKED,
            version: persistedVersion,
            alreadyRevoked: true,
            idempotentReplay: true,
            confirmationId: validated.confirmationId,
            idempotencyKey: validated.idempotencyKey,
            retiredAt: persisted.updatedAt.toISOString(),
            affectedResources,
            purgePolicy: buildMaterialPurgePolicy(persisted.retentionUntil),
          };
        }

        throw new ConflictException({
          code: SyncnotesErrorCode.VERSION_CONFLICT,
          message: SyncnotesErrorMessage.RETIRE_CONCURRENT_STATE_CHANGE,
        });
      }

      this.recordRetirementIdempotencyKey(
        validated.idempotencyKey,
        authorized.actor.ownerId,
        authorized.material.id,
        currentVersion,
        now,
      );

      await safePublishSyncnotesEvent(
        () =>
          this.eventPublisher.publishMaterialRetired({
            materialId: authorized.material.id,
            resourceVersion: currentVersion,
            ownerId: authorized.material.ownerId,
            operationId: null,
            correlationId: resolveSyncnotesCorrelationId(
              options?.correlationId,
              `${SyncnotesCorrelationPrefix.RETIRE}${authorized.material.id}-v${currentVersion}`,
            ),
            occurredAt: persisted.updatedAt,
          }),
        this.logger,
        `logical retirement for material ${authorized.material.id}`,
      );

      return {
        materialId: authorized.material.id,
        ownerId: authorized.material.ownerId,
        ownerExternalId: authorized.material.owner.externalId,
        status: MaterialStatus.REVOKED,
        state: SyncnotesMaterialState.REVOKED,
        previousStatus: authorized.material.status,
        version: currentVersion,
        alreadyRevoked: false,
        idempotentReplay: false,
        confirmationId: validated.confirmationId,
        idempotencyKey: validated.idempotencyKey,
        retiredAt: persisted.updatedAt.toISOString(),
        affectedResources,
        purgePolicy: buildMaterialPurgePolicy(persisted.retentionUntil),
      };
    } catch (error) {
      rethrowSyncnotesDependencyError(error);
    }
  }

  private async resolveExistingImportIdempotency(
    idempotencyKey: string,
    requestFingerprint: string,
    now: Date,
  ): Promise<ImportMaterialAcceptedDto | null> {
    if (typeof this.prisma.processingOperation?.findUnique !== 'function') {
      return null;
    }

    const existingOperation = (await this.prisma.processingOperation.findUnique(
      {
        where: { idempotencyKey },
        include: {
          material: {
            include: {
              sources: {
                orderBy: { createdAt: 'asc' },
                take: 1,
              },
            },
          },
        },
      },
    )) as PersistedImportOperationForIdempotency | null;

    if (!existingOperation) {
      return null;
    }

    if (!isOperationIdempotencyWindowActive(existingOperation, now)) {
      if (typeof this.prisma.processingOperation?.updateMany === 'function') {
        await this.prisma.processingOperation.updateMany({
          where: {
            id: existingOperation.id,
            idempotencyKey,
          },
          data: {
            idempotencyKey: null,
          },
        });
      }
      return null;
    }

    const existingFingerprint =
      extractCanonicalImportFingerprintFromOperation(existingOperation);
    if (
      existingFingerprint === null ||
      existingFingerprint !== requestFingerprint
    ) {
      throw new ConflictException({
        code: SyncnotesErrorCode.IDEMPOTENCY_KEY_CONFLICT,
        message: SyncnotesErrorMessage.IDEMPOTENCY_DIFFERENT_IMPORT,
      });
    }

    const expiresAt =
      existingOperation.retentionUntil ??
      calculateOperationRetentionUntil(existingOperation.createdAt);

    return {
      operationId: existingOperation.id,
      status: SyncnotesOperationStatusValue.QUEUED,
      statusUrl: buildOperationStatusUrl(existingOperation.id),
      materialId: existingOperation.materialId,
      expiresAt: expiresAt.toISOString(),
    };
  }

  private recordRetirementIdempotencyKey(
    idempotencyKey: string | null,
    actorId: string,
    materialId: string,
    expectedVersion: number,
    now: Date,
  ): void {
    if (idempotencyKey === null) {
      return;
    }
    const existing = this.retirementIdempotencyRecords.get(idempotencyKey);
    if (existing && now.getTime() < existing.expiresAt.getTime()) {
      return;
    }
    this.retirementIdempotencyRecords.set(idempotencyKey, {
      actorId,
      materialId,
      expectedVersion,
      createdAt: now,
      expiresAt: calculateIdempotencyExpiresAt(now),
    });
  }

  private pruneExpiredRetirementIdempotencyRecords(
    now: Date,
    dryRun: boolean,
  ): number {
    let expiredCount = 0;
    for (const [key, record] of this.retirementIdempotencyRecords.entries()) {
      if (now.getTime() >= record.expiresAt.getTime()) {
        expiredCount += 1;
        if (!dryRun) {
          this.retirementIdempotencyRecords.delete(key);
        }
      }
    }
    return expiredCount;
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
