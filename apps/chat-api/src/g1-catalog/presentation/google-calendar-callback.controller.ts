import { Controller, Get, HttpStatus, Query, Req, Res } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { ApiCookieAuth, ApiFoundResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import type { CookieOptions, Request, Response } from 'express';
import { OAUTH_COOKIE_SAME_SITE } from '../../auth/auth.constants.js';
import type { AuthenticatedUser } from '../../auth/domain/session.types.js';
import { parseCookieHeader } from '../../auth/presentation/cookie.helper.js';
import { CurrentUser } from '../../auth/presentation/current-user.decorator.js';
import { EnvKey, NODE_ENV_PRODUCTION } from '../../common/constants/app.constants.js';
import { SESSION_COOKIE_AUTH_NAME } from '../../common/swagger/swagger.setup.js';
import { parseChatWebUrl } from '../../config/env.validation.js';
import { G1CatalogExecutorService } from '../application/g1-catalog-executor.service.js';
import { GoogleCalendarOAuthStateService } from '../application/google-calendar-oauth-state.service.js';
import {
  CHAT_WEB_AGENDA_PATH,
  G1_SYNCACADEMIA_SWAGGER_TAG,
  G1CallerContext,
  G1OperationId,
  GOOGLE_CALENDAR_CALLBACK_CONTROLLER_PATH,
  GOOGLE_CALENDAR_CALLBACK_ROUTE,
  GOOGLE_CALENDAR_RESULT_CONNECTED,
  GOOGLE_CALENDAR_RESULT_ERROR,
  GOOGLE_CALENDAR_RESULT_QUERY_PARAM,
  GOOGLE_CALENDAR_STATE_COOKIE_NAME,
  GOOGLE_CALENDAR_STATE_COOKIE_PATH,
} from '../g1-catalog.constants.js';

interface GoogleCalendarCallbackQuery {
  code?: string;
  state?: string;
  error?: string;
}

/**
 * Handles the separate Google Calendar OAuth callback at `/calendar/google/callback`.
 * Validates the single-use session-bound state, forwards the authorization code to
 * Grupo 1 SyncAcademia using delegated identity, and redirects to the web agenda view.
 */
@ApiTags(G1_SYNCACADEMIA_SWAGGER_TAG)
@ApiCookieAuth(SESSION_COOKIE_AUTH_NAME)
@Controller(GOOGLE_CALENDAR_CALLBACK_CONTROLLER_PATH)
export class GoogleCalendarCallbackController {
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

  /** Validates OAuth state, forwards the code to grupo1-api, and redirects to the web agenda. */
  @Get(GOOGLE_CALENDAR_CALLBACK_ROUTE)
  @ApiOperation({
    summary: 'Handle Google Calendar OAuth callback',
    description:
      'Validates single-use state bound to the authenticated session and forwards the code to SyncAcademia.',
  })
  @ApiFoundResponse({ description: 'Redirect to web agenda view with connected or error flag.' })
  async handleCallback(
    @CurrentUser() user: AuthenticatedUser,
    @Query() query: GoogleCalendarCallbackQuery,
    @Req() request: Request,
    @Res() response: Response,
  ): Promise<void> {
    const cookies = parseCookieHeader(request.headers.cookie);
    const cookieState = cookies[GOOGLE_CALENDAR_STATE_COOKIE_NAME];
    response.clearCookie(GOOGLE_CALENDAR_STATE_COOKIE_NAME, this.buildClearCookieOptions());

    const isStateValid = this.oauthStateService.consumeState(
      query.state,
      cookieState,
      user.userId,
    );
    const trimmedCode = query.code?.trim();
    const trimmedState = query.state?.trim();
    if (!isStateValid || query.error || !trimmedCode || !trimmedState) {
      response.redirect(HttpStatus.FOUND, this.buildAgendaRedirect(GOOGLE_CALENDAR_RESULT_ERROR));
      return;
    }

    try {
      await this.g1CatalogExecutor.execute({
        operationId: G1OperationId.SYNCACADEMIA_CONECTAR_GOOGLE_CALENDAR,
        callerContext: G1CallerContext.PLATFORM_INTERNAL,
        user,
        input: {
          body: {
            code: trimmedCode,
            redirectUri: this.oauthStateService.getRedirectUri(),
            state: trimmedState,
          },
        },
      });
    } catch {
      response.redirect(HttpStatus.FOUND, this.buildAgendaRedirect(GOOGLE_CALENDAR_RESULT_ERROR));
      return;
    }

    response.redirect(
      HttpStatus.FOUND,
      this.buildAgendaRedirect(GOOGLE_CALENDAR_RESULT_CONNECTED),
    );
  }

  private buildAgendaRedirect(resultFlag: string): string {
    return `${this.agendaBaseUrl}?${GOOGLE_CALENDAR_RESULT_QUERY_PARAM}=${resultFlag}`;
  }

  private buildClearCookieOptions(): CookieOptions {
    return {
      httpOnly: true,
      sameSite: OAUTH_COOKIE_SAME_SITE,
      secure: this.isProduction,
      path: GOOGLE_CALENDAR_STATE_COOKIE_PATH,
    };
  }
}
