import { createParamDecorator, ExecutionContext } from '@nestjs/common';
import { Request } from 'express';
import { AuthenticatedUser } from '../domain/session.types.js';

/** Request shape augmented with the authenticated user by SessionGuard. */
export interface AuthenticatedRequest extends Request {
  user?: AuthenticatedUser;
}

/** Extracts the authenticated user attached to the request by SessionGuard. */
export const CurrentUser = createParamDecorator(
  (_data: unknown, context: ExecutionContext): AuthenticatedUser | undefined => {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    return request.user;
  },
);
