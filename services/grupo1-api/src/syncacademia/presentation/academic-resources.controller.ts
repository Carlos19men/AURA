import {
  Controller,
  Get,
  HttpStatus,
  Query,
  Req,
  UseFilters,
  UseGuards,
  UsePipes,
  ValidationPipe,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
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
import { AcademicResourcesService } from '../application/academic-resources.service.js';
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
import { SyncacademiaProblemDto } from './dto/import-schedule.dto.js';
import {
  AcademicResourceListEnvelopeDto,
  ListAcademicResourcesQueryDto,
} from './dto/list-resources.dto.js';
import { SyncacademiaProblemException } from './errors/syncacademia-problem.exception.js';
import { SyncacademiaProblemExceptionFilter } from './filters/syncacademia-problem.filter.js';
import {
  ActorContextGuard,
  RequireSyncacademiaScopes,
  type SyncacademiaAuthenticatedRequest,
} from './guards/actor-context.guard.js';

/** HTTP controller exposing read-only guidance institutional academic resources. */
@ApiTags(SYNCACADEMIA_SWAGGER_TAG)
@UseFilters(SyncacademiaProblemExceptionFilter)
@Controller(SYNCACADEMIA_BASE_PATH)
export class AcademicResourcesController {
  constructor(
    private readonly academicResourcesService: AcademicResourcesService,
  ) {}

  @Get(SyncacademiaRoute.RESOURCES)
  @UseGuards(ActorContextGuard)
  @RequireSyncacademiaScopes(SyncacademiaScope.READ)
  @UsePipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      stopAtFirstError: false,
    }),
  )
  @ApiBearerAuth(SWAGGER_BEARER_AUTH_NAME)
  @ApiOperation({
    operationId: SyncacademiaOperationId.LIST_RESOURCES,
    summary: SyncacademiaSwaggerText.LIST_RESOURCES_SUMMARY,
    description: SyncacademiaSwaggerText.LIST_RESOURCES_DESCRIPTION,
  })
  @ApiHeader({
    name: HttpHeader.REQUEST_ID,
    required: false,
    description: SyncacademiaSwaggerText.REQUEST_ID_HEADER_DESCRIPTION,
  })
  @ApiOkResponse({
    type: AcademicResourceListEnvelopeDto,
    description: SyncacademiaSwaggerText.LIST_RESOURCES_OK_DESCRIPTION,
  })
  @ApiBadRequestResponse({
    type: SyncacademiaProblemDto,
    description: SyncacademiaSwaggerText.LIST_RESOURCES_BAD_REQUEST_DESCRIPTION,
  })
  @ApiUnauthorizedResponse({
    type: SyncacademiaProblemDto,
    description: SyncacademiaSwaggerText.UNAUTHORIZED_DESCRIPTION,
  })
  @ApiForbiddenResponse({
    type: SyncacademiaProblemDto,
    description: SyncacademiaSwaggerText.FORBIDDEN_DESCRIPTION,
  })
  async listResources(
    @Query() query: ListAcademicResourcesQueryDto,
    @Req() request: SyncacademiaAuthenticatedRequest,
  ): Promise<AcademicResourceListEnvelopeDto> {
    if (!request.actor) {
      throw new SyncacademiaProblemException({
        status: HttpStatus.UNAUTHORIZED,
        code: ErrorCode.AUTHENTICATION_REQUIRED,
        detail: SyncacademiaErrorDetail.MISSING_ACTOR_CONTEXT,
      });
    }

    const requestId = request.requestId ?? randomUUID();
    return this.academicResourcesService.listResources(query, requestId);
  }
}
