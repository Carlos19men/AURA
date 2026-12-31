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
  ApiTags,
  ApiUnauthorizedResponse,
  ApiUnprocessableEntityResponse,
} from '@nestjs/swagger';
import { randomUUID } from 'node:crypto';
import {
  HttpHeader,
  SWAGGER_BEARER_AUTH_NAME,
} from '../../common/constants/http.constants.js';
import { ScheduleConfirmationService } from '../application/schedule-confirmation.service.js';
import { SyncacademiaScope } from '../domain/syncacademia.enums.js';
import {
  ScheduleConfirmationOperationId,
  ScheduleConfirmationParam,
  ScheduleConfirmationRoute,
  ScheduleConfirmationSwaggerExample,
  ScheduleConfirmationSwaggerText,
} from '../schedule-confirmation.constants.js';
import {
  ErrorCode,
  SYNCACADEMIA_BASE_PATH,
  SYNCACADEMIA_SWAGGER_TAG,
  SyncacademiaErrorDetail,
  SyncacademiaSwaggerText,
} from '../syncacademia.constants.js';
import { SyncacademiaProblemDto } from './dto/import-schedule.dto.js';
import {
  AcademicLoadEnvelopeDto,
  ConfirmScheduleRequestDto,
  ImportDraftEnvelopeDto,
} from './dto/schedule-confirmation.dto.js';
import { SyncacademiaProblemException } from './errors/syncacademia-problem.exception.js';
import { SyncacademiaProblemExceptionFilter } from './filters/syncacademia-problem.filter.js';
import {
  ActorContextGuard,
  RequireSyncacademiaScopes,
  type SyncacademiaAuthenticatedRequest,
} from './guards/actor-context.guard.js';

const STRICT_VALIDATION_PIPE = new ValidationPipe({
  whitelist: true,
  forbidNonWhitelisted: true,
  transform: true,
  stopAtFirstError: false,
});

/** HTTP controller exposing schedule draft review and confirmation routes. */
@ApiTags(SYNCACADEMIA_SWAGGER_TAG)
@UseFilters(SyncacademiaProblemExceptionFilter)
@Controller(SYNCACADEMIA_BASE_PATH)
export class ScheduleConfirmationController {
  constructor(
    private readonly confirmationService: ScheduleConfirmationService,
  ) {}

  @Get(ScheduleConfirmationRoute.IMPORT_BY_ID)
  @UseGuards(ActorContextGuard)
  @RequireSyncacademiaScopes(SyncacademiaScope.READ)
  @ApiBearerAuth(SWAGGER_BEARER_AUTH_NAME)
  @ApiOperation({
    operationId: ScheduleConfirmationOperationId.GET_IMPORT_DRAFT,
    summary: ScheduleConfirmationSwaggerText.GET_DRAFT_SUMMARY,
    description: ScheduleConfirmationSwaggerText.GET_DRAFT_DESCRIPTION,
  })
  @ApiParam({
    name: ScheduleConfirmationParam.IMPORT_ID,
    description: ScheduleConfirmationSwaggerText.IMPORT_ID_PARAM_DESCRIPTION,
    example: ScheduleConfirmationSwaggerExample.IMPORT_ID,
  })
  @ApiHeader({
    name: HttpHeader.REQUEST_ID,
    required: false,
    description: SyncacademiaSwaggerText.REQUEST_ID_HEADER_DESCRIPTION,
  })
  @ApiOkResponse({
    type: ImportDraftEnvelopeDto,
    description: ScheduleConfirmationSwaggerText.GET_DRAFT_OK_DESCRIPTION,
  })
  @ApiBadRequestResponse({
    type: SyncacademiaProblemDto,
    description: ScheduleConfirmationSwaggerText.BAD_REQUEST_DESCRIPTION,
  })
  @ApiUnauthorizedResponse({
    type: SyncacademiaProblemDto,
    description: ScheduleConfirmationSwaggerText.UNAUTHORIZED_DESCRIPTION,
  })
  @ApiForbiddenResponse({
    type: SyncacademiaProblemDto,
    description: ScheduleConfirmationSwaggerText.FORBIDDEN_DESCRIPTION,
  })
  @ApiNotFoundResponse({
    type: SyncacademiaProblemDto,
    description: ScheduleConfirmationSwaggerText.NOT_FOUND_DESCRIPTION,
  })
  @ApiConflictResponse({
    type: SyncacademiaProblemDto,
    description: ScheduleConfirmationSwaggerText.CONFLICT_DESCRIPTION,
  })
  @ApiUnprocessableEntityResponse({
    type: SyncacademiaProblemDto,
    description: ScheduleConfirmationSwaggerText.UNPROCESSABLE_ENTITY_DESCRIPTION,
  })
  async getImportDraft(
    @Param(ScheduleConfirmationParam.IMPORT_ID) importId: string,
    @Req() request: SyncacademiaAuthenticatedRequest,
  ): Promise<ImportDraftEnvelopeDto> {
    if (!request.actor) {
      throw new SyncacademiaProblemException({
        status: HttpStatus.UNAUTHORIZED,
        code: ErrorCode.AUTHENTICATION_REQUIRED,
        detail: SyncacademiaErrorDetail.MISSING_ACTOR_CONTEXT,
      });
    }

    const requestId = request.requestId ?? randomUUID();
    return this.confirmationService.getImportDraft(
      importId,
      request.actor,
      requestId,
    );
  }

  @Post(ScheduleConfirmationRoute.CONFIRM_IMPORT)
  @HttpCode(HttpStatus.OK)
  @UseGuards(ActorContextGuard)
  @RequireSyncacademiaScopes(SyncacademiaScope.WRITE)
  @UsePipes(STRICT_VALIDATION_PIPE)
  @ApiBearerAuth(SWAGGER_BEARER_AUTH_NAME)
  @ApiOperation({
    operationId: ScheduleConfirmationOperationId.CONFIRM_SCHEDULE,
    summary: ScheduleConfirmationSwaggerText.CONFIRM_SUMMARY,
    description: ScheduleConfirmationSwaggerText.CONFIRM_DESCRIPTION,
  })
  @ApiParam({
    name: ScheduleConfirmationParam.IMPORT_ID,
    description: ScheduleConfirmationSwaggerText.IMPORT_ID_PARAM_DESCRIPTION,
    example: ScheduleConfirmationSwaggerExample.IMPORT_ID,
  })
  @ApiHeader({
    name: HttpHeader.IDEMPOTENCY_KEY,
    required: true,
    description: ScheduleConfirmationSwaggerText.IDEMPOTENCY_HEADER_DESCRIPTION,
  })
  @ApiHeader({
    name: HttpHeader.CONFIRMATION_ID,
    required: true,
    description: ScheduleConfirmationSwaggerText.CONFIRMATION_HEADER_DESCRIPTION,
  })
  @ApiHeader({
    name: HttpHeader.REQUEST_ID,
    required: false,
    description: SyncacademiaSwaggerText.REQUEST_ID_HEADER_DESCRIPTION,
  })
  @ApiBody({ type: ConfirmScheduleRequestDto })
  @ApiOkResponse({
    type: AcademicLoadEnvelopeDto,
    description: ScheduleConfirmationSwaggerText.CONFIRM_OK_DESCRIPTION,
  })
  @ApiBadRequestResponse({
    type: SyncacademiaProblemDto,
    description: ScheduleConfirmationSwaggerText.BAD_REQUEST_DESCRIPTION,
  })
  @ApiUnauthorizedResponse({
    type: SyncacademiaProblemDto,
    description: ScheduleConfirmationSwaggerText.UNAUTHORIZED_DESCRIPTION,
  })
  @ApiForbiddenResponse({
    type: SyncacademiaProblemDto,
    description: ScheduleConfirmationSwaggerText.FORBIDDEN_DESCRIPTION,
  })
  @ApiNotFoundResponse({
    type: SyncacademiaProblemDto,
    description: ScheduleConfirmationSwaggerText.NOT_FOUND_DESCRIPTION,
  })
  @ApiConflictResponse({
    type: SyncacademiaProblemDto,
    description: ScheduleConfirmationSwaggerText.CONFLICT_DESCRIPTION,
  })
  @ApiUnprocessableEntityResponse({
    type: SyncacademiaProblemDto,
    description: ScheduleConfirmationSwaggerText.UNPROCESSABLE_ENTITY_DESCRIPTION,
  })
  async confirmScheduleImport(
    @Param(ScheduleConfirmationParam.IMPORT_ID) importId: string,
    @Body() dto: ConfirmScheduleRequestDto,
    @Req() request: SyncacademiaAuthenticatedRequest,
    @Headers(HttpHeader.IDEMPOTENCY_KEY_LOWER) idempotencyKey?: string,
    @Headers(HttpHeader.CONFIRMATION_ID_LOWER) confirmationId?: string,
  ): Promise<AcademicLoadEnvelopeDto> {
    if (!request.actor) {
      throw new SyncacademiaProblemException({
        status: HttpStatus.UNAUTHORIZED,
        code: ErrorCode.AUTHENTICATION_REQUIRED,
        detail: SyncacademiaErrorDetail.MISSING_ACTOR_CONTEXT,
      });
    }

    const requestId = request.requestId ?? randomUUID();
    return this.confirmationService.confirmScheduleImport(
      importId,
      dto,
      request.actor,
      { requestId, idempotencyKey, confirmationId },
    );
  }
}
