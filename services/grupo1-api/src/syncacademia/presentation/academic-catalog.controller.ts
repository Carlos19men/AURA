import {
  Controller,
  Get,
  HttpStatus,
  Req,
  UseFilters,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiForbiddenResponse,
  ApiHeader,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { randomUUID } from 'node:crypto';
import {
  HttpHeader,
  SWAGGER_BEARER_AUTH_NAME,
} from '../../common/constants/http.constants.js';
import { AcademicCatalogService } from '../application/academic-catalog.service.js';
import { SyncacademiaScope } from '../domain/syncacademia.enums.js';
import {
  ErrorCode,
  SYNCACADEMIA_BASE_PATH,
  SYNCACADEMIA_SWAGGER_TAG,
  SyncacademiaErrorDetail,
  SyncacademiaOperationId,
  SyncacademiaRoute,
  SyncacademiaSwaggerText,
} from '../syncacademia.constants.js';
import { AcademicCatalogEnvelopeDto } from './dto/academic-catalog.dto.js';
import { SyncacademiaProblemDto } from './dto/import-schedule.dto.js';
import { SyncacademiaProblemException } from './errors/syncacademia-problem.exception.js';
import { SyncacademiaProblemExceptionFilter } from './filters/syncacademia-problem.filter.js';
import {
  ActorContextGuard,
  RequireSyncacademiaScopes,
  type SyncacademiaAuthenticatedRequest,
} from './guards/actor-context.guard.js';

/** HTTP controller exposing visible academic periods and caller subjects. */
@ApiTags(SYNCACADEMIA_SWAGGER_TAG)
@UseFilters(SyncacademiaProblemExceptionFilter)
@Controller(SYNCACADEMIA_BASE_PATH)
export class AcademicCatalogController {
  constructor(
    private readonly academicCatalogService: AcademicCatalogService,
  ) {}

  @Get(SyncacademiaRoute.CATALOG)
  @UseGuards(ActorContextGuard)
  @RequireSyncacademiaScopes(SyncacademiaScope.READ)
  @ApiBearerAuth(SWAGGER_BEARER_AUTH_NAME)
  @ApiOperation({
    operationId: SyncacademiaOperationId.LIST_CATALOG,
    summary: SyncacademiaSwaggerText.LIST_CATALOG_SUMMARY,
    description: SyncacademiaSwaggerText.LIST_CATALOG_DESCRIPTION,
  })
  @ApiHeader({
    name: HttpHeader.REQUEST_ID,
    required: false,
    description: SyncacademiaSwaggerText.REQUEST_ID_HEADER_DESCRIPTION,
  })
  @ApiOkResponse({
    type: AcademicCatalogEnvelopeDto,
    description: SyncacademiaSwaggerText.LIST_CATALOG_OK_DESCRIPTION,
  })
  @ApiUnauthorizedResponse({
    type: SyncacademiaProblemDto,
    description: SyncacademiaSwaggerText.UNAUTHORIZED_DESCRIPTION,
  })
  @ApiForbiddenResponse({
    type: SyncacademiaProblemDto,
    description: SyncacademiaSwaggerText.FORBIDDEN_DESCRIPTION,
  })
  async getCatalog(
    @Req() request: SyncacademiaAuthenticatedRequest,
  ): Promise<AcademicCatalogEnvelopeDto> {
    if (!request.actor) {
      throw new SyncacademiaProblemException({
        status: HttpStatus.UNAUTHORIZED,
        code: ErrorCode.AUTHENTICATION_REQUIRED,
        detail: SyncacademiaErrorDetail.MISSING_ACTOR_CONTEXT,
      });
    }

    const requestId = request.requestId ?? randomUUID();
    return this.academicCatalogService.getCatalog(
      request.actor.actorId,
      requestId,
    );
  }
}
