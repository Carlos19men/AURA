import {
  Controller,
  Get,
  HttpStatus,
  Param,
  Req,
  UseFilters,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiForbiddenResponse,
  ApiHeader,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiParam,
  ApiServiceUnavailableResponse,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { randomUUID } from 'node:crypto';
import {
  HttpHeader,
  SWAGGER_BEARER_AUTH_NAME,
} from '../../common/constants/http.constants.js';
import { EvaluationQueryService } from '../application/evaluation-query.service.js';
import { SyncacademiaScope } from '../domain/syncacademia.enums.js';
import {
  EvaluationQueryOperationId,
  EvaluationQueryRoute,
  EvaluationQuerySwaggerText,
} from '../evaluation-query.constants.js';
import {
  ErrorCode,
  SYNCACADEMIA_BASE_PATH,
  SYNCACADEMIA_SWAGGER_TAG,
  SyncacademiaErrorDetail,
  SyncacademiaSwaggerText,
} from '../syncacademia.constants.js';
import { EvaluationResponseEnvelopeDto } from './dto/evaluation-query.dto.js';
import { SyncacademiaProblemDto } from './dto/import-schedule.dto.js';
import { SyncacademiaProblemException } from './errors/syncacademia-problem.exception.js';
import { SyncacademiaProblemExceptionFilter } from './filters/syncacademia-problem.filter.js';
import {
  ActorContextGuard,
  RequireSyncacademiaScopes,
  type SyncacademiaAuthenticatedRequest,
} from './guards/actor-context.guard.js';

/** HTTP controller exposing `GET /api/v1/syncacademia/evaluaciones/{evaluationId}`. */
@ApiTags(SYNCACADEMIA_SWAGGER_TAG)
@UseFilters(SyncacademiaProblemExceptionFilter)
@Controller(SYNCACADEMIA_BASE_PATH)
export class EvaluationQueryController {
  constructor(
    private readonly evaluationQueryService: EvaluationQueryService,
  ) {}

  @Get(EvaluationQueryRoute.EVALUATION_BY_ID)
  @UseGuards(ActorContextGuard)
  @RequireSyncacademiaScopes(SyncacademiaScope.READ)
  @ApiBearerAuth(SWAGGER_BEARER_AUTH_NAME)
  @ApiOperation({
    operationId: EvaluationQueryOperationId.GET_EVALUATION,
    summary: EvaluationQuerySwaggerText.GET_SUMMARY,
    description: EvaluationQuerySwaggerText.GET_DESCRIPTION,
  })
  @ApiParam({
    name: 'evaluationId',
    description: EvaluationQuerySwaggerText.EVALUATION_ID_PARAM_DESCRIPTION,
    example: 'eval-example-01',
  })
  @ApiHeader({
    name: HttpHeader.REQUEST_ID,
    required: false,
    description: SyncacademiaSwaggerText.REQUEST_ID_HEADER_DESCRIPTION,
  })
  @ApiOkResponse({
    type: EvaluationResponseEnvelopeDto,
    description: EvaluationQuerySwaggerText.GET_OK_DESCRIPTION,
  })
  @ApiUnauthorizedResponse({
    type: SyncacademiaProblemDto,
    description: EvaluationQuerySwaggerText.UNAUTHORIZED_DESCRIPTION,
  })
  @ApiForbiddenResponse({
    type: SyncacademiaProblemDto,
    description: EvaluationQuerySwaggerText.FORBIDDEN_DESCRIPTION,
  })
  @ApiNotFoundResponse({
    type: SyncacademiaProblemDto,
    description: EvaluationQuerySwaggerText.NOT_FOUND_DESCRIPTION,
  })
  @ApiServiceUnavailableResponse({
    type: SyncacademiaProblemDto,
    description: EvaluationQuerySwaggerText.SERVICE_UNAVAILABLE_DESCRIPTION,
  })
  async getEvaluation(
    @Param('evaluationId') evaluationId: string,
    @Req() request: SyncacademiaAuthenticatedRequest,
  ): Promise<EvaluationResponseEnvelopeDto> {
    if (!request.actor) {
      throw new SyncacademiaProblemException({
        status: HttpStatus.UNAUTHORIZED,
        code: ErrorCode.AUTHENTICATION_REQUIRED,
        detail: SyncacademiaErrorDetail.MISSING_ACTOR_CONTEXT,
      });
    }

    const requestId = request.requestId ?? randomUUID();
    return this.evaluationQueryService.getEvaluation({
      evaluationId,
      actor: request.actor,
      requestId,
    });
  }
}
