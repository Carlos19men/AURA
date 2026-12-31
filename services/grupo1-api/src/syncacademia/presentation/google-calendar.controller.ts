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
import { GoogleCalendarService } from '../application/google-calendar.service.js';
import type {
  GoogleCalendarAuthUrlData,
  GoogleCalendarEnvelope,
  GoogleCalendarStatusData,
  GoogleCalendarSyncResultData,
} from '../domain/google-calendar.types.js';
import { SyncacademiaScope } from '../domain/syncacademia.enums.js';
import {
  GoogleCalendarOperationId,
  GoogleCalendarRoute,
  GoogleCalendarSwaggerText,
} from '../google-calendar.constants.js';
import {
  ErrorCode,
  SYNCACADEMIA_BASE_PATH,
  SYNCACADEMIA_SWAGGER_TAG,
  SyncacademiaErrorDetail,
} from '../syncacademia.constants.js';
import {
  ConnectGoogleCalendarRequestDto,
  GoogleCalendarAuthUrlDataDto,
  GoogleCalendarStatusDataDto,
  GoogleCalendarSyncResultDataDto,
} from './dto/google-calendar.dto.js';
import { SyncacademiaProblemException } from './errors/syncacademia-problem.exception.js';
import { SyncacademiaProblemExceptionFilter } from './filters/syncacademia-problem.filter.js';
import {
  ActorContextGuard,
  RequireSyncacademiaScopes,
  type SyncacademiaAuthenticatedRequest,
} from './guards/actor-context.guard.js';

/** HTTP controller exposing per-user Google Calendar OAuth and sync routes. */
@ApiTags(SYNCACADEMIA_SWAGGER_TAG)
@ApiBearerAuth(SWAGGER_BEARER_AUTH_NAME)
@UseFilters(SyncacademiaProblemExceptionFilter)
@UseGuards(ActorContextGuard)
@Controller(SYNCACADEMIA_BASE_PATH)
export class GoogleCalendarController {
  constructor(
    private readonly googleCalendarService: GoogleCalendarService,
  ) {}

  @Get(GoogleCalendarRoute.AUTHORIZATION_URL)
  @RequireSyncacademiaScopes(SyncacademiaScope.WRITE)
  @ApiOperation({
    operationId: GoogleCalendarOperationId.GET_AUTH_URL,
    summary: GoogleCalendarSwaggerText.AUTH_URL_SUMMARY,
  })
  @ApiOkResponse({
    type: GoogleCalendarAuthUrlDataDto,
    description: GoogleCalendarSwaggerText.AUTH_URL_OK_DESCRIPTION,
  })
  getAuthorizationUrl(
    @Req() request: SyncacademiaAuthenticatedRequest,
  ): GoogleCalendarEnvelope<GoogleCalendarAuthUrlData> {
    const actor = this.requireActor(request);
    return this.googleCalendarService.getAuthorizationUrl(
      actor.actorId,
      request.requestId ?? randomUUID(),
    );
  }

  @Get(GoogleCalendarRoute.STATUS)
  @RequireSyncacademiaScopes(SyncacademiaScope.READ)
  @ApiOperation({
    operationId: GoogleCalendarOperationId.GET_STATUS,
    summary: GoogleCalendarSwaggerText.STATUS_SUMMARY,
  })
  @ApiOkResponse({
    type: GoogleCalendarStatusDataDto,
    description: GoogleCalendarSwaggerText.STATUS_OK_DESCRIPTION,
  })
  async getStatus(
    @Req() request: SyncacademiaAuthenticatedRequest,
  ): Promise<GoogleCalendarEnvelope<GoogleCalendarStatusData>> {
    const actor = this.requireActor(request);
    return this.googleCalendarService.getStatus(
      actor.actorId,
      request.requestId ?? randomUUID(),
    );
  }

  @Post(GoogleCalendarRoute.CONNECT)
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
    operationId: GoogleCalendarOperationId.CONNECT,
    summary: GoogleCalendarSwaggerText.CONNECT_SUMMARY,
    description: GoogleCalendarSwaggerText.CONNECT_DESCRIPTION,
  })
  @ApiOkResponse({
    type: GoogleCalendarStatusDataDto,
    description: GoogleCalendarSwaggerText.CONNECT_OK_DESCRIPTION,
  })
  async connect(
    @Body() dto: ConnectGoogleCalendarRequestDto,
    @Req() request: SyncacademiaAuthenticatedRequest,
  ): Promise<GoogleCalendarEnvelope<GoogleCalendarStatusData>> {
    const actor = this.requireActor(request);
    return this.googleCalendarService.connect(
      actor.actorId,
      {
        code: dto.code,
        redirectUri: dto.redirectUri,
        state: dto.state,
      },
      request.requestId ?? randomUUID(),
    );
  }

  @Delete(GoogleCalendarRoute.DISCONNECT)
  @HttpCode(HttpStatus.OK)
  @RequireSyncacademiaScopes(SyncacademiaScope.WRITE)
  @ApiOperation({
    operationId: GoogleCalendarOperationId.DISCONNECT,
    summary: GoogleCalendarSwaggerText.DISCONNECT_SUMMARY,
  })
  @ApiOkResponse({
    type: GoogleCalendarStatusDataDto,
    description: GoogleCalendarSwaggerText.DISCONNECT_OK_DESCRIPTION,
  })
  async disconnect(
    @Req() request: SyncacademiaAuthenticatedRequest,
  ): Promise<GoogleCalendarEnvelope<GoogleCalendarStatusData>> {
    const actor = this.requireActor(request);
    return this.googleCalendarService.disconnect(
      actor.actorId,
      request.requestId ?? randomUUID(),
    );
  }

  @Post(GoogleCalendarRoute.SYNC)
  @HttpCode(HttpStatus.OK)
  @RequireSyncacademiaScopes(SyncacademiaScope.WRITE)
  @ApiOperation({
    operationId: GoogleCalendarOperationId.SYNC,
    summary: GoogleCalendarSwaggerText.SYNC_SUMMARY,
  })
  @ApiOkResponse({
    type: GoogleCalendarSyncResultDataDto,
    description: GoogleCalendarSwaggerText.SYNC_OK_DESCRIPTION,
  })
  async sync(
    @Req() request: SyncacademiaAuthenticatedRequest,
  ): Promise<GoogleCalendarEnvelope<GoogleCalendarSyncResultData>> {
    const actor = this.requireActor(request);
    return this.googleCalendarService.sync(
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
