import { Controller, Get, HttpCode, HttpStatus, Post, Query, Req, Res } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { CookieOptions, Request, Response } from 'express';
import { EnvKey, NODE_ENV_PRODUCTION } from '../../common/constants/app.constants.js';
import { parseChatWebUrl } from '../../config/env.validation.js';
import {
  AUTH_ROUTE_PREFIX,
  CHAT_WEB_CONVERSATION_PATH,
  GOOGLE_AUTH_COOKIE_PATH,
  GOOGLE_AUTH_ROUTE,
  GOOGLE_CALLBACK_ROUTE,
  GOOGLE_NONCE_COOKIE_NAME,
  GOOGLE_STATE_COOKIE_NAME,
  LOGOUT_ROUTE,
  OAUTH_COOKIE_MAX_AGE_MS,
  OAUTH_COOKIE_SAME_SITE,
  SESSION_COOKIE_NAME,
  SESSION_COOKIE_PATH,
  SESSION_COOKIE_SAME_SITE,
  SESSION_LIFETIME_MS,
  SESSION_ROUTE,
} from '../auth.constants.js';
import { GoogleAuthUseCase } from '../application/google-auth.use-case.js';
import { SessionUseCase } from '../application/session.use-case.js';
import type { AuthenticatedUser, SessionSummary } from '../domain/session.types.js';
import { parseCookieHeader } from './cookie.helper.js';
import { CurrentUser } from './current-user.decorator.js';
import { Public } from './public.decorator.js';

interface GoogleCallbackQuery {
  code?: string;
  state?: string;
  error?: string;
}

/** HTTP controller exposing Google OAuth login and callback routes. */
@Controller(AUTH_ROUTE_PREFIX)
export class AuthController {
  private readonly isProduction: boolean;
  private readonly postLoginRedirectUrl: string;

  constructor(
    private readonly googleAuthUseCase: GoogleAuthUseCase,
    private readonly sessionUseCase: SessionUseCase,
    configService: ConfigService,
  ) {
    this.isProduction = configService.get<string>(EnvKey.NODE_ENV) === NODE_ENV_PRODUCTION;
    const chatWebBaseUrl = parseChatWebUrl(configService.get<string>(EnvKey.CHAT_WEB_URL));
    this.postLoginRedirectUrl = `${chatWebBaseUrl}${CHAT_WEB_CONVERSATION_PATH}`;
  }

  /** Initiates Google sign-in with transient HttpOnly state and nonce cookies. */
  @Public()
  @Get(GOOGLE_AUTH_ROUTE)
  startGoogleLogin(@Res() response: Response): void {
    const { authorizationUrl, state, nonce } = this.googleAuthUseCase.startLogin();
    const cookieOptions = this.buildTransientCookieOptions();

    response.cookie(GOOGLE_STATE_COOKIE_NAME, state, cookieOptions);
    response.cookie(GOOGLE_NONCE_COOKIE_NAME, nonce, cookieOptions);
    response.redirect(HttpStatus.FOUND, authorizationUrl);
  }

  /**
   * Handles the Google OAuth callback, validates claims, issues/rotates the session cookie,
   * clears transient OAuth cookies, and redirects to the fixed chat-web conversation URL.
   */
  @Public()
  @Get(GOOGLE_CALLBACK_ROUTE)
  async handleGoogleCallback(
    @Query() query: GoogleCallbackQuery,
    @Req() request: Request,
    @Res() response: Response,
  ): Promise<void> {
    const cookies = parseCookieHeader(request.headers.cookie);
    let issuedSessionToken: string;

    try {
      const user = await this.googleAuthUseCase.handleCallback({
        code: query.code,
        state: query.state,
        error: query.error,
        cookieState: cookies[GOOGLE_STATE_COOKIE_NAME],
        cookieNonce: cookies[GOOGLE_NONCE_COOKIE_NAME],
      });

      const previousSessionToken = cookies[SESSION_COOKIE_NAME];
      if (previousSessionToken) {
        await this.sessionUseCase.revokeSession(previousSessionToken);
      }

      const issuedSession = await this.sessionUseCase.createSession(user.userId);
      issuedSessionToken = issuedSession.token;
    } finally {
      this.clearTransientCookies(response);
    }

    response.cookie(SESSION_COOKIE_NAME, issuedSessionToken, this.buildSessionCookieOptions());
    response.redirect(HttpStatus.FOUND, this.postLoginRedirectUrl);
  }

  /** Returns the public user summary associated with the active session cookie. */
  @Get(SESSION_ROUTE)
  getCurrentSession(@CurrentUser() user: AuthenticatedUser): SessionSummary {
    return {
      userId: user.userId,
      role: user.role,
      email: user.email,
      displayName: user.displayName,
    };
  }

  /** Revokes the current session server-side and clears the session cookie. */
  @Post(LOGOUT_ROUTE)
  @HttpCode(HttpStatus.NO_CONTENT)
  async logout(
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<void> {
    const cookies = parseCookieHeader(request.headers.cookie);
    await this.sessionUseCase.revokeSession(cookies[SESSION_COOKIE_NAME]);
    response.clearCookie(SESSION_COOKIE_NAME, this.buildClearSessionCookieOptions());
  }

  private clearTransientCookies(response: Response): void {
    const clearOptions = this.buildClearCookieOptions();
    response.clearCookie(GOOGLE_STATE_COOKIE_NAME, clearOptions);
    response.clearCookie(GOOGLE_NONCE_COOKIE_NAME, clearOptions);
  }

  private buildSessionCookieOptions(): CookieOptions {
    return {
      httpOnly: true,
      sameSite: SESSION_COOKIE_SAME_SITE,
      secure: this.isProduction,
      path: SESSION_COOKIE_PATH,
      maxAge: SESSION_LIFETIME_MS,
    };
  }

  private buildClearSessionCookieOptions(): CookieOptions {
    return {
      httpOnly: true,
      sameSite: SESSION_COOKIE_SAME_SITE,
      secure: this.isProduction,
      path: SESSION_COOKIE_PATH,
    };
  }

  private buildTransientCookieOptions(): CookieOptions {
    return {
      httpOnly: true,
      sameSite: OAUTH_COOKIE_SAME_SITE,
      secure: this.isProduction,
      path: GOOGLE_AUTH_COOKIE_PATH,
      maxAge: OAUTH_COOKIE_MAX_AGE_MS,
    };
  }

  private buildClearCookieOptions(): CookieOptions {
    return {
      httpOnly: true,
      sameSite: OAUTH_COOKIE_SAME_SITE,
      secure: this.isProduction,
      path: GOOGLE_AUTH_COOKIE_PATH,
    };
  }
}
