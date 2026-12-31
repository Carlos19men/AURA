import { randomUUID } from 'node:crypto';
import {
  Body,
  Controller,
  Delete,
  Get,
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
  ApiBearerAuth,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { SWAGGER_BEARER_AUTH_NAME } from '../../common/constants/http.constants.js';
import { EvaluationPlanService } from '../application/evaluation-plan.service.js';
import type {
  EvaluationPlanDeleteData,
  EvaluationPlanEnvelope,
  EvaluationPlanListData,
  EvaluationPlanView,
} from '../domain/evaluation-plan.types.js';
import { SyncacademiaScope } from '../domain/syncacademia.enums.js';
import {
  EvaluationPlanOperationId,
  EvaluationPlanParam,
  EvaluationPlanRoute,
  EvaluationPlanSwaggerText,
} from '../evaluation-plan.constants.js';
import {
  ErrorCode,
  SYNCACADEMIA_BASE_PATH,
  SYNCACADEMIA_SWAGGER_TAG,
  SyncacademiaErrorDetail,
} from '../syncacademia.constants.js';
import { ConfirmEvaluationPlanRequestDto } from './dto/evaluation-plan.dto.js';
import { SyncacademiaProblemException } from './errors/syncacademia-problem.exception.js';
import { SyncacademiaProblemExceptionFilter } from './filters/syncacademia-problem.filter.js';
import {
  ActorContextGuard,
  RequireSyncacademiaScopes,
  type SyncacademiaAuthenticatedRequest,
} from './guards/actor-context.guard.js';

/** HTTP controller exposing per-user confirmed evaluation plan endpoints. */
@ApiTags(SYNCACADEMIA_SWAGGER_TAG)
@ApiBearerAuth(SWAGGER_BEARER_AUTH_NAME)
@UseFilters(SyncacademiaProblemExceptionFilter)
@UseGuards(ActorContextGuard)
@Controller(SYNCACADEMIA_BASE_PATH)
export class EvaluationPlanController {
  constructor(
    private readonly evaluationPlanService: EvaluationPlanService,
  ) {}

  @Post(EvaluationPlanRoute.ROOT)
  @HttpCode(HttpStatus.OK)
  @RequireSyncacademiaScopes(SyncacademiaScope.WRITE)
  @UsePipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  )
  @ApiOperation({
    operationId: EvaluationPlanOperationId.CONFIRM,
    summary: EvaluationPlanSwaggerText.CONFIRM_SUMMARY,
    description: EvaluationPlanSwaggerText.CONFIRM_DESCRIPTION,
  })
  @ApiOkResponse({
    description: EvaluationPlanSwaggerText.CONFIRM_OK_DESCRIPTION,
  })
  async confirmPlan(
    @Body() dto: ConfirmEvaluationPlanRequestDto,
    @Req() request: SyncacademiaAuthenticatedRequest,
  ): Promise<EvaluationPlanEnvelope<EvaluationPlanView>> {
    const actor = this.requireActor(request);
    return this.evaluationPlanService.confirmPlan(
      actor.actorId,
      {
        documentId: dto.documentId,
        courseName: dto.courseName,
        evaluations: dto.evaluations.map((item) => ({
          title: item.title,
          date: item.date,
          time: item.time ?? null,
          weight: item.weight ?? null,
        })),
      },
      request.requestId ?? randomUUID(),
    );
  }

  @Get(EvaluationPlanRoute.ROOT)
  @RequireSyncacademiaScopes(SyncacademiaScope.READ)
  @ApiOperation({
    operationId: EvaluationPlanOperationId.LIST,
    summary: EvaluationPlanSwaggerText.LIST_SUMMARY,
  })
  @ApiOkResponse({
    description: EvaluationPlanSwaggerText.LIST_OK_DESCRIPTION,
  })
  async listPlans(
    @Req() request: SyncacademiaAuthenticatedRequest,
  ): Promise<EvaluationPlanEnvelope<EvaluationPlanListData>> {
    const actor = this.requireActor(request);
    return this.evaluationPlanService.listPlans(
      actor.actorId,
      request.requestId ?? randomUUID(),
    );
  }

  @Delete(EvaluationPlanRoute.BY_ID)
  @HttpCode(HttpStatus.OK)
  @RequireSyncacademiaScopes(SyncacademiaScope.WRITE)
  @ApiOperation({
    operationId: EvaluationPlanOperationId.DELETE,
    summary: EvaluationPlanSwaggerText.DELETE_SUMMARY,
  })
  @ApiOkResponse({
    description: EvaluationPlanSwaggerText.DELETE_OK_DESCRIPTION,
  })
  async deletePlan(
    @Param(EvaluationPlanParam.PLAN_ID) planId: string,
    @Req() request: SyncacademiaAuthenticatedRequest,
  ): Promise<EvaluationPlanEnvelope<EvaluationPlanDeleteData>> {
    const actor = this.requireActor(request);
    return this.evaluationPlanService.deletePlan(
      actor.actorId,
      planId,
      request.requestId ?? randomUUID(),
    );
  }

  private requireActor(request: SyncacademiaAuthenticatedRequest) {
    if (!request.actor) {
      throw new SyncacademiaProblemException({
        status: HttpStatus.UNAUTHORIZED,
        code: ErrorCode.AUTHENTICATION_REQUIRED,
        detail: SyncacademiaErrorDetail.MISSING_ACTOR_CONTEXT,
      });
    }
    return request.actor;
  }
}
