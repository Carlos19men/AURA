import { Injectable, Optional } from '@nestjs/common';
import { MaterialVersionStatus, Prisma } from '@prisma/client';
import { SyncnotesErrorCode } from '../syncnotes.constants.js';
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
} from '../presentation/dto/list-materials.dto.js';
import {
  MaterialContentQueryDto,
  MaterialContentResponseDto,
  MaterialDetailResponseDto,
} from '../presentation/dto/material-content.dto.js';
import { OperationStatusDto } from '../presentation/dto/operation-status.dto.js';
import { MaterialAccessService } from './material-access.service.js';
import type { SyncnotesActorIdentityInput } from '../domain/material-access.types.js';
import { parseMaterialContentVersionQuery } from '../domain/material-content.utils.js';
import {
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
import { SyncnotesSemanticSearchService } from './syncnotes-semantic-search.service.js';
import {
  buildMaterialContentResponse,
  buildMaterialDetailResponse,
  buildOperationStatusResponse,
  mapMaterialListItem,
  resolveConsultActorInput,
  resolveQueryActorInput,
} from './query/query-mapping.helpers.js';

/**
 * Handles read-only SyncNotes material listings, details, content, consultation, and status.
 */
@Injectable()
export class SyncnotesQueryService {
  constructor(
    private readonly repository: SyncnotesRepository,
    private readonly access: MaterialAccessService,
    @Optional()
    private readonly semanticSearch?: SyncnotesSemanticSearchService,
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
          {
            NOT: {
              AND: [
                { versions: { some: {} } },
                {
                  versions: {
                    every: { status: MaterialVersionStatus.FAILED },
                  },
                },
              ],
            },
          },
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

      return buildMaterialDetailResponse(authorized, sourceRows, versionRows);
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

      return buildMaterialContentResponse(
        blocksAccess,
        sourceRows,
        versionRows,
      );
    } catch (error) {
      rethrowSyncnotesDependencyError(error);
    }
  }

  async consultNotes(
    dto?: ConsultationRequestDto,
    requester?: string | SyncnotesActorIdentityInput,
  ): Promise<ConsultationResponseDto> {
    const actorInput = resolveConsultActorInput(dto, requester);

    let actor: Awaited<ReturnType<MaterialAccessService['resolveActor']>>;
    try {
      actor = await this.access.resolveActor(actorInput, {
        unauthorizedCode: SyncnotesErrorCode.MATERIAL_NOT_AUTHORIZED,
      });
    } catch (error) {
      rethrowConsultationDependencyError(error);
    }

    const validated = validateConsultationInput(dto);
    const appliedFilters = {
      subjectId: validated.subjectId ?? null,
      periodId: validated.periodId ?? null,
      materialId: validated.materialId ?? null,
      nrc: validated.nrc ?? null,
      teacherName: validated.teacherName ?? null,
      termCut: validated.termCut ?? null,
      topic: validated.topic ?? null,
      createdFrom: validated.createdFrom ?? null,
      createdTo: validated.createdTo ?? null,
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
    if (validated.nrc !== undefined) {
      filterClauses.push({ nrc: validated.nrc });
    }
    if (validated.teacherName !== undefined) {
      filterClauses.push({
        teacherName: { contains: validated.teacherName, mode: 'insensitive' },
      });
    }
    if (validated.termCut !== undefined) {
      filterClauses.push({ termCut: validated.termCut });
    }
    if (validated.topic !== undefined) {
      filterClauses.push({
        topic: { contains: validated.topic, mode: 'insensitive' },
      });
    }
    if (validated.createdFrom !== undefined) {
      filterClauses.push({
        createdAt: { gte: new Date(validated.createdFrom) },
      });
    }
    if (validated.createdTo !== undefined) {
      filterClauses.push({
        createdAt: { lte: new Date(validated.createdTo) },
      });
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

    const semanticScores =
      materials.length > 0 && this.semanticSearch
        ? await this.semanticSearch.computeSemanticScores(
            validated.question,
            materials,
          )
        : undefined;

    return evaluateExtractiveConsultation({
      question: validated.question,
      appliedFilters,
      materials,
      maxCitations: validated.maxCitations,
      semanticScores,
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

    return buildOperationStatusResponse(operation);
  }
}
