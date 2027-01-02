import { applyDecorators, UseGuards } from '@nestjs/common';
import { ApiTooManyRequestsResponse } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { USER_RATE_LIMIT_NAME, type UserRateLimit } from './rate-limit.constants.js';
import { UserThrottlerGuard } from './user-throttler.guard.js';

/** Limits how often each user may call the route. */
export function LimitPerUser(rateLimit: UserRateLimit): MethodDecorator {
  return applyDecorators(
    UseGuards(UserThrottlerGuard),
    Throttle({ [USER_RATE_LIMIT_NAME]: rateLimit }),
    ApiTooManyRequestsResponse({
      description: 'The user exceeded the limit of this route (RATE_LIMIT_EXCEEDED).',
    }),
  );
}
