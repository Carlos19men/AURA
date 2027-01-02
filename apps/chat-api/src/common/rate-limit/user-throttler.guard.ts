import { HttpException, HttpStatus, Injectable, type ExecutionContext } from '@nestjs/common';
import { ThrottlerGuard, type ThrottlerLimitDetail } from '@nestjs/throttler';
import type { AuthenticatedRequest } from '../../auth/presentation/current-user.decorator.js';
import { RATE_LIMIT_ERROR_CODE, RATE_LIMIT_ERROR_MESSAGE } from './rate-limit.constants.js';

/** Rate-limits a route per authenticated user and returns a stable 429 error body. */
@Injectable()
export class UserThrottlerGuard extends ThrottlerGuard {
  protected readonly errorCode: string = RATE_LIMIT_ERROR_CODE;
  protected readonly limitMessage: string = RATE_LIMIT_ERROR_MESSAGE;

  protected override async getTracker(req: Record<string, unknown>): Promise<string> {
    const userId = (req as unknown as AuthenticatedRequest).user?.userId;
    return userId ?? super.getTracker(req);
  }

  protected override async throwThrottlingException(
    _context: ExecutionContext,
    throttlerLimitDetail: ThrottlerLimitDetail,
  ): Promise<void> {
    throw new HttpException(
      {
        code: this.errorCode,
        message: this.limitMessage,
        details: {
          limit: throttlerLimitDetail.limit,
          ttlMs: throttlerLimitDetail.ttl,
          retryAfterSeconds: throttlerLimitDetail.timeToExpire,
        },
      },
      HttpStatus.TOO_MANY_REQUESTS,
    );
  }
}
