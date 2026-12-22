import {
  CanActivate,
  ExecutionContext,
  HttpStatus,
  Inject,
  Injectable,
  SetMetadata,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { randomUUID } from 'node:crypto';
import type { Request } from 'express';
import { SyncacademiaProblemException } from '../errors/syncacademia-problem.exception.js';
import {
  ACTOR_CONTEXT_PORT,
  type ActorContextPort,
  type AuthenticatedActor,
} from '../ports/actor-context.port.js';

export const REQUIRE_SYNCACADEMIA_SCOPES_KEY = 'syncacademia:required_scopes';

export const RequireSyncacademiaScopes = (...scopes: string[]) =>
  SetMetadata(REQUIRE_SYNCACADEMIA_SCOPES_KEY, scopes);

export interface SyncacademiaAuthenticatedRequest extends Request {
  actor?: AuthenticatedActor;
  requestId?: string;
}

/**
 * Guardia que extrae y valida la identidad exclusivamente desde el contexto autenticado Bearer.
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

    const token = this.extractBearerToken(request.headers.authorization);
    if (!token) {
      throw new SyncacademiaProblemException({
        status: HttpStatus.UNAUTHORIZED,
        code: 'AUTHENTICATION_REQUIRED',
        detail: 'Valid Bearer authentication context is required',
      });
    }

    const actor = await this.actorContextPort.resolveFromBearerToken(token);
    if (!actor) {
      throw new SyncacademiaProblemException({
        status: HttpStatus.UNAUTHORIZED,
        code: 'AUTHENTICATION_REQUIRED',
        detail: 'The authentication token is invalid or unrecognized',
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
        code: 'ACCESS_DENIED',
        detail: 'Authenticated actor lacks required SyncAcademia permissions',
      });
    }

    const correlationHeader = request.headers['x-correlation-id'];
    const correlationId =
      typeof correlationHeader === 'string' &&
      correlationHeader.trim().length > 0 &&
      correlationHeader.trim().length <= 128
        ? correlationHeader.trim()
        : requestId;

    request.actor = {
      ...actor,
      correlationId,
    };

    return true;
  }

  private extractBearerToken(authorizationHeader?: string): string | null {
    if (typeof authorizationHeader !== 'string') {
      return null;
    }
    const match = /^Bearer\s+(.+)$/i.exec(authorizationHeader.trim());
    if (!match || !match[1]) {
      return null;
    }
    const token = match[1].trim();
    return token.length > 0 ? token : null;
  }

  private extractRequestId(request: SyncacademiaAuthenticatedRequest): string {
    const header = request.headers['x-request-id'];
    if (
      typeof header === 'string' &&
      header.trim().length > 0 &&
      header.trim().length <= 128
    ) {
      return header.trim();
    }
    return randomUUID();
  }
}
