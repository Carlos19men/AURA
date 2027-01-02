import { ForbiddenException, ServiceUnavailableException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import {
  DEFAULT_DELEGATED_TOKEN_ISSUER,
  DEFAULT_DELEGATED_TOKEN_KEY_ID,
  DEFAULT_DELEGATED_TOKEN_TTL_SECONDS,
  EnvKey,
  MAX_DELEGATED_TOKEN_TTL_SECONDS,
  MIN_DELEGATED_TOKEN_TTL_SECONDS,
} from '../../common/constants/app.constants.js';
import { ChatUserRole } from '../../conversations/conversations.constants.js';
import { ErrorCode } from '../auth.constants.js';
import { DelegatedAudience, DelegatedScope } from '../domain/delegated-token.types.js';
import type { AuthenticatedUser } from '../domain/session.types.js';
import { DelegatedIdentityService } from './delegated-identity.service.js';

const TEST_SECRET = 'aura-chat-09-delegated-signing-secret-2026-test';

const STUDENT_USER: AuthenticatedUser = {
  userId: '550e8400-e29b-41d4-a716-446655440000',
  role: ChatUserRole.USER,
  email: 'estudiante@est.ucab.edu.ve',
  displayName: 'Estudiante UCAB',
};

function createService(overrides: Record<string, unknown> = {}): DelegatedIdentityService {
  const config = new ConfigService({
    [EnvKey.AURA_DELEGATED_TOKEN_SECRET]: TEST_SECRET,
    [EnvKey.AURA_DELEGATED_TOKEN_ISSUER]: DEFAULT_DELEGATED_TOKEN_ISSUER,
    [EnvKey.AURA_DELEGATED_TOKEN_TTL_SECONDS]: DEFAULT_DELEGATED_TOKEN_TTL_SECONDS,
    [EnvKey.AURA_DELEGATED_TOKEN_KEY_ID]: DEFAULT_DELEGATED_TOKEN_KEY_ID,
    ...overrides,
  });
  return new DelegatedIdentityService(config);
}

describe('DelegatedIdentityService', () => {
  it('issues a short-lived Bearer JWT for an authenticated student and propagates only verified headers', () => {
    const service = createService();
    const headers = service.buildAuthorizedHeaders(STUDENT_USER, {
      audience: DelegatedAudience.SYNCNOTES,
      scopes: [DelegatedScope.SYNCNOTES_READ],
      requestId: 'req-chat-09-01',
      correlationId: 'corr-chat-09-01',
    });

    expect(headers.Authorization).toMatch(/^Bearer [A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/);
    expect(headers['X-Request-Id']).toBe('req-chat-09-01');
    expect(headers['X-Correlation-Id']).toBe('corr-chat-09-01');
    expect(headers['x-owner-id']).toBeUndefined();
  });

  it('clamps requested TTL within configured minimum and maximum bounds', () => {
    const service = createService();
    const fixedNow = new Date('2026-12-27T20:00:00.000Z');

    const tooShort = service.issueForUser(STUDENT_USER, {
      audience: DelegatedAudience.SYNCNOTES,
      scopes: [DelegatedScope.SYNCNOTES_READ],
      ttlSeconds: 5,
      now: fixedNow,
    });
    expect(tooShort.expiresInSeconds).toBe(MIN_DELEGATED_TOKEN_TTL_SECONDS);

    const tooLong = service.issueForUser(STUDENT_USER, {
      audience: DelegatedAudience.SYNCNOTES,
      scopes: [DelegatedScope.SYNCNOTES_READ],
      ttlSeconds: 999,
      now: fixedNow,
    });
    expect(tooLong.expiresInSeconds).toBe(MAX_DELEGATED_TOKEN_TTL_SECONDS);
  });

  it('rejects issuance with 503 when signing secret is not configured', () => {
    const service = createService({ [EnvKey.AURA_DELEGATED_TOKEN_SECRET]: undefined });

    try {
      service.issueForUser(STUDENT_USER, {
        audience: DelegatedAudience.SYNCACADEMIA,
        scopes: [DelegatedScope.SYNCACADEMIA_READ],
      });
      expect.unreachable('Expected ServiceUnavailableException');
    } catch (error) {
      expect(error).toBeInstanceOf(ServiceUnavailableException);
      expect((error as ServiceUnavailableException).getResponse()).toMatchObject({
        code: ErrorCode.DELEGATED_AUTH_NOT_CONFIGURED,
      });
    }
  });

  it('rejects admin or cross-audience scopes for a regular student with 403', () => {
    const service = createService();

    try {
      service.issueForUser(STUDENT_USER, {
        audience: DelegatedAudience.SYNCACADEMIA,
        scopes: [DelegatedScope.SYNCACADEMIA_ADMIN],
      });
      expect.unreachable('Expected ForbiddenException');
    } catch (error) {
      expect(error).toBeInstanceOf(ForbiddenException);
      expect((error as ForbiddenException).getResponse()).toMatchObject({
        code: ErrorCode.DELEGATED_SCOPE_FORBIDDEN,
      });
    }

    try {
      service.issueForUser(STUDENT_USER, {
        audience: DelegatedAudience.SYNCNOTES,
        scopes: [DelegatedScope.SYNCACADEMIA_READ],
      });
      expect.unreachable('Expected ForbiddenException');
    } catch (error) {
      expect(error).toBeInstanceOf(ForbiddenException);
      expect((error as ForbiddenException).getResponse()).toMatchObject({
        code: ErrorCode.DELEGATED_SCOPE_FORBIDDEN,
      });
    }
  });
});
