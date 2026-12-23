import {
  type CanActivate,
  type ExecutionContext,
  HttpStatus,
  Inject,
  Injectable,
  SetMetadata,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { randomUUID } from 'node:crypto';
import type { Request } from 'express';
import {
  BEARER_TOKEN_PATTERN,
  HttpHeader,
  MAX_HEADER_ID_LENGTH,
} from '../../../common/constants/http.constants.js';
import {
  ACTOR_CONTEXT_PORT,
  type ActorContextPort,
  type AuthenticatedActor,
} from '../../application/ports/actor-context.port.js';
import {
  ErrorCode,
  REQUIRE_SYNCACADEMIA_SCOPES_KEY,
  SyncacademiaErrorDetail,
} from '../../syncacademia.constants.js';
import { SyncacademiaProblemException } from '../errors/syncacademia-problem.exception.js';

/** Decorator declaring required SyncAcademia scopes on a route handler. */
export const RequireSyncacademiaScopes = (...scopes: string[]) =>
  SetMetadata(REQUIRE_SYNCACADEMIA_SCOPES_KEY, scopes);

/** Express request augmented with SyncAcademia authentication context. */
export interface SyncacademiaAuthenticatedRequest extends Request {
  actor?: AuthenticatedActor;
  requestId?: string;
}

/**
 * Guard extracting and validating actor identity exclusively from the
 * authenticated Bearer context.
 */
@Injectable()
export class ActorContextGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    @Inject(ACTOR_CONTEXT_PORT)
    private readonly actorContextPort: ActorContextPort,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context
      .switchToHttp()
      .getRequest<SyncacademiaAuthenticatedRequest>();

    const requestId = this.extractRequestId(request);
    request.requestId = requestId;

    const token = this.extractBearerToken(
      request.headers[HttpHeader.AUTHORIZATION],
    );
    if (!token) {
      throw new SyncacademiaProblemException({
        status: HttpStatus.UNAUTHORIZED,
        code: ErrorCode.AUTHENTICATION_REQUIRED,
        detail: SyncacademiaErrorDetail.BEARER_AUTH_REQUIRED,
      });
    }

    const actor = await this.actorContextPort.resolveFromBearerToken(token);
    if (!actor) {
      throw new SyncacademiaProblemException({
        status: HttpStatus.UNAUTHORIZED,
        code: ErrorCode.AUTHENTICATION_REQUIRED,
        detail: SyncacademiaErrorDetail.INVALID_AUTH_TOKEN,
      });
    }

    const requiredScopes =
      this.reflector.getAllAndOverride<string[]>(
        REQUIRE_SYNCACADEMIA_SCOPES_KEY,
        [context.getHandler(), context.getClass()],
      ) ?? [];

    const hasAllScopes = requiredScopes.every((scope) =>
      actor.scopes.includes(scope),
    );
    if (!hasAllScopes) {
      throw new SyncacademiaProblemException({
        status: HttpStatus.FORBIDDEN,
        code: ErrorCode.ACCESS_DENIED,
        detail: SyncacademiaErrorDetail.INSUFFICIENT_SCOPES,
      });
    }

    request.actor = {
      ...actor,
      correlationId: this.extractCorrelationId(request, requestId),
    };

    return true;
  }

  private extractBearerToken(authorizationHeader?: string): string | null {
    if (typeof authorizationHeader !== 'string') {
      return null;
    }

    const match = BEARER_TOKEN_PATTERN.exec(authorizationHeader.trim());
    if (!match || !match[1]) {
      return null;
    }

    const token = match[1].trim();
    return token.length > 0 ? token : null;
  }

  private extractRequestId(request: SyncacademiaAuthenticatedRequest): string {
    const header = request.headers[HttpHeader.REQUEST_ID_LOWER];
    return this.extractBoundedHeader(header) ?? randomUUID();
  }

  private extractCorrelationId(
    request: SyncacademiaAuthenticatedRequest,
    fallbackRequestId: string,
  ): string {
    const header = request.headers[HttpHeader.CORRELATION_ID_LOWER];
    return this.extractBoundedHeader(header) ?? fallbackRequestId;
  }

  private extractBoundedHeader(value: unknown): string | null {
    if (typeof value !== 'string') {
      return null;
    }
    const trimmed = value.trim();
    const isValid = trimmed.length > 0 && trimmed.length <= MAX_HEADER_ID_LENGTH;
    return isValid ? trimmed : null;
  }
}
