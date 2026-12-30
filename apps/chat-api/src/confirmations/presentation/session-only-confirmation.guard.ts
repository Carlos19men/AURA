import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import type { AuthenticatedRequest } from '../../auth/presentation/current-user.decorator.js';
import { ConfirmationException } from '../application/confirmations.use-case.js';
import {
  ConfirmationErrorCode,
  InternalConfirmationHeader,
} from '../confirmations.constants.js';

/**
 * Ensures confirmation management routes are invoked strictly with a direct
 * student session cookie, never with a Bearer/delegated token or internal HMAC
 * credentials.
 */
@Injectable()
export class SessionOnlyConfirmationGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<AuthenticatedRequest>();
    const hasAuthorizationHeader =
      typeof request.headers.authorization === 'string' &&
      request.headers.authorization.trim().length > 0;
    const hasInternalHeaders =
      typeof request.headers[InternalConfirmationHeader.SIGNATURE] ===
        'string' ||
      typeof request.headers[InternalConfirmationHeader.TIME] === 'string';

    if (hasAuthorizationHeader || hasInternalHeaders || !request.user) {
      throw new ConfirmationException(
        ConfirmationErrorCode.CONFIRMATION_SESSION_REQUIRED,
      );
    }

    return true;
  }
}
