import { HttpStatus, INestApplication } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  CHAT_WEB_CONVERSATION_PATH,
  ErrorCode,
  GOOGLE_AUTH_COOKIE_PATH,
  GOOGLE_IDENTITY_PROVIDER,
  GOOGLE_NONCE_COOKIE_NAME,
  GOOGLE_OAUTH_SCOPES,
  GOOGLE_STATE_COOKIE_NAME,
  SESSION_COOKIE_NAME,
  SESSION_COOKIE_PATH,
  SESSION_LIFETIME_SECONDS,
  SESSION_REPOSITORY,
} from '../src/auth/auth.constants.js';
import { AuthModule } from '../src/auth/auth.module.js';
import {
  GoogleAuthUrlParams,
  GoogleIdentityProviderPort,
} from '../src/auth/application/google-identity-provider.port.js';
import { SessionRepositoryPort } from '../src/auth/application/session.repository.port.js';
import { GoogleIdTokenClaims } from '../src/auth/domain/google-claims.types.js';
import { CreateSessionInput, StoredSessionWithUser } from '../src/auth/domain/session.types.js';
import { hashSessionToken } from '../src/auth/domain/session.validator.js';
import { DEFAULT_CHAT_WEB_URL, EnvKey } from '../src/common/constants/app.constants.js';
import { ConversationsRepositoryPort } from '../src/conversations/application/conversations.repository.port.js';
import {
  ChatUserRole,
  CONVERSATIONS_REPOSITORY,
} from '../src/conversations/conversations.constants.js';
import { ChatUser, GetOrCreateUserInput } from '../src/conversations/domain/conversations.types.js';
import { HEALTH_STATUS_OK } from '../src/health/health.constants.js';
import { HealthModule } from '../src/health/health.module.js';
import { PrismaModule } from '../src/prisma/prisma.module.js';
import { PrismaService } from '../src/prisma/prisma.service.js';

const ALLOWED_HD = 'ucab.edu.ve';
const AUTH_START_URL = '/auth/google';
const AUTH_CALLBACK_URL = '/auth/google/callback';
const DEFAULT_CONVERSATION_REDIRECT = `${DEFAULT_CHAT_WEB_URL}${CHAT_WEB_CONVERSATION_PATH}`;
const SESSION_URL = '/auth/session';
const LOGOUT_URL = '/auth/logout';
const HEALTH_URL = '/health';
const TEST_USER_ID = '00000000-0000-4000-8000-000000000001';
const TEST_EMAIL = 'student@ucab.edu.ve';
const TEST_DISPLAY_NAME = 'UCAB Student';

function extractCookieValue(setCookies: string[], name: string): string {
  const match = setCookies.find((cookie) => cookie.startsWith(`${name}=`));
  if (!match) {
    throw new Error(`Missing cookie: ${name}`);
  }

  return decodeURIComponent(match.split(';')[0].slice(name.length + 1));
}

describe('Session lifecycle (e2e)', () => {
  let app: INestApplication;
  let nextClaims: GoogleIdTokenClaims;
  let sessions: Map<string, StoredSessionWithUser>;
  let usersBySub: Map<string, ChatUser>;

  beforeEach(async () => {
    sessions = new Map<string, StoredSessionWithUser>();
    usersBySub = new Map<string, ChatUser>();
    nextClaims = {
      sub: 'google-sub-session',
      email: TEST_EMAIL,
      emailVerified: true,
      name: TEST_DISPLAY_NAME,
      hd: ALLOWED_HD,
      nonce: '',
    };

    const fakeProvider: GoogleIdentityProviderPort = {
      isConfigured: () => true,
      buildAuthorizationUrl: (params: GoogleAuthUrlParams): string => {
        const url = new URL('https://accounts.google.com/o/oauth2/v2/auth');
        url.searchParams.set('scope', GOOGLE_OAUTH_SCOPES.join(' '));
        url.searchParams.set('state', params.state);
        url.searchParams.set('nonce', params.nonce);
        return url.toString();
      },
      exchangeCodeAndVerifyIdToken: vi.fn(async () => nextClaims),
    };

    const fakeConversationsRepository: ConversationsRepositoryPort = {
      async getOrCreateUserByGoogleSub(input: GetOrCreateUserInput): Promise<ChatUser> {
        const user: ChatUser = {
          id: TEST_USER_ID,
          googleSub: input.googleSub,
          email: input.email,
          displayName: input.displayName ?? null,
          role: ChatUserRole.USER,
          createdAt: new Date(),
          updatedAt: new Date(),
        };
        usersBySub.set(input.googleSub, user);
        return user;
      },
      createConversation: vi.fn(),
      listConversationsByOwner: vi.fn(),
      renameConversation: vi.fn(),
      deleteConversation: vi.fn(),
      listImportReferencesByOwner: vi.fn(),
      addMessage: vi.fn(),
      getConversationWithMessages: vi.fn(),
      createImportReference: vi.fn(),
      listImportReferencesByConversation: vi.fn(),
      findImportReferenceById: vi.fn(),
      updateImportReferenceStatus: vi.fn(),
    };

    const fakeSessionRepository: SessionRepositoryPort = {
      async createSession(input: CreateSessionInput): Promise<StoredSessionWithUser> {
        const stored: StoredSessionWithUser = {
          id: 'session-1',
          userId: input.userId,
          tokenHash: input.tokenHash,
          expiresAt: input.expiresAt,
          revokedAt: null,
          createdAt: new Date(),
          user: {
            id: TEST_USER_ID,
            email: TEST_EMAIL,
            displayName: TEST_DISPLAY_NAME,
            role: ChatUserRole.USER,
          },
        };
        sessions.set(input.tokenHash, stored);
        return stored;
      },
      async findByTokenHash(tokenHash: string): Promise<StoredSessionWithUser | null> {
        return sessions.get(tokenHash) ?? null;
      },
      async revokeByTokenHash(tokenHash: string, revokedAt: Date): Promise<void> {
        const existing = sessions.get(tokenHash);
        if (existing && existing.revokedAt === null) {
          sessions.set(tokenHash, { ...existing, revokedAt });
        }
      },
    };

    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({ isGlobal: true, ignoreEnvFile: true }),
        PrismaModule,
        HealthModule,
        AuthModule,
      ],
    })
      .overrideProvider(GOOGLE_IDENTITY_PROVIDER)
      .useValue(fakeProvider)
      .overrideProvider(CONVERSATIONS_REPOSITORY)
      .useValue(fakeConversationsRepository)
      .overrideProvider(SESSION_REPOSITORY)
      .useValue(fakeSessionRepository)
      .overrideProvider(PrismaService)
      .useValue({})
      .overrideProvider(ConfigService)
      .useValue({
        get: (key: string) => (key === EnvKey.GOOGLE_ALLOWED_HD ? ALLOWED_HD : undefined),
      })
      .compile();

    app = moduleFixture.createNestApplication();
    await app.init();
  });

  afterEach(async () => {
    await app.close();
  });

  async function loginAndGetSessionCookie(): Promise<{ token: string; setCookie: string }> {
    const start = await request(app.getHttpServer()).get(AUTH_START_URL);
    const startCookies = start.headers['set-cookie'] as unknown as string[];
    const state = extractCookieValue(startCookies, GOOGLE_STATE_COOKIE_NAME);
    const nonce = extractCookieValue(startCookies, GOOGLE_NONCE_COOKIE_NAME);
    nextClaims = { ...nextClaims, nonce };

    const callback = await request(app.getHttpServer())
      .get(AUTH_CALLBACK_URL)
      .query({ code: 'auth-code', state })
      .set('Cookie', [
        `${GOOGLE_STATE_COOKIE_NAME}=${state}`,
        `${GOOGLE_NONCE_COOKIE_NAME}=${nonce}`,
      ]);

    expect(callback.status).toBe(HttpStatus.FOUND);
    expect(callback.headers.location).toBe(DEFAULT_CONVERSATION_REDIRECT);

    const callbackCookies = callback.headers['set-cookie'] as unknown as string[];
    const setCookie = callbackCookies.find((cookie) =>
      cookie.startsWith(`${SESSION_COOKIE_NAME}=`),
    );
    if (!setCookie) {
      throw new Error('Expected session cookie on callback response');
    }

    const stateClear = callbackCookies.find((cookie) =>
      cookie.startsWith(`${GOOGLE_STATE_COOKIE_NAME}=;`),
    );
    const nonceClear = callbackCookies.find((cookie) =>
      cookie.startsWith(`${GOOGLE_NONCE_COOKIE_NAME}=;`),
    );
    expect(stateClear).toContain(`Path=${GOOGLE_AUTH_COOKIE_PATH}`);
    expect(nonceClear).toContain(`Path=${GOOGLE_AUTH_COOKIE_PATH}`);

    const token = extractCookieValue(callbackCookies, SESSION_COOKIE_NAME);
    expect(callback.text).not.toContain(token);
    expect(callback.text).not.toContain(TEST_EMAIL);
    expect(callback.headers.location).not.toContain(token);

    return {
      token,
      setCookie,
    };
  }

  it('should keep GET /health public when no session cookie is provided', async () => {
    const response = await request(app.getHttpServer()).get(HEALTH_URL);

    expect(response.status).toBe(HttpStatus.OK);
    expect(response.body).toEqual({ status: HEALTH_STATUS_OK });
  });

  it('should return 401 when session cookie is missing', async () => {
    const response = await request(app.getHttpServer()).get(SESSION_URL);

    expect(response.status).toBe(HttpStatus.UNAUTHORIZED);
    expect(response.body.code).toBe(ErrorCode.SESSION_REQUIRED);
  });

  it('should return 401 when session token is unknown', async () => {
    const response = await request(app.getHttpServer())
      .get(SESSION_URL)
      .set('Cookie', `${SESSION_COOKIE_NAME}=unknown-token`);

    expect(response.status).toBe(HttpStatus.UNAUTHORIZED);
    expect(response.body.code).toBe(ErrorCode.SESSION_INVALID);
  });

  it('should return 401 when session token is expired', async () => {
    const rawToken = 'expired-token';
    const tokenHash = hashSessionToken(rawToken);
    sessions.set(tokenHash, {
      id: 'expired-session',
      userId: TEST_USER_ID,
      tokenHash,
      expiresAt: new Date(Date.now() - 1000),
      revokedAt: null,
      createdAt: new Date(),
      user: {
        id: TEST_USER_ID,
        email: TEST_EMAIL,
        displayName: TEST_DISPLAY_NAME,
        role: ChatUserRole.USER,
      },
    });

    const response = await request(app.getHttpServer())
      .get(SESSION_URL)
      .set('Cookie', `${SESSION_COOKIE_NAME}=${rawToken}`);

    expect(response.status).toBe(HttpStatus.UNAUTHORIZED);
    expect(response.body.code).toBe(ErrorCode.SESSION_EXPIRED);
  });

  it('should set HttpOnly session cookie on callback and return current session user', async () => {
    const { token, setCookie } = await loginAndGetSessionCookie();

    expect(setCookie).toContain('HttpOnly');
    expect(setCookie).toContain('SameSite=Lax');
    expect(setCookie).toContain(`Path=${SESSION_COOKIE_PATH}`);
    expect(setCookie).toContain(`Max-Age=${SESSION_LIFETIME_SECONDS}`);

    const sessionResponse = await request(app.getHttpServer())
      .get(SESSION_URL)
      .set('Cookie', `${SESSION_COOKIE_NAME}=${token}`);

    expect(sessionResponse.status).toBe(HttpStatus.OK);
    expect(sessionResponse.body).toEqual({
      userId: TEST_USER_ID,
      role: 'USER',
      email: TEST_EMAIL,
      displayName: TEST_DISPLAY_NAME,
    });
  });

  it('should revoke the session on logout and reject subsequent requests with 401', async () => {
    const { token } = await loginAndGetSessionCookie();

    const logoutResponse = await request(app.getHttpServer())
      .post(LOGOUT_URL)
      .set('Cookie', `${SESSION_COOKIE_NAME}=${token}`);

    expect(logoutResponse.status).toBe(HttpStatus.NO_CONTENT);

    const afterLogout = await request(app.getHttpServer())
      .get(SESSION_URL)
      .set('Cookie', `${SESSION_COOKIE_NAME}=${token}`);

    expect(afterLogout.status).toBe(HttpStatus.UNAUTHORIZED);
    expect(afterLogout.body.code).toBe(ErrorCode.SESSION_REVOKED);
  });
});
