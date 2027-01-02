import {
  Body,
  Controller,
  Headers,
  HttpStatus,
  Param,
  Put,
  Req,
  UseFilters,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiBody,
  ApiConflictResponse,
  ApiExtraModels,
  ApiForbiddenResponse,
  ApiHeader,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiTags,
  ApiUnauthorizedResponse,
  ApiUnprocessableEntityResponse,
  getSchemaPath,
} from '@nestjs/swagger';
import { randomUUID } from 'node:crypto';
import {
  HttpHeader,
  SWAGGER_BEARER_AUTH_NAME,
} from '../../common/constants/http.constants.js';
import { AcademicReferencesService } from '../application/academic-references.service.js';
import { ResourceCatalogService } from '../application/resource-catalog.service.js';
import { SyncacademiaScope } from '../domain/syncacademia.enums.js';
import {
  ResourceCatalogOperationId,
  ResourceCatalogRoute,
  ResourceCatalogSwaggerExample,
  ResourceCatalogSwaggerText,
} from '../resource-catalog.constants.js';
import {
  ErrorCode,
  SYNCACADEMIA_BASE_PATH,
  SYNCACADEMIA_SWAGGER_TAG,
  SyncacademiaErrorDetail,
  SyncacademiaSwaggerText,
} from '../syncacademia.constants.js';
import {
  UpsertAcademicDateReferenceDto,
  UpsertEvaluationReferenceDto,
  type UpsertReferenceRequestDto,
} from './dto/academic-reference.dto.js';
import { SyncacademiaProblemDto } from './dto/import-schedule.dto.js';
import {
  ReferenceRecordEnvelopeDto,
  UpsertResourceReferenceDto,
} from './dto/resource-catalog.dto.js';
import { ReferenceUpsertValidationPipe } from './validators/reference-upsert-validation.pipe.js';
import { SyncacademiaProblemException } from './errors/syncacademia-problem.exception.js';
import { SyncacademiaProblemExceptionFilter } from './filters/syncacademia-problem.filter.js';
import {
  ActorContextGuard,
  RequireSyncacademiaScopes,
  type SyncacademiaAuthenticatedRequest,
} from './guards/actor-context.guard.js';

/** HTTP controller exposing SyncAcademia administrative reference routes. */
@ApiTags(SYNCACADEMIA_SWAGGER_TAG)
@ApiExtraModels(
  UpsertResourceReferenceDto,
  UpsertEvaluationReferenceDto,
  UpsertAcademicDateReferenceDto,
)
@UseFilters(SyncacademiaProblemExceptionFilter)
@Controller(SYNCACADEMIA_BASE_PATH)
export class ResourceCatalogController {
  constructor(
    private readonly resourceCatalogService: ResourceCatalogService,
    private readonly academicReferencesService: AcademicReferencesService,
  ) {}

  @Put(ResourceCatalogRoute.REFERENCES_BY_ID)
  @UseGuards(ActorContextGuard)
  @RequireSyncacademiaScopes(SyncacademiaScope.ADMIN)
  @ApiBearerAuth(SWAGGER_BEARER_AUTH_NAME)
  @ApiOperation({
    operationId: ResourceCatalogOperationId.UPSERT_REFERENCE,
    summary: ResourceCatalogSwaggerText.UPSERT_SUMMARY,
    description: ResourceCatalogSwaggerText.UPSERT_DESCRIPTION,
  })
  @ApiParam({
    name: 'referenceId',
    description: ResourceCatalogSwaggerText.REFERENCE_ID_PARAM_DESCRIPTION,
    example: ResourceCatalogSwaggerExample.RESOURCE_ID,
  })
  @ApiHeader({
    name: HttpHeader.IDEMPOTENCY_KEY,
    required: true,
    description: ResourceCatalogSwaggerText.IDEMPOTENCY_HEADER_DESCRIPTION,
  })
  @ApiHeader({
    name: HttpHeader.CONFIRMATION_ID,
    required: true,
    description: ResourceCatalogSwaggerText.CONFIRMATION_HEADER_DESCRIPTION,
  })
  @ApiHeader({
    name: HttpHeader.REQUEST_ID,
    required: false,
    description: SyncacademiaSwaggerText.REQUEST_ID_HEADER_DESCRIPTION,
  })
  @ApiBody({
    schema: {
      oneOf: [
        { $ref: getSchemaPath(UpsertResourceReferenceDto) },
        { $ref: getSchemaPath(UpsertEvaluationReferenceDto) },
        { $ref: getSchemaPath(UpsertAcademicDateReferenceDto) },
      ],
    },
  })
  @ApiOkResponse({
    type: ReferenceRecordEnvelopeDto,
    description: ResourceCatalogSwaggerText.UPSERT_OK_DESCRIPTION,
  })
  @ApiBadRequestResponse({
    type: SyncacademiaProblemDto,
    description: ResourceCatalogSwaggerText.BAD_REQUEST_DESCRIPTION,
  })
  @ApiUnauthorizedResponse({
    type: SyncacademiaProblemDto,
    description: ResourceCatalogSwaggerText.UNAUTHORIZED_DESCRIPTION,
  })
  @ApiForbiddenResponse({
    type: SyncacademiaProblemDto,
    description: ResourceCatalogSwaggerText.FORBIDDEN_DESCRIPTION,
  })
  @ApiNotFoundResponse({
    type: SyncacademiaProblemDto,
    description: ResourceCatalogSwaggerText.NOT_FOUND_DESCRIPTION,
  })
  @ApiConflictResponse({
    type: SyncacademiaProblemDto,
    description: ResourceCatalogSwaggerText.CONFLICT_DESCRIPTION,
  })
  @ApiUnprocessableEntityResponse({
    type: SyncacademiaProblemDto,
    description: ResourceCatalogSwaggerText.UNPROCESSABLE_ENTITY_DESCRIPTION,
  })
  async upsertReference(
    @Param('referenceId') referenceId: string,
    @Body(ReferenceUpsertValidationPipe) dto: UpsertReferenceRequestDto,
    @Req() request: SyncacademiaAuthenticatedRequest,
    @Headers(HttpHeader.IDEMPOTENCY_KEY_LOWER) idempotencyKey?: string,
    @Headers(HttpHeader.CONFIRMATION_ID_LOWER) confirmationId?: string,
  ): Promise<ReferenceRecordEnvelopeDto> {
    if (!request.actor) {
      throw new SyncacademiaProblemException({
        status: HttpStatus.UNAUTHORIZED,
        code: ErrorCode.AUTHENTICATION_REQUIRED,
        detail: SyncacademiaErrorDetail.MISSING_ACTOR_CONTEXT,
      });
    }

    const requestId = request.requestId ?? randomUUID();
    const headerContext = { requestId, idempotencyKey, confirmationId };

    if (
      dto instanceof UpsertEvaluationReferenceDto ||
      dto instanceof UpsertAcademicDateReferenceDto
    ) {
      return this.academicReferencesService.upsertReference(
        referenceId,
        dto,
        request.actor,
        headerContext,
      );
    }

    return this.resourceCatalogService.upsertResourceReference(
      referenceId,
      dto,
      request.actor,
      headerContext,
    );
  }
}
