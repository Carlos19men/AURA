import { Injectable, ServiceUnavailableException, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { OAuth2Client, type TokenPayload } from 'google-auth-library';
import { DEFAULT_GOOGLE_REDIRECT_URI, EnvKey } from '../../common/constants/app.constants.js';
import {
  ERROR_MESSAGES,
  ErrorCode,
  GOOGLE_ID_TOKEN_ISSUERS,
  GOOGLE_OAUTH_RESPONSE_TYPE,
  GOOGLE_OAUTH_SCOPES,
  OAUTH_HD_QUERY_PARAM,
  OAUTH_NONCE_QUERY_PARAM,
} from '../auth.constants.js';
import {
  GoogleAuthUrlParams,
  GoogleIdentityProviderPort,
} from '../application/google-identity-provider.port.js';
import { GoogleIdTokenClaims } from '../domain/google-claims.types.js';

/**
 * Maps a verified Google ID token payload into internal claims.
 * Throws UnauthorizedException when required identity claims are absent.
 */
export function mapTokenPayloadToClaims(payload: TokenPayload | undefined): GoogleIdTokenClaims {
  if (!payload || !payload.sub || !payload.email) {
    throw new UnauthorizedException({
      code: ErrorCode.GOOGLE_AUTH_TOKEN_INVALID,
      message: ERROR_MESSAGES[ErrorCode.GOOGLE_AUTH_TOKEN_INVALID],
    });
  }

  return {
    sub: payload.sub,
    email: payload.email,
    emailVerified: payload.email_verified === true,
    name: payload.name ?? null,
    hd: payload.hd ?? null,
    nonce: payload.nonce ?? null,
  };
}

/**
 * Google OAuth2 adapter built on the official google-auth-library.
 * Never logs, persists, or returns raw Google tokens.
 */
@Injectable()
export class GoogleOAuthAdapter implements GoogleIdentityProviderPort {
  private readonly clientId: string | undefined;
  private readonly clientSecret: string | undefined;
  private readonly redirectUri: string;
  private readonly client: OAuth2Client | null;

  constructor(configService: ConfigService) {
    const clientId = configService.get<string>(EnvKey.GOOGLE_CLIENT_ID)?.trim();
    const clientSecret = configService.get<string>(EnvKey.GOOGLE_CLIENT_SECRET)?.trim();
    const redirectUri =
      configService.get<string>(EnvKey.GOOGLE_REDIRECT_URI)?.trim() || DEFAULT_GOOGLE_REDIRECT_URI;

    this.clientId = clientId || undefined;
    this.clientSecret = clientSecret || undefined;
    this.redirectUri = redirectUri;
    this.client =
      this.clientId && this.clientSecret
        ? new OAuth2Client(this.clientId, this.clientSecret, this.redirectUri)
        : null;
  }

  isConfigured(): boolean {
    return this.client !== null && this.clientId !== undefined;
  }

  buildAuthorizationUrl(params: GoogleAuthUrlParams): string {
    const client = this.requireClient();
    const rawUrl = client.generateAuthUrl({
      scope: [...GOOGLE_OAUTH_SCOPES],
      state: params.state,
      response_type: GOOGLE_OAUTH_RESPONSE_TYPE,
    });
    const url = new URL(rawUrl);

    url.searchParams.set(OAUTH_NONCE_QUERY_PARAM, params.nonce);
    if (params.hd) {
      url.searchParams.set(OAUTH_HD_QUERY_PARAM, params.hd);
    }

    return url.toString();
  }

  async exchangeCodeAndVerifyIdToken(code: string): Promise<GoogleIdTokenClaims> {
    const client = this.requireClient();
    const idToken = await this.exchangeCodeForIdToken(client, code);

    return this.verifyIdToken(client, idToken);
  }

  private async exchangeCodeForIdToken(client: OAuth2Client, code: string): Promise<string> {
    try {
      const { tokens } = await client.getToken(code);

      if (!tokens.id_token) {
        throw new UnauthorizedException({
          code: ErrorCode.GOOGLE_AUTH_TOKEN_INVALID,
          message: ERROR_MESSAGES[ErrorCode.GOOGLE_AUTH_TOKEN_INVALID],
        });
      }

      return tokens.id_token;
    } catch (error) {
      if (error instanceof UnauthorizedException) {
        throw error;
      }

      throw new UnauthorizedException({
        code: ErrorCode.GOOGLE_AUTH_TOKEN_EXCHANGE_FAILED,
        message: ERROR_MESSAGES[ErrorCode.GOOGLE_AUTH_TOKEN_EXCHANGE_FAILED],
      });
    }
  }

  private async verifyIdToken(client: OAuth2Client, idToken: string): Promise<GoogleIdTokenClaims> {
    try {
      const ticket = await client.verifyIdToken({
        idToken,
        audience: this.clientId,
      });
      const payload = ticket.getPayload();
      const hasValidIssuer =
        payload?.iss !== undefined &&
        (GOOGLE_ID_TOKEN_ISSUERS as readonly string[]).includes(payload.iss);

      if (!hasValidIssuer) {
        throw new UnauthorizedException({
          code: ErrorCode.GOOGLE_AUTH_TOKEN_INVALID,
          message: ERROR_MESSAGES[ErrorCode.GOOGLE_AUTH_TOKEN_INVALID],
        });
      }

      return mapTokenPayloadToClaims(payload);
    } catch (error) {
      if (error instanceof UnauthorizedException) {
        throw error;
      }

      throw new UnauthorizedException({
        code: ErrorCode.GOOGLE_AUTH_TOKEN_INVALID,
        message: ERROR_MESSAGES[ErrorCode.GOOGLE_AUTH_TOKEN_INVALID],
      });
    }
  }

  private requireClient(): OAuth2Client {
    if (!this.client || !this.clientId) {
      throw new ServiceUnavailableException({
        code: ErrorCode.GOOGLE_AUTH_NOT_CONFIGURED,
        message: ERROR_MESSAGES[ErrorCode.GOOGLE_AUTH_NOT_CONFIGURED],
      });
    }

    return this.client;
  }
}
