import { randomUUID } from 'node:crypto';
import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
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
import { CanvasService } from '../application/canvas.service.js';
import {
  CanvasOperationId,
  CanvasRoute,
  CanvasSwaggerText,
} from '../canvas.constants.js';
import type {
  CanvasEnvelope,
  CanvasStatusData,
  CanvasSyncResultData,
} from '../domain/canvas.types.js';
import { SyncacademiaScope } from '../domain/syncacademia.enums.js';
import {
  ErrorCode,
  SYNCACADEMIA_BASE_PATH,
  SYNCACADEMIA_SWAGGER_TAG,
  SyncacademiaErrorDetail,
} from '../syncacademia.constants.js';
import {
  CanvasStatusDataDto,
  CanvasSyncResultDataDto,
  ConnectCanvasRequestDto,
} from './dto/canvas.dto.js';
import { SyncacademiaProblemException } from './errors/syncacademia-problem.exception.js';
import { SyncacademiaProblemExceptionFilter } from './filters/syncacademia-problem.filter.js';
import {
  ActorContextGuard,
  RequireSyncacademiaScopes,
  type SyncacademiaAuthenticatedRequest,
} from './guards/actor-context.guard.js';

/** HTTP controller exposing per-user Canvas connection and sync endpoints. */
@ApiTags(SYNCACADEMIA_SWAGGER_TAG)
@ApiBearerAuth(SWAGGER_BEARER_AUTH_NAME)
@UseFilters(SyncacademiaProblemExceptionFilter)
@UseGuards(ActorContextGuard)
@Controller(SYNCACADEMIA_BASE_PATH)
export class CanvasController {
  constructor(private readonly canvasService: CanvasService) {}

  @Get(CanvasRoute.STATUS)
  @RequireSyncacademiaScopes(SyncacademiaScope.READ)
  @ApiOperation({
    operationId: CanvasOperationId.GET_STATUS,
    summary: CanvasSwaggerText.STATUS_SUMMARY,
  })
  @ApiOkResponse({
    type: CanvasStatusDataDto,
    description: CanvasSwaggerText.STATUS_OK_DESCRIPTION,
  })
  async getStatus(
    @Req() request: SyncacademiaAuthenticatedRequest,
  ): Promise<CanvasEnvelope<CanvasStatusData>> {
    const actor = this.requireActor(request);
    return this.canvasService.getStatus(
      actor.actorId,
      request.requestId ?? randomUUID(),
    );
  }

  @Post(CanvasRoute.CONNECT)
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
    operationId: CanvasOperationId.CONNECT,
    summary: CanvasSwaggerText.CONNECT_SUMMARY,
    description: CanvasSwaggerText.CONNECT_DESCRIPTION,
  })
  @ApiOkResponse({
    type: CanvasStatusDataDto,
    description: CanvasSwaggerText.CONNECT_OK_DESCRIPTION,
  })
  async connect(
    @Body() dto: ConnectCanvasRequestDto,
    @Req() request: SyncacademiaAuthenticatedRequest,
  ): Promise<CanvasEnvelope<CanvasStatusData>> {
    const actor = this.requireActor(request);
    return this.canvasService.connect(
      actor.actorId,
      dto.token,
      request.requestId ?? randomUUID(),
    );
  }

  @Delete(CanvasRoute.DISCONNECT)
  @HttpCode(HttpStatus.OK)
  @RequireSyncacademiaScopes(SyncacademiaScope.WRITE)
  @ApiOperation({
    operationId: CanvasOperationId.DISCONNECT,
    summary: CanvasSwaggerText.DISCONNECT_SUMMARY,
  })
  @ApiOkResponse({
    type: CanvasStatusDataDto,
    description: CanvasSwaggerText.DISCONNECT_OK_DESCRIPTION,
  })
  async disconnect(
    @Req() request: SyncacademiaAuthenticatedRequest,
  ): Promise<CanvasEnvelope<CanvasStatusData>> {
    const actor = this.requireActor(request);
    return this.canvasService.disconnect(
      actor.actorId,
      request.requestId ?? randomUUID(),
    );
  }

  @Post(CanvasRoute.SYNC)
  @HttpCode(HttpStatus.OK)
  @RequireSyncacademiaScopes(SyncacademiaScope.WRITE)
  @ApiOperation({
    operationId: CanvasOperationId.SYNC,
    summary: CanvasSwaggerText.SYNC_SUMMARY,
    description: CanvasSwaggerText.SYNC_DESCRIPTION,
  })
  @ApiOkResponse({
    type: CanvasSyncResultDataDto,
    description: CanvasSwaggerText.SYNC_OK_DESCRIPTION,
  })
  async sync(
    @Req() request: SyncacademiaAuthenticatedRequest,
  ): Promise<CanvasEnvelope<CanvasSyncResultData>> {
    const actor = this.requireActor(request);
    return this.canvasService.sync(
      actor.actorId,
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
