import { ExecutionContext, HttpException, HttpStatus, Injectable } from '@nestjs/common';
import { ThrottlerGuard, type ThrottlerLimitDetail } from '@nestjs/throttler';
import type { AuthenticatedRequest } from '../../auth/presentation/current-user.decorator.js';
import {
  CONVERSATION_ERROR_MESSAGES,
  ConversationErrorBody,
  ConversationErrorCode,
} from '../conversations.constants.js';

/** Rate-limits message sending per authenticated user and returns a stable 429 error body. */
@Injectable()
export class UserMessageThrottlerGuard extends ThrottlerGuard {
  protected override async getTracker(req: Record<string, unknown>): Promise<string> {
    const request = req as unknown as AuthenticatedRequest;
    const userId = request.user?.userId;

    if (userId) {
      return userId;
    }

    return super.getTracker(req);
  }

  protected override async throwThrottlingException(
    _context: ExecutionContext,
    throttlerLimitDetail: ThrottlerLimitDetail,
  ): Promise<void> {
    const body: ConversationErrorBody = {
      code: ConversationErrorCode.MESSAGE_RATE_LIMIT_EXCEEDED,
      message: CONVERSATION_ERROR_MESSAGES[ConversationErrorCode.MESSAGE_RATE_LIMIT_EXCEEDED],
      details: {
        limit: throttlerLimitDetail.limit,
        ttlMs: throttlerLimitDetail.ttl,
        retryAfterSeconds: throttlerLimitDetail.timeToExpire,
      },
    };

    throw new HttpException(body, HttpStatus.TOO_MANY_REQUESTS);
  }
}
