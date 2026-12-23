import { Controller, Get, HttpCode, HttpStatus, Query, Req, Res } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { CookieOptions, Request, Response } from 'express';
import { EnvKey, NODE_ENV_PRODUCTION } from '../../common/constants/app.constants.js';
import {
  AUTH_ROUTE_PREFIX,
  GOOGLE_AUTH_COOKIE_PATH,
  GOOGLE_AUTH_ROUTE,
  GOOGLE_CALLBACK_ROUTE,
  GOOGLE_NONCE_COOKIE_NAME,
  GOOGLE_STATE_COOKIE_NAME,
  OAUTH_COOKIE_MAX_AGE_MS,
  OAUTH_COOKIE_SAME_SITE,
} from '../auth.constants.js';
import {
  GoogleAuthCallbackResponse,
  GoogleAuthUseCase,
} from '../application/google-auth.use-case.js';
import { parseCookieHeader } from './cookie.helper.js';

interface GoogleCallbackQuery {
  code?: string;
  state?: string;
  error?: string;
}

/** HTTP controller exposing Google OAuth login and callback routes. */
@Controller(AUTH_ROUTE_PREFIX)
export class AuthController {
  private readonly isProduction: boolean;

  constructor(
    private readonly googleAuthUseCase: GoogleAuthUseCase,
    configService: ConfigService,
  ) {
    this.isProduction = configService.get<string>(EnvKey.NODE_ENV) === NODE_ENV_PRODUCTION;
  }

  /** Initiates Google sign-in with transient HttpOnly state and nonce cookies. */
  @Get(GOOGLE_AUTH_ROUTE)
  startGoogleLogin(@Res() response: Response): void {
    const { authorizationUrl, state, nonce } = this.googleAuthUseCase.startLogin();
    const cookieOptions = this.buildTransientCookieOptions();

    response.cookie(GOOGLE_STATE_COOKIE_NAME, state, cookieOptions);
    response.cookie(GOOGLE_NONCE_COOKIE_NAME, nonce, cookieOptions);
    response.redirect(HttpStatus.FOUND, authorizationUrl);
  }

  /** Handles the Google OAuth callback, validates claims, and returns the AURA user summary. */
  @Get(GOOGLE_CALLBACK_ROUTE)
  @HttpCode(HttpStatus.OK)
  async handleGoogleCallback(
    @Query() query: GoogleCallbackQuery,
    @Req() request: Request,
    @Res({ passthrough: true }) response: Response,
  ): Promise<GoogleAuthCallbackResponse> {
    const cookies = parseCookieHeader(request.headers.cookie);

    try {
      return await this.googleAuthUseCase.handleCallback({
        code: query.code,
        state: query.state,
        error: query.error,
        cookieState: cookies[GOOGLE_STATE_COOKIE_NAME],
        cookieNonce: cookies[GOOGLE_NONCE_COOKIE_NAME],
      });
    } finally {
      const clearOptions = this.buildClearCookieOptions();
      response.clearCookie(GOOGLE_STATE_COOKIE_NAME, clearOptions);
      response.clearCookie(GOOGLE_NONCE_COOKIE_NAME, clearOptions);
    }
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
