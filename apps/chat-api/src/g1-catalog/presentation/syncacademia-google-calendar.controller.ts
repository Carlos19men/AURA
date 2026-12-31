import {
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpException,
  HttpStatus,
  Post,
  Res,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  ApiCookieAuth,
  ApiFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiServiceUnavailableResponse,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import type { CookieOptions, Response } from 'express';
import type { AuthenticatedUser } from '../../auth/domain/session.types.js';
import { OAUTH_COOKIE_SAME_SITE } from '../../auth/auth.constants.js';
import { CurrentUser } from '../../auth/presentation/current-user.decorator.js';
import { EnvKey, NODE_ENV_PRODUCTION } from '../../common/constants/app.constants.js';
import { SESSION_COOKIE_AUTH_NAME } from '../../common/swagger/swagger.setup.js';
import { parseChatWebUrl } from '../../config/env.validation.js';
import { G1CatalogExecutorService } from '../application/g1-catalog-executor.service.js';
import { GoogleCalendarOAuthStateService } from '../application/google-calendar-oauth-state.service.js';
import { G1CatalogError } from '../domain/g1-operation.types.js';
import {
  CHAT_WEB_AGENDA_PATH,
  G1_SYNCACADEMIA_GOOGLE_CALENDAR_CONNECT_ROUTE,
  G1_SYNCACADEMIA_GOOGLE_CALENDAR_DISCONNECT_ROUTE,
  G1_SYNCACADEMIA_GOOGLE_CALENDAR_STATUS_ROUTE,
  G1_SYNCACADEMIA_GOOGLE_CALENDAR_SYNC_ROUTE,
  G1_SYNCACADEMIA_ROUTE_PREFIX,
  G1_SYNCACADEMIA_SWAGGER_TAG,
  G1CallerContext,
  G1OperationId,
  GOOGLE_CALENDAR_RESULT_QUERY_PARAM,
  GOOGLE_CALENDAR_RESULT_UNAVAILABLE,
  GOOGLE_CALENDAR_STATE_COOKIE_NAME,
  GOOGLE_CALENDAR_STATE_COOKIE_PATH,
  GOOGLE_CALENDAR_STATE_TTL_MS,
} from '../g1-catalog.constants.js';
import { G1ApiErrorResponseDto } from './dto/academic-resources.dto.js';
import {
  GoogleCalendarStatusResponseDto,
  GoogleCalendarSyncResponseDto,
} from './dto/google-calendar.dto.js';

function mapG1CatalogErrorToHttpException(error: G1CatalogError): HttpException {
  return new HttpException(
    {
      code: error.code,
      message: error.message,
      ...(error.details ? { details: error.details } : {}),
    },
    error.httpStatus,
  );
}

/**
 * Authenticated HTTP controller exposing Google Calendar OAuth initiation,
 * status, sync, and disconnect routes in the style of the Canvas controller.
 * Never returns, logs, or exposes OAuth tokens or authorization codes.
 */
@ApiTags(G1_SYNCACADEMIA_SWAGGER_TAG)
@ApiCookieAuth(SESSION_COOKIE_AUTH_NAME)
@Controller(G1_SYNCACADEMIA_ROUTE_PREFIX)
export class SyncacademiaGoogleCalendarController {
  private readonly isProduction: boolean;
  private readonly agendaBaseUrl: string;

  constructor(
    private readonly g1CatalogExecutor: G1CatalogExecutorService,
    private readonly oauthStateService: GoogleCalendarOAuthStateService,
    configService: ConfigService,
  ) {
    this.isProduction = configService.get<string>(EnvKey.NODE_ENV) === NODE_ENV_PRODUCTION;
    const chatWebBaseUrl = parseChatWebUrl(configService.get<string>(EnvKey.CHAT_WEB_URL));
    this.agendaBaseUrl = `${chatWebBaseUrl}${CHAT_WEB_AGENDA_PATH}`;
  }

  /** Initiates separate Google Calendar OAuth consent using grupo1-api and redirects to Google. */
  @Get(G1_SYNCACADEMIA_GOOGLE_CALENDAR_CONNECT_ROUTE)
  @ApiOperation({
    summary: 'Start Google Calendar OAuth consent',
    description:
      'Requests the authorization URL and single-use state from Grupo 1 SyncAcademia and redirects to Google.',
  })
  @ApiFoundResponse({ description: 'Redirect to Google OAuth consent or agenda unavailable flag.' })
  @ApiUnauthorizedResponse({ type: G1ApiErrorResponseDto })
  async startConsent(
    @CurrentUser() user: AuthenticatedUser,
    @Res() response: Response,
  ): Promise<void> {
    const unavailableUrl = `${this.agendaBaseUrl}?${GOOGLE_CALENDAR_RESULT_QUERY_PARAM}=${GOOGLE_CALENDAR_RESULT_UNAVAILABLE}`;
    try {
      const execution = await this.g1CatalogExecutor.execute<{
        data: { authorizationUrl: string; state: string; expiresAt: string };
        meta: Record<string, unknown>;
      }>({
        operationId: G1OperationId.SYNCACADEMIA_AUTORIZACION_GOOGLE_CALENDAR,
        callerContext: G1CallerContext.PLATFORM_INTERNAL,
        user,
        input: {},
      });
      const { authorizationUrl, state, expiresAt } = execution.data.data;
      this.oauthStateService.registerState(user.userId, state, expiresAt);
      response.cookie(
        GOOGLE_CALENDAR_STATE_COOKIE_NAME,
        state,
        this.buildStateCookieOptions(),
      );
      response.redirect(HttpStatus.FOUND, authorizationUrl);
    } catch {
      response.redirect(HttpStatus.FOUND, unavailableUrl);
    }
  }

  /** Returns the authenticated student's Google Calendar connection status. */
  @Get(G1_SYNCACADEMIA_GOOGLE_CALENDAR_STATUS_ROUTE)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Get authenticated student Google Calendar connection status',
    description:
      'Queries Grupo 1 SyncAcademia (syncacademia_estado_google_calendar) without exposing tokens.',
  })
  @ApiOkResponse({ type: GoogleCalendarStatusResponseDto })
  @ApiUnauthorizedResponse({ type: G1ApiErrorResponseDto })
  @ApiServiceUnavailableResponse({ type: G1ApiErrorResponseDto })
  async getStatus(
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<GoogleCalendarStatusResponseDto> {
    try {
      const execution = await this.g1CatalogExecutor.execute<GoogleCalendarStatusResponseDto>({
        operationId: G1OperationId.SYNCACADEMIA_ESTADO_GOOGLE_CALENDAR,
        callerContext: G1CallerContext.PLATFORM_INTERNAL,
        user,
        input: {},
      });
      return {
        data: execution.data.data,
        meta: execution.data.meta,
      };
    } catch (error) {
      if (error instanceof G1CatalogError) {
        throw mapG1CatalogErrorToHttpException(error);
      }
      throw error;
    }
  }

  /** Disconnects Google Calendar and removes stored credentials. */
  @Delete(G1_SYNCACADEMIA_GOOGLE_CALENDAR_DISCONNECT_ROUTE)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Disconnect student Google Calendar integration',
    description:
      'Calls Grupo 1 SyncAcademia (syncacademia_desconectar_google_calendar) using delegated identity.',
  })
  @ApiOkResponse({ type: GoogleCalendarStatusResponseDto })
  @ApiUnauthorizedResponse({ type: G1ApiErrorResponseDto })
  @ApiServiceUnavailableResponse({ type: G1ApiErrorResponseDto })
  async disconnect(
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<GoogleCalendarStatusResponseDto> {
    try {
      const execution = await this.g1CatalogExecutor.execute<GoogleCalendarStatusResponseDto>({
        operationId: G1OperationId.SYNCACADEMIA_DESCONECTAR_GOOGLE_CALENDAR,
        callerContext: G1CallerContext.PLATFORM_INTERNAL,
        user,
        input: {},
      });
      return {
        data: execution.data.data,
        meta: execution.data.meta,
      };
    } catch (error) {
      if (error instanceof G1CatalogError) {
        throw mapG1CatalogErrorToHttpException(error);
      }
      throw error;
    }
  }

  /** Triggers a Google Calendar sync for the authenticated student. */
  @Post(G1_SYNCACADEMIA_GOOGLE_CALENDAR_SYNC_ROUTE)
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Synchronize classes and Canvas deadlines to Google Calendar',
    description:
      'Calls Grupo 1 SyncAcademia (syncacademia_sincronizar_google_calendar) using delegated identity.',
  })
  @ApiOkResponse({ type: GoogleCalendarSyncResponseDto })
  @ApiUnauthorizedResponse({ type: G1ApiErrorResponseDto })
  @ApiServiceUnavailableResponse({ type: G1ApiErrorResponseDto })
  async sync(
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<GoogleCalendarSyncResponseDto> {
    try {
      const execution = await this.g1CatalogExecutor.execute<GoogleCalendarSyncResponseDto>({
        operationId: G1OperationId.SYNCACADEMIA_SINCRONIZAR_GOOGLE_CALENDAR,
        callerContext: G1CallerContext.PLATFORM_INTERNAL,
        user,
        input: {},
      });
      return {
        data: execution.data.data,
        meta: execution.data.meta,
      };
    } catch (error) {
      if (error instanceof G1CatalogError) {
        throw mapG1CatalogErrorToHttpException(error);
      }
      throw error;
    }
  }

  private buildStateCookieOptions(): CookieOptions {
    return {
      httpOnly: true,
      sameSite: OAUTH_COOKIE_SAME_SITE,
      secure: this.isProduction,
      path: GOOGLE_CALENDAR_STATE_COOKIE_PATH,
      maxAge: GOOGLE_CALENDAR_STATE_TTL_MS,
    };
  }
}
