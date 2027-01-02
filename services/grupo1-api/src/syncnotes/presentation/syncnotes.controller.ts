import {
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Put,
  Query,
  UseFilters,
} from '@nestjs/common';
import { ApiExtraModels, ApiTags } from '@nestjs/swagger';
import { DelegatedScope } from '../../common/auth/delegated-auth.constants.js';
import { HttpHeader } from '../../common/constants/http.constants.js';
import { MaterialPermissionsService } from '../application/material-permissions.service.js';
import { SyncnotesService } from '../application/syncnotes.service.js';
import { extractCorrelationIdFromHeaders } from '../domain/domain-events.utils.js';
import {
  SYNCNOTES_BASE_PATH,
  SYNCNOTES_SWAGGER_TAG,
  SyncnotesContractRoute,
  SyncnotesHeader,
  SyncnotesParam,
  SyncnotesRoute,
} from '../syncnotes.constants.js';
import {
  ConsultationAppliedFiltersDto,
  ConsultationCitationDto,
  ConsultationRequestDto,
  ConsultationResponseDto,
} from './dto/consultation.dto.js';
import {
  SyncnotesDomainEventEnvelopeDto,
  SyncnotesMaterialEventDataDto,
} from './dto/domain-event.dto.js';
import {
  ImportMaterialAcceptedDto,
  ImportMaterialDto,
  SyncnotesErrorDto,
} from './dto/import-material.dto.js';
import {
  ListMaterialsQueryDto,
  ListMaterialsResponseDto,
  MaterialListItemDto,
  MaterialSourceSummaryDto,
} from './dto/list-materials.dto.js';
import {
  MaterialContentBlockDto,
  MaterialContentQueryDto,
  MaterialContentResponseDto,
  MaterialDetailQueryDto,
  MaterialDetailResponseDto,
  MaterialSourceDetailDto,
  MaterialVersionSummaryDto,
} from './dto/material-content.dto.js';
import {
  GrantMaterialPermissionDto,
  ListMaterialPermissionsResponseDto,
  MaterialPermissionItemDto,
} from './dto/material-permissions.dto.js';
import {
  OperationResultRefDto,
  OperationStatusDto,
} from './dto/operation-status.dto.js';
import {
  MaterialPurgePolicyDto,
  MaterialRetirementAffectedResourcesDto,
  RetireMaterialQueryDto,
  RetireMaterialResponseDto,
} from './dto/retire-material.dto.js';
import {
  SyncnotesMetaDto,
  wrapSyncnotesEnvelope,
  type SyncnotesEnvelope,
} from './syncnotes-envelope.js';
import {
  SyncnotesProblemDetailsDto,
  SyncnotesProblemDetailsFilter,
} from './syncnotes-problem-details.js';
import {
  extractScopeHeaders,
  parseBodyOwnerId,
  parseOwnerIdQuery,
  parseQueryOwnerId,
} from './syncnotes-request.helpers.js';
import { ApiConsultNotes } from './swagger/syncnotes-consultations.swagger.js';
import { ApiSyncnotesAgentOperation } from './swagger/syncnotes-agent.swagger.js';
import { ApiSyncnotesHealth } from './swagger/syncnotes-health.swagger.js';
import {
  ApiGetMaterialContent,
  ApiGetMaterialDetail,
} from './swagger/syncnotes-material-detail.swagger.js';
import { ApiImportMaterial } from './swagger/syncnotes-material-import.swagger.js';
import { ApiRetireMaterial } from './swagger/syncnotes-material-retire.swagger.js';
import { ApiListMaterials } from './swagger/syncnotes-materials-list.swagger.js';
import { ApiGetOperationStatus } from './swagger/syncnotes-operations.swagger.js';

/** HTTP controller exposing SyncNotes material management and consultations. */
@ApiTags(SYNCNOTES_SWAGGER_TAG)
@ApiExtraModels(
  SyncnotesMetaDto,
  OperationStatusDto,
  OperationResultRefDto,
  SyncnotesErrorDto,
  SyncnotesProblemDetailsDto,
  ListMaterialsResponseDto,
  MaterialListItemDto,
  MaterialSourceSummaryDto,
  MaterialDetailResponseDto,
  MaterialContentResponseDto,
  MaterialVersionSummaryDto,
  MaterialSourceDetailDto,
  MaterialContentBlockDto,
  ConsultationRequestDto,
  ConsultationAppliedFiltersDto,
  ConsultationCitationDto,
  ConsultationResponseDto,
  RetireMaterialResponseDto,
  MaterialPurgePolicyDto,
  MaterialRetirementAffectedResourcesDto,
  SyncnotesDomainEventEnvelopeDto,
  SyncnotesMaterialEventDataDto,
  GrantMaterialPermissionDto,
  MaterialPermissionItemDto,
  ListMaterialPermissionsResponseDto,
)
@UseFilters(SyncnotesProblemDetailsFilter)
@Controller(SYNCNOTES_BASE_PATH)
export class SyncnotesController {
  constructor(
    private readonly syncnotesService: SyncnotesService,
    private readonly materialPermissionsService: MaterialPermissionsService,
  ) {}

  /** Returns the operational health status of the SyncNotes module. */
  @Get()
  @ApiSyncnotesAgentOperation('syncnotes_salud', false)
  @ApiSyncnotesHealth()
  getHealth() {
    return this.syncnotesService.getHealth();
  }

  /** Lists authorized study materials with AND filters and cursor pagination. */
  @Get([SyncnotesRoute.MATERIALS, SyncnotesContractRoute.MATERIALS])
  @ApiSyncnotesAgentOperation('syncnotes_listar_materiales', true)
  @ApiListMaterials()
  async listMaterials(
    @Query() query: ListMaterialsQueryDto,
    @Headers(SyncnotesHeader.OWNER_ID) ownerIdHeader?: string,
    @Headers(SyncnotesHeader.SYNCNOTES_SCOPE) syncnotesScopeHeader?: string,
    @Headers(SyncnotesHeader.SCOPES) scopesHeader?: string,
    @Headers(HttpHeader.AUTHORIZATION) authorizationHeader?: string,
    @Headers(SyncnotesHeader.REQUEST_ID) requestIdHeader?: string | string[],
  ): Promise<SyncnotesEnvelope<ListMaterialsResponseDto>> {
    const result = await this.syncnotesService.listMaterials(query, {
      queryActorId: parseQueryOwnerId(query),
      headerActorId: ownerIdHeader,
      scopes: extractScopeHeaders(syncnotesScopeHeader, scopesHeader),
      authorizationHeader,
      requiredScopes: [DelegatedScope.SYNCNOTES_READ],
    });
    return wrapSyncnotesEnvelope(result, requestIdHeader);
  }

  /** Answers extractive questions over authorized study note blocks. */
  @Post(SyncnotesRoute.CONSULTATIONS)
  @HttpCode(HttpStatus.OK)
  @ApiSyncnotesAgentOperation('syncnotes_consultar_apuntes', true)
  @ApiConsultNotes()
  async consultNotes(
    @Body() dto: ConsultationRequestDto,
    @Query(SyncnotesParam.OWNER_ID) ownerIdQuery?: string | string[],
    @Headers(SyncnotesHeader.OWNER_ID) ownerIdHeader?: string,
    @Headers(SyncnotesHeader.SYNCNOTES_SCOPE) syncnotesScopeHeader?: string,
    @Headers(SyncnotesHeader.SCOPES) scopesHeader?: string,
    @Headers(HttpHeader.AUTHORIZATION) authorizationHeader?: string,
    @Headers(SyncnotesHeader.REQUEST_ID) requestIdHeader?: string | string[],
  ): Promise<SyncnotesEnvelope<ConsultationResponseDto>> {
    const result = await this.syncnotesService.consultNotes(dto, {
      ownerId: parseBodyOwnerId(dto),
      queryActorId: parseOwnerIdQuery(ownerIdQuery),
      headerActorId: ownerIdHeader,
      scopes: extractScopeHeaders(syncnotesScopeHeader, scopesHeader),
      authorizationHeader,
      requiredScopes: [DelegatedScope.SYNCNOTES_READ],
    });
    return wrapSyncnotesEnvelope(result, requestIdHeader);
  }

  /** Registers and queues an authorized material reference for ingestion. */
  @Post([SyncnotesRoute.MATERIAL_IMPORT, SyncnotesContractRoute.MATERIALS])
  @HttpCode(HttpStatus.ACCEPTED)
  @ApiSyncnotesAgentOperation('syncnotes_incorporar_material', true)
  @ApiImportMaterial()
  async importMaterial(
    @Body() dto: ImportMaterialDto,
    @Headers(SyncnotesHeader.IDEMPOTENCY_KEY)
    idempotencyKeyHeader?: string | string[],
    @Headers(SyncnotesHeader.CORRELATION_ID)
    correlationIdHeader?: string | string[],
    @Headers(SyncnotesHeader.REQUEST_ID) requestIdHeader?: string | string[],
    @Headers(HttpHeader.AUTHORIZATION) authorizationHeader?: string,
    @Headers(SyncnotesHeader.OWNER_ID) ownerIdHeader?: string,
  ): Promise<SyncnotesEnvelope<ImportMaterialAcceptedDto>> {
    const correlationId = extractCorrelationIdFromHeaders({
      correlationId: correlationIdHeader,
      requestId: requestIdHeader,
    });
    const result = await this.syncnotesService.importMaterial(dto, {
      idempotencyKey: idempotencyKeyHeader,
      authorizationHeader,
      headerActorId: ownerIdHeader,
      ...(correlationId !== undefined ? { correlationId } : {}),
    });
    return wrapSyncnotesEnvelope(result, requestIdHeader ?? correlationId);
  }

  /** Retrieves authorized structured blocks and locators for a material. */
  @Get([SyncnotesRoute.MATERIAL_CONTENT, SyncnotesContractRoute.MATERIAL_CONTENT])
  @ApiSyncnotesAgentOperation('syncnotes_consultar_contenido', false)
  @ApiGetMaterialContent()
  async getMaterialContent(
    @Param(SyncnotesParam.MATERIAL_ID) materialId: string,
    @Query() query: MaterialContentQueryDto,
    @Headers(SyncnotesHeader.OWNER_ID) ownerIdHeader?: string,
    @Headers(SyncnotesHeader.SYNCNOTES_SCOPE) syncnotesScopeHeader?: string,
    @Headers(SyncnotesHeader.SCOPES) scopesHeader?: string,
    @Headers(HttpHeader.AUTHORIZATION) authorizationHeader?: string,
    @Headers(SyncnotesHeader.REQUEST_ID) requestIdHeader?: string | string[],
  ): Promise<SyncnotesEnvelope<MaterialContentResponseDto>> {
    const result = await this.syncnotesService.getMaterialContent(materialId, query, {
      queryActorId: parseQueryOwnerId(query),
      headerActorId: ownerIdHeader,
      scopes: extractScopeHeaders(syncnotesScopeHeader, scopesHeader),
      authorizationHeader,
      requiredScopes: [DelegatedScope.SYNCNOTES_READ],
    });
    return wrapSyncnotesEnvelope(result, requestIdHeader);
  }

  /** Retrieves the authorized detail card of a study material. */
  @Get([SyncnotesRoute.MATERIAL_BY_ID, SyncnotesContractRoute.MATERIAL_BY_ID])
  @ApiSyncnotesAgentOperation('syncnotes_consultar_material', true)
  @ApiGetMaterialDetail()
  async getMaterialDetail(
    @Param(SyncnotesParam.MATERIAL_ID) materialId: string,
    @Query() query: MaterialDetailQueryDto,
    @Headers(SyncnotesHeader.OWNER_ID) ownerIdHeader?: string,
    @Headers(SyncnotesHeader.SYNCNOTES_SCOPE) syncnotesScopeHeader?: string,
    @Headers(SyncnotesHeader.SCOPES) scopesHeader?: string,
    @Headers(HttpHeader.AUTHORIZATION) authorizationHeader?: string,
    @Headers(SyncnotesHeader.REQUEST_ID) requestIdHeader?: string | string[],
  ): Promise<SyncnotesEnvelope<MaterialDetailResponseDto>> {
    const result = await this.syncnotesService.getMaterialDetail(materialId, {
      queryActorId: parseQueryOwnerId(query),
      headerActorId: ownerIdHeader,
      scopes: extractScopeHeaders(syncnotesScopeHeader, scopesHeader),
      authorizationHeader,
      requiredScopes: [DelegatedScope.SYNCNOTES_READ],
    });
    return wrapSyncnotesEnvelope(result, requestIdHeader);
  }

  /** Logically retires a study material (status REVOKED). */
  @Delete([SyncnotesRoute.MATERIAL_BY_ID, SyncnotesContractRoute.MATERIAL_BY_ID])
  @HttpCode(HttpStatus.OK)
  @ApiSyncnotesAgentOperation('syncnotes_retirar_material', true, 'explicit')
  @ApiRetireMaterial()
  async retireMaterial(
    @Param(SyncnotesParam.MATERIAL_ID) materialId: string,
    @Query() query: RetireMaterialQueryDto,
    @Headers(SyncnotesHeader.OWNER_ID) ownerIdHeader?: string,
    @Headers(SyncnotesHeader.CONFIRMATION_ID)
    confirmationIdHeader?: string | string[],
    @Headers(SyncnotesHeader.IDEMPOTENCY_KEY)
    idempotencyKeyHeader?: string | string[],
    @Headers(SyncnotesHeader.SYNCNOTES_SCOPE) syncnotesScopeHeader?: string,
    @Headers(SyncnotesHeader.SCOPES) scopesHeader?: string,
    @Headers(SyncnotesHeader.CORRELATION_ID)
    correlationIdHeader?: string | string[],
    @Headers(SyncnotesHeader.REQUEST_ID) requestIdHeader?: string | string[],
    @Headers(HttpHeader.AUTHORIZATION) authorizationHeader?: string,
  ): Promise<SyncnotesEnvelope<RetireMaterialResponseDto>> {
    const correlationId = extractCorrelationIdFromHeaders({
      correlationId: correlationIdHeader,
      requestId: requestIdHeader,
    });
    const result = await this.syncnotesService.retireMaterial(materialId, query, {
      requester: {
        queryActorId: parseQueryOwnerId(query),
        headerActorId: ownerIdHeader,
        scopes: extractScopeHeaders(syncnotesScopeHeader, scopesHeader),
        authorizationHeader,
        requiredScopes: [DelegatedScope.SYNCNOTES_WRITE],
      },
      confirmationId: confirmationIdHeader,
      idempotencyKey: idempotencyKeyHeader,
      ...(correlationId !== undefined ? { correlationId } : {}),
    });
    return wrapSyncnotesEnvelope(result, requestIdHeader ?? correlationId);
  }

  /** Idempotently grants VIEWER access on an owned material to a classmate. */
  @Put(SyncnotesRoute.MATERIAL_PERMISSION_BY_GRANTEE)
  @HttpCode(HttpStatus.OK)
  async grantMaterialPermission(
    @Param(SyncnotesParam.MATERIAL_ID) materialId: string,
    @Param(SyncnotesParam.GRANTEE_ID) granteeId: string,
    @Body() dto: GrantMaterialPermissionDto,
    @Headers(SyncnotesHeader.OWNER_ID) ownerIdHeader?: string,
    @Headers(SyncnotesHeader.SYNCNOTES_SCOPE) syncnotesScopeHeader?: string,
    @Headers(SyncnotesHeader.SCOPES) scopesHeader?: string,
    @Headers(HttpHeader.AUTHORIZATION) authorizationHeader?: string,
    @Headers(SyncnotesHeader.REQUEST_ID) requestIdHeader?: string | string[],
  ): Promise<SyncnotesEnvelope<MaterialPermissionItemDto>> {
    const result = await this.materialPermissionsService.grantPermission(
      materialId,
      granteeId,
      dto,
      {
        headerActorId: ownerIdHeader,
        scopes: extractScopeHeaders(syncnotesScopeHeader, scopesHeader),
        authorizationHeader,
        requiredScopes: [DelegatedScope.SYNCNOTES_WRITE],
      },
    );
    return wrapSyncnotesEnvelope(result, requestIdHeader);
  }

  /** Idempotently revokes VIEWER access from a classmate on an owned material. */
  @Delete(SyncnotesRoute.MATERIAL_PERMISSION_BY_GRANTEE)
  @HttpCode(HttpStatus.OK)
  async revokeMaterialPermission(
    @Param(SyncnotesParam.MATERIAL_ID) materialId: string,
    @Param(SyncnotesParam.GRANTEE_ID) granteeId: string,
    @Headers(SyncnotesHeader.OWNER_ID) ownerIdHeader?: string,
    @Headers(SyncnotesHeader.SYNCNOTES_SCOPE) syncnotesScopeHeader?: string,
    @Headers(SyncnotesHeader.SCOPES) scopesHeader?: string,
    @Headers(HttpHeader.AUTHORIZATION) authorizationHeader?: string,
    @Headers(SyncnotesHeader.REQUEST_ID) requestIdHeader?: string | string[],
  ): Promise<SyncnotesEnvelope<{ revoked: true }>> {
    const result = await this.materialPermissionsService.revokePermission(
      materialId,
      granteeId,
      {
        headerActorId: ownerIdHeader,
        scopes: extractScopeHeaders(syncnotesScopeHeader, scopesHeader),
        authorizationHeader,
        requiredScopes: [DelegatedScope.SYNCNOTES_WRITE],
      },
    );
    return wrapSyncnotesEnvelope(result, requestIdHeader);
  }

  /** Lists classmates granted VIEWER access to an owned material. */
  @Get(SyncnotesRoute.MATERIAL_PERMISSIONS)
  async listMaterialPermissions(
    @Param(SyncnotesParam.MATERIAL_ID) materialId: string,
    @Headers(SyncnotesHeader.OWNER_ID) ownerIdHeader?: string,
    @Headers(SyncnotesHeader.SYNCNOTES_SCOPE) syncnotesScopeHeader?: string,
    @Headers(SyncnotesHeader.SCOPES) scopesHeader?: string,
    @Headers(HttpHeader.AUTHORIZATION) authorizationHeader?: string,
    @Headers(SyncnotesHeader.REQUEST_ID) requestIdHeader?: string | string[],
  ): Promise<SyncnotesEnvelope<ListMaterialPermissionsResponseDto>> {
    const result = await this.materialPermissionsService.listPermissions(
      materialId,
      {
        headerActorId: ownerIdHeader,
        scopes: extractScopeHeaders(syncnotesScopeHeader, scopesHeader),
        authorizationHeader,
        requiredScopes: [DelegatedScope.SYNCNOTES_READ],
      },
    );
    return wrapSyncnotesEnvelope(result, requestIdHeader);
  }

  /** Retrieves the persisted status of an asynchronous SyncNotes operation. */
  @Get([SyncnotesRoute.OPERATION_BY_ID, SyncnotesContractRoute.OPERATION_BY_ID])
  @ApiSyncnotesAgentOperation('syncnotes_consultar_operacion', false)
  @ApiGetOperationStatus()
  async getOperationStatus(
    @Param(SyncnotesParam.OPERATION_ID) operationId: string,
    @Query(SyncnotesParam.OWNER_ID) ownerIdQuery?: string,
    @Headers(SyncnotesHeader.OWNER_ID) ownerIdHeader?: string,
    @Headers(SyncnotesHeader.SYNCNOTES_SCOPE) syncnotesScopeHeader?: string,
    @Headers(SyncnotesHeader.SCOPES) scopesHeader?: string,
    @Headers(HttpHeader.AUTHORIZATION) authorizationHeader?: string,
    @Headers(SyncnotesHeader.REQUEST_ID) requestIdHeader?: string | string[],
  ): Promise<SyncnotesEnvelope<OperationStatusDto>> {
    const result = await this.syncnotesService.getOperationStatus(operationId, {
      queryActorId: ownerIdQuery,
      headerActorId: ownerIdHeader,
      scopes: extractScopeHeaders(syncnotesScopeHeader, scopesHeader),
      authorizationHeader,
      requiredScopes: [DelegatedScope.SYNCNOTES_READ],
    });
    return wrapSyncnotesEnvelope(result, requestIdHeader);
  }
}
