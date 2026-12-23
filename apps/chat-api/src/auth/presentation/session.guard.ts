import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { IS_PUBLIC_KEY, SESSION_COOKIE_NAME } from '../auth.constants.js';
import { SessionUseCase } from '../application/session.use-case.js';
import { parseCookieHeader } from './cookie.helper.js';
import { AuthenticatedRequest } from './current-user.decorator.js';

/** Global guard requiring a valid AURA session cookie unless a route is marked with @Public(). */
@Injectable()
export class SessionGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly sessionUseCase: SessionUseCase,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const isPublic = this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
      context.getHandler(),
      context.getClass(),
    ]);

    if (isPublic) {
      return true;
    }

    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const cookies = parseCookieHeader(request.headers.cookie);
    const token = cookies[SESSION_COOKIE_NAME];

    request.user = await this.sessionUseCase.resolveSessionUser(token);
    return true;
  }
}
