import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Req,
  UseFilters,
  UseGuards,
  UsePipes,
  ValidationPipe,
} from '@nestjs/common';
import {
  ApiAcceptedResponse,
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiBody,
  ApiConflictResponse,
  ApiForbiddenResponse,
  ApiHeader,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiPayloadTooLargeResponse,
  ApiResponse,
  ApiTags,
  ApiUnauthorizedResponse,
  ApiUnprocessableEntityResponse,
} from '@nestjs/swagger';
import { randomUUID } from 'node:crypto';
import {
  HttpHeader,
  MimeType,
  SWAGGER_BEARER_AUTH_NAME,
} from '../../common/constants/http.constants.js';
import {
  SyncacademiaService,
  type SyncacademiaHealthResponse,
} from '../application/syncacademia.service.js';
import {
  ScheduleImportPurpose,
  SyncacademiaScope,
} from '../domain/syncacademia.enums.js';
import {
  ErrorCode,
  SYNCACADEMIA_BASE_PATH,
  SYNCACADEMIA_SWAGGER_TAG,
  SyncacademiaErrorDetail,
  SyncacademiaOperationId,
  SyncacademiaParam,
  SyncacademiaRoute,
  SyncacademiaSwaggerExample,
  SyncacademiaSwaggerText,
} from '../syncacademia.constants.js';
import {
  ImportScheduleRequestDto,
  ScheduleImportAcceptedEnvelopeDto,
  SyncacademiaProblemDto,
} from './dto/import-schedule.dto.js';
import { OperationStatusEnvelopeDto } from './dto/operation-status.dto.js';
import { SyncacademiaProblemException } from './errors/syncacademia-problem.exception.js';
import { SyncacademiaProblemExceptionFilter } from './filters/syncacademia-problem.filter.js';
import {
  ActorContextGuard,
  RequireSyncacademiaScopes,
  type SyncacademiaAuthenticatedRequest,
} from './guards/actor-context.guard.js';

/** HTTP controller exposing SyncAcademia health and schedule import routes. */
@ApiTags(SYNCACADEMIA_SWAGGER_TAG)
@UseFilters(SyncacademiaProblemExceptionFilter)
@Controller(SYNCACADEMIA_BASE_PATH)
export class SyncacademiaController {
  constructor(private readonly syncacademiaService: SyncacademiaService) {}

  @Get()
  @ApiOperation({ summary: SyncacademiaSwaggerText.HEALTH_SUMMARY })
  @ApiOkResponse({ description: SyncacademiaSwaggerText.HEALTH_OK_DESCRIPTION })
  getHealth(): SyncacademiaHealthResponse {
    return this.syncacademiaService.getHealth();
  }

  @Post(SyncacademiaRoute.SCHEDULE_IMPORTS)
  @HttpCode(HttpStatus.ACCEPTED)
  @UseGuards(ActorContextGuard)
  @RequireSyncacademiaScopes(SyncacademiaScope.WRITE)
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
    operationId: SyncacademiaOperationId.IMPORT_SCHEDULE,
    summary: SyncacademiaSwaggerText.IMPORT_SUMMARY,
    description: SyncacademiaSwaggerText.IMPORT_DESCRIPTION,
  })
  @ApiHeader({
    name: HttpHeader.IDEMPOTENCY_KEY,
    required: false,
    description: SyncacademiaSwaggerText.IDEMPOTENCY_HEADER_DESCRIPTION,
  })
  @ApiHeader({
    name: HttpHeader.REQUEST_ID,
    required: false,
    description: SyncacademiaSwaggerText.REQUEST_ID_HEADER_DESCRIPTION,
  })
  @ApiBody({
    type: ImportScheduleRequestDto,
    examples: {
      validPdf: {
        summary: SyncacademiaSwaggerText.VALID_PDF_EXAMPLE_SUMMARY,
        value: {
          documentId: SyncacademiaSwaggerExample.DOCUMENT_ID,
          periodId: SyncacademiaSwaggerExample.PERIOD_ID,
          purpose: ScheduleImportPurpose.ACADEMIC_SCHEDULE_IMPORT,
          declaredFormat: MimeType.APPLICATION_PDF,
        },
      },
    },
  })
  @ApiAcceptedResponse({
    type: ScheduleImportAcceptedEnvelopeDto,
    description: SyncacademiaSwaggerText.ACCEPTED_DESCRIPTION,
  })
  @ApiBadRequestResponse({
    type: SyncacademiaProblemDto,
    description: SyncacademiaSwaggerText.BAD_REQUEST_DESCRIPTION,
  })
  @ApiUnauthorizedResponse({
    type: SyncacademiaProblemDto,
    description: SyncacademiaSwaggerText.UNAUTHORIZED_DESCRIPTION,
  })
  @ApiForbiddenResponse({
    type: SyncacademiaProblemDto,
    description: SyncacademiaSwaggerText.FORBIDDEN_DESCRIPTION,
  })
  @ApiNotFoundResponse({
    type: SyncacademiaProblemDto,
    description: SyncacademiaSwaggerText.NOT_FOUND_DESCRIPTION,
  })
  @ApiConflictResponse({
    type: SyncacademiaProblemDto,
    description: SyncacademiaSwaggerText.CONFLICT_DESCRIPTION,
  })
  @ApiPayloadTooLargeResponse({
    type: SyncacademiaProblemDto,
    description: SyncacademiaSwaggerText.PAYLOAD_TOO_LARGE_DESCRIPTION,
  })
  @ApiResponse({
    status: HttpStatus.UNSUPPORTED_MEDIA_TYPE,
    type: SyncacademiaProblemDto,
    description: SyncacademiaSwaggerText.UNSUPPORTED_MEDIA_TYPE_DESCRIPTION,
  })
  @ApiUnprocessableEntityResponse({
    type: SyncacademiaProblemDto,
    description: SyncacademiaSwaggerText.UNPROCESSABLE_ENTITY_DESCRIPTION,
  })
  async receiveScheduleImport(
    @Body() dto: ImportScheduleRequestDto,
    @Req() request: SyncacademiaAuthenticatedRequest,
    @Headers(HttpHeader.IDEMPOTENCY_KEY_LOWER) idempotencyKey?: string,
  ): Promise<ScheduleImportAcceptedEnvelopeDto> {
    if (!request.actor) {
      throw new SyncacademiaProblemException({
        status: HttpStatus.UNAUTHORIZED,
        code: ErrorCode.AUTHENTICATION_REQUIRED,
        detail: SyncacademiaErrorDetail.MISSING_ACTOR_CONTEXT,
      });
    }

    const requestId = request.requestId ?? randomUUID();
    return this.syncacademiaService.receiveScheduleImport(dto, request.actor, {
      requestId,
      idempotencyKey,
    });
  }

  @Get(SyncacademiaRoute.OPERATION_BY_ID)
  @UseGuards(ActorContextGuard)
  @RequireSyncacademiaScopes(SyncacademiaScope.READ)
  @ApiBearerAuth(SWAGGER_BEARER_AUTH_NAME)
  @ApiOperation({
    operationId: SyncacademiaOperationId.GET_OPERATION_STATUS,
    summary: SyncacademiaSwaggerText.GET_OPERATION_SUMMARY,
    description: SyncacademiaSwaggerText.GET_OPERATION_DESCRIPTION,
  })
  @ApiParam({
    name: SyncacademiaParam.OPERATION_ID,
    description: SyncacademiaSwaggerText.OPERATION_ID_PARAM_DESCRIPTION,
    example: SyncacademiaSwaggerExample.OPERATION_ID,
  })
  @ApiHeader({
    name: HttpHeader.REQUEST_ID,
    required: false,
    description: SyncacademiaSwaggerText.REQUEST_ID_HEADER_DESCRIPTION,
  })
  @ApiOkResponse({
    type: OperationStatusEnvelopeDto,
    description: SyncacademiaSwaggerText.GET_OPERATION_OK_DESCRIPTION,
  })
  @ApiBadRequestResponse({
    type: SyncacademiaProblemDto,
    description: SyncacademiaSwaggerText.BAD_REQUEST_DESCRIPTION,
  })
  @ApiUnauthorizedResponse({
    type: SyncacademiaProblemDto,
    description: SyncacademiaSwaggerText.UNAUTHORIZED_DESCRIPTION,
  })
  @ApiForbiddenResponse({
    type: SyncacademiaProblemDto,
    description: SyncacademiaSwaggerText.FORBIDDEN_DESCRIPTION,
  })
  @ApiNotFoundResponse({
    type: SyncacademiaProblemDto,
    description: SyncacademiaSwaggerText.NOT_FOUND_DESCRIPTION,
  })
  async getOperationStatus(
    @Param(SyncacademiaParam.OPERATION_ID) operationId: string,
    @Req() request: SyncacademiaAuthenticatedRequest,
  ): Promise<OperationStatusEnvelopeDto> {
    if (!request.actor) {
      throw new SyncacademiaProblemException({
        status: HttpStatus.UNAUTHORIZED,
        code: ErrorCode.AUTHENTICATION_REQUIRED,
        detail: SyncacademiaErrorDetail.MISSING_ACTOR_CONTEXT,
      });
    }

    const requestId = request.requestId ?? randomUUID();
    return this.syncacademiaService.getOperationStatus(
      operationId,
      request.actor,
      requestId,
    );
  }
}
