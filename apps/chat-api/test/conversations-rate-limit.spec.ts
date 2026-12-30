import { HttpException, HttpStatus, type ExecutionContext } from '@nestjs/common';
import { ThrottlerModule, type ThrottlerLimitDetail } from '@nestjs/throttler';
import { Test } from '@nestjs/testing';
import { describe, expect, it } from 'vitest';
import {
  CONVERSATION_ERROR_MESSAGES,
  ConversationErrorCode,
  MESSAGE_RATE_LIMIT_MAX,
  MESSAGE_RATE_LIMIT_NAME,
  MESSAGE_RATE_LIMIT_TTL_MS,
} from '../src/conversations/conversations.constants.js';
import { UserMessageThrottlerGuard } from '../src/conversations/presentation/user-message-throttler.guard.js';

function createMockContext(userId: string, ip = '127.0.0.1'): ExecutionContext {
  const request = { user: { userId }, ip, headers: {} };
  const response = { header: () => response };

  return {
    switchToHttp: () => ({
      getRequest: () => request,
      getResponse: () => response,
    }),
    getHandler: () => (() => undefined),
    getClass: () => class MockController {},
  } as unknown as ExecutionContext;
}

describe('UserMessageThrottlerGuard', () => {
  it('allows up to 20 messages per minute per authenticated user and isolates users', async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [
        ThrottlerModule.forRoot([
          {
            name: MESSAGE_RATE_LIMIT_NAME,
            ttl: MESSAGE_RATE_LIMIT_TTL_MS,
            limit: MESSAGE_RATE_LIMIT_MAX,
          },
        ]),
      ],
      providers: [UserMessageThrottlerGuard],
    }).compile();

    const guard = moduleRef.get(UserMessageThrottlerGuard);
    const userAContext = createMockContext('user-a-id');
    const userBContext = createMockContext('user-b-id');

    for (let i = 0; i < MESSAGE_RATE_LIMIT_MAX; i += 1) {
      await expect(guard.canActivate(userAContext)).resolves.toBe(true);
    }

    await expect(guard.canActivate(userAContext)).rejects.toMatchObject({
      status: HttpStatus.TOO_MANY_REQUESTS,
      response: {
        code: ConversationErrorCode.MESSAGE_RATE_LIMIT_EXCEEDED,
        message: CONVERSATION_ERROR_MESSAGES[ConversationErrorCode.MESSAGE_RATE_LIMIT_EXCEEDED],
        details: expect.objectContaining({
          limit: MESSAGE_RATE_LIMIT_MAX,
          ttlMs: MESSAGE_RATE_LIMIT_TTL_MS,
        }),
      },
    });

    // Different authenticated user on the same IP is unaffected.
    await expect(guard.canActivate(userBContext)).resolves.toBe(true);
  });

  it('throws HttpException with stable 429 error body on throttling', async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [
        ThrottlerModule.forRoot([
          {
            name: MESSAGE_RATE_LIMIT_NAME,
            ttl: MESSAGE_RATE_LIMIT_TTL_MS,
            limit: MESSAGE_RATE_LIMIT_MAX,
          },
        ]),
      ],
      providers: [UserMessageThrottlerGuard],
    }).compile();

    const guard = moduleRef.get(UserMessageThrottlerGuard) as unknown as {
      throwThrottlingException: (
        context: ExecutionContext,
        detail: ThrottlerLimitDetail,
      ) => Promise<void>;
    };

    const detail: ThrottlerLimitDetail = {
      limit: MESSAGE_RATE_LIMIT_MAX,
      ttl: MESSAGE_RATE_LIMIT_TTL_MS,
      key: 'user-a-id',
      tracker: 'user-a-id',
      totalHits: MESSAGE_RATE_LIMIT_MAX + 1,
      timeToExpire: 45,
      isBlocked: true,
      timeToBlockExpire: 45,
    };

    await expect(guard.throwThrottlingException(createMockContext('user-a-id'), detail)).rejects.toBeInstanceOf(
      HttpException,
    );
  });
});
