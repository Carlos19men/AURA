import { Injectable } from '@nestjs/common';
import { UserThrottlerGuard } from '../../common/rate-limit/user-throttler.guard.js';
import { CONVERSATION_ERROR_MESSAGES, ConversationErrorCode } from '../conversations.constants.js';

/** Rate-limits message sending per authenticated user with its own error code. */
@Injectable()
export class UserMessageThrottlerGuard extends UserThrottlerGuard {
  protected override readonly errorCode = ConversationErrorCode.MESSAGE_RATE_LIMIT_EXCEEDED;
  protected override readonly limitMessage =
    CONVERSATION_ERROR_MESSAGES[ConversationErrorCode.MESSAGE_RATE_LIMIT_EXCEEDED];
}
