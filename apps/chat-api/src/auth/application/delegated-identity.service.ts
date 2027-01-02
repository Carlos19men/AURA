import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  ServiceUnavailableException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  DEFAULT_DELEGATED_TOKEN_ISSUER,
  DEFAULT_DELEGATED_TOKEN_KEY_ID,
  DEFAULT_DELEGATED_TOKEN_TTL_SECONDS,
  EnvKey,
  MAX_DELEGATED_TOKEN_TTL_SECONDS,
  MIN_DELEGATED_TOKEN_TTL_SECONDS,
} from '../../common/constants/app.constants.js';
import { AuthErrorBody, ERROR_MESSAGES, ErrorCode } from '../auth.constants.js';
import {
  isSupportedDelegatedAudience,
  signDelegatedJwt,
  validateDelegatedScopes,
} from '../domain/delegated-token.signer.js';
import type {
  BuildAuthorizedHeadersOptions,
  IssuedDelegatedToken,
  IssueDelegatedTokenOptions,
} from '../domain/delegated-token.types.js';
import type { AuthenticatedUser } from '../domain/session.types.js';

function buildAuthError(code: ErrorCode, details?: Record<string, unknown>): AuthErrorBody {
  return {
    code,
    message: ERROR_MESSAGES[code],
    ...(details ? { details } : {}),
  };
}

/**
 * Application service that issues short-lived, signed delegated credentials
 * representing an authenticated AURA user for authorized server-to-server
 * calls to Grupo 1 services.
 */
@Injectable()
export class DelegatedIdentityService {
  constructor(private readonly configService: ConfigService) {}

  /**
   * Issues a short-lived HS256 Bearer JWT scoped to a specific target service
   * and verified user identity (`user.userId`).
   */
  issueForUser(
    user: AuthenticatedUser,
    options: IssueDelegatedTokenOptions,
  ): IssuedDelegatedToken {
    const secret = this.configService.get<string>(EnvKey.AURA_DELEGATED_TOKEN_SECRET)?.trim();
    if (!secret) {
      throw new ServiceUnavailableException(buildAuthError(ErrorCode.DELEGATED_AUTH_NOT_CONFIGURED));
    }

    if (!isSupportedDelegatedAudience(options.audience)) {
      throw new BadRequestException(
        buildAuthError(ErrorCode.DELEGATED_AUDIENCE_INVALID, { audience: options.audience }),
      );
    }

    const scopeValidation = validateDelegatedScopes(options.audience, user.role, options.scopes);
    if (!scopeValidation.ok) {
      throw new ForbiddenException(
        buildAuthError(ErrorCode.DELEGATED_SCOPE_FORBIDDEN, {
          audience: options.audience,
          invalidScopes: scopeValidation.invalidScopes,
        }),
      );
    }

    const issuer =
      this.configService.get<string>(EnvKey.AURA_DELEGATED_TOKEN_ISSUER)?.trim() ||
      DEFAULT_DELEGATED_TOKEN_ISSUER;
    const keyId =
      this.configService.get<string>(EnvKey.AURA_DELEGATED_TOKEN_KEY_ID)?.trim() ||
      DEFAULT_DELEGATED_TOKEN_KEY_ID;
    const configuredTtl =
      this.configService.get<number>(EnvKey.AURA_DELEGATED_TOKEN_TTL_SECONDS) ??
      DEFAULT_DELEGATED_TOKEN_TTL_SECONDS;

    const requestedTtl = options.ttlSeconds ?? configuredTtl;
    const ttlSeconds = Math.min(
      MAX_DELEGATED_TOKEN_TTL_SECONDS,
      Math.max(MIN_DELEGATED_TOKEN_TTL_SECONDS, Math.trunc(requestedTtl)),
    );

    const { token, claims } = signDelegatedJwt({
      secret,
      issuer,
      subject: user.userId,
      audience: options.audience,
      role: user.role,
      scopes: scopeValidation.scopes,
      ttlSeconds,
      keyId,
      now: options.now,
    });

    return {
      token,
      tokenType: 'Bearer',
      subject: claims.sub,
      audience: claims.aud,
      scopes: scopeValidation.scopes,
      expiresAt: new Date(claims.exp * 1000),
      expiresInSeconds: ttlSeconds,
      jti: claims.jti,
    };
  }

  /**
   * Builds server-to-server HTTP headers carrying the signed Bearer credential
   * without propagating untrusted client identity headers such as `x-owner-id`.
   */
  buildAuthorizedHeaders(
    user: AuthenticatedUser,
    options: BuildAuthorizedHeadersOptions,
  ): Record<string, string> {
    const issued = this.issueForUser(user, options);
    const headers: Record<string, string> = {
      Authorization: `${issued.tokenType} ${issued.token}`,
    };

    if (options.requestId?.trim()) {
      headers['X-Request-Id'] = options.requestId.trim();
    }
    if (options.correlationId?.trim()) {
      headers['X-Correlation-Id'] = options.correlationId.trim();
    }

    return headers;
  }
}
