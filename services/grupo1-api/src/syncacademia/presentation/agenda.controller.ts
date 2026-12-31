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
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnauthorizedResponse,
  ApiUnprocessableEntityResponse,
} from '@nestjs/swagger';
import { randomUUID } from 'node:crypto';
import {
  HttpHeader,
  SWAGGER_BEARER_AUTH_NAME,
} from '../../common/constants/http.constants.js';
import {
  AgendaOperationId,
  AgendaRoute,
  AgendaSwaggerText,
} from '../agenda.constants.js';
import { AgendaService } from '../application/agenda.service.js';
import { SyncacademiaScope } from '../domain/syncacademia.enums.js';
import {
  ErrorCode,
  SYNCACADEMIA_BASE_PATH,
  SYNCACADEMIA_SWAGGER_TAG,
  SyncacademiaErrorDetail,
  SyncacademiaSwaggerText,
} from '../syncacademia.constants.js';
import { AgendaEnvelopeDto, GetAgendaQueryDto } from './dto/agenda.dto.js';
import { SyncacademiaProblemDto } from './dto/import-schedule.dto.js';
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

/** HTTP controller exposing projected class occurrences from the confirmed schedule. */
@ApiTags(SYNCACADEMIA_SWAGGER_TAG)
@UseFilters(SyncacademiaProblemExceptionFilter)
@Controller(SYNCACADEMIA_BASE_PATH)
export class AgendaController {
  constructor(private readonly agendaService: AgendaService) {}

  @Get(AgendaRoute.AGENDA)
  @UseGuards(ActorContextGuard)
  @RequireSyncacademiaScopes(SyncacademiaScope.READ)
  @UsePipes(STRICT_VALIDATION_PIPE)
  @ApiBearerAuth(SWAGGER_BEARER_AUTH_NAME)
  @ApiOperation({
    operationId: AgendaOperationId.GET_AGENDA,
    summary: AgendaSwaggerText.GET_AGENDA_SUMMARY,
    description: AgendaSwaggerText.GET_AGENDA_DESCRIPTION,
  })
  @ApiHeader({
    name: HttpHeader.REQUEST_ID,
    required: false,
    description: SyncacademiaSwaggerText.REQUEST_ID_HEADER_DESCRIPTION,
  })
  @ApiOkResponse({
    type: AgendaEnvelopeDto,
    description: AgendaSwaggerText.GET_AGENDA_OK_DESCRIPTION,
  })
  @ApiBadRequestResponse({
    type: SyncacademiaProblemDto,
    description: AgendaSwaggerText.BAD_REQUEST_DESCRIPTION,
  })
  @ApiUnauthorizedResponse({
    type: SyncacademiaProblemDto,
    description: AgendaSwaggerText.UNAUTHORIZED_DESCRIPTION,
  })
  @ApiForbiddenResponse({
    type: SyncacademiaProblemDto,
    description: AgendaSwaggerText.FORBIDDEN_DESCRIPTION,
  })
  @ApiNotFoundResponse({
    type: SyncacademiaProblemDto,
    description: AgendaSwaggerText.NOT_FOUND_DESCRIPTION,
  })
  @ApiUnprocessableEntityResponse({
    type: SyncacademiaProblemDto,
    description: AgendaSwaggerText.UNPROCESSABLE_ENTITY_DESCRIPTION,
  })
  async getAgenda(
    @Query() query: GetAgendaQueryDto,
    @Req() request: SyncacademiaAuthenticatedRequest,
  ): Promise<AgendaEnvelopeDto> {
    if (!request.actor) {
      throw new SyncacademiaProblemException({
        status: HttpStatus.UNAUTHORIZED,
        code: ErrorCode.AUTHENTICATION_REQUIRED,
        detail: SyncacademiaErrorDetail.MISSING_ACTOR_CONTEXT,
      });
    }

    const requestId = request.requestId ?? randomUUID();
    return this.agendaService.getAgenda({
      query,
      actorExternalId: request.actor.actorId,
      requestId,
    });
  }
}
