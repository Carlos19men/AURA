import { HttpStatus, INestApplication } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { Test, TestingModule } from '@nestjs/testing';
import request from 'supertest';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ErrorCode,
  GOOGLE_AUTH_COOKIE_PATH,
  GOOGLE_IDENTITY_PROVIDER,
  GOOGLE_NONCE_COOKIE_NAME,
  GOOGLE_OAUTH_SCOPES,
  GOOGLE_STATE_COOKIE_NAME,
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
import { EnvKey } from '../src/common/constants/app.constants.js';
import { ConversationsRepositoryPort } from '../src/conversations/application/conversations.repository.port.js';
import {
  ChatUserRole,
  CONVERSATIONS_REPOSITORY,
} from '../src/conversations/conversations.constants.js';
import { ChatUser, GetOrCreateUserInput } from '../src/conversations/domain/conversations.types.js';
import { PrismaModule } from '../src/prisma/prisma.module.js';
import { PrismaService } from '../src/prisma/prisma.service.js';

const ALLOWED_HD = 'ucab.edu.ve';
const AUTH_START_URL = '/auth/google';
const AUTH_CALLBACK_URL = '/auth/google/callback';

function createInMemoryRepository(): ConversationsRepositoryPort {
  const usersBySub = new Map<string, ChatUser>();
  let sequence = 0;

  return {
    async getOrCreateUserByGoogleSub(input: GetOrCreateUserInput): Promise<ChatUser> {
      const existing = usersBySub.get(input.googleSub);
      if (existing) {
        const updated: ChatUser = {
          ...existing,
          email: input.email,
          displayName: input.displayName ?? null,
          updatedAt: new Date(),
        };
        usersBySub.set(input.googleSub, updated);
        return updated;
      }

      sequence += 1;
      const created: ChatUser = {
        id: `00000000-0000-4000-8000-00000000000${sequence}`,
        googleSub: input.googleSub,
        email: input.email,
        displayName: input.displayName ?? null,
        role: ChatUserRole.USER,
        createdAt: new Date(),
        updatedAt: new Date(),
      };
      usersBySub.set(input.googleSub, created);
      return created;
    },
    createConversation: vi.fn(),
    listConversationsByOwner: vi.fn(),
    addMessage: vi.fn(),
    getConversationWithMessages: vi.fn(),
  };
}

function createInMemorySessionRepository(): SessionRepositoryPort {
  const sessions = new Map<string, StoredSessionWithUser>();
  let sequence = 0;

  return {
    async createSession(input: CreateSessionInput): Promise<StoredSessionWithUser> {
      sequence += 1;
      const record: StoredSessionWithUser = {
        id: `session-${sequence}`,
        userId: input.userId,
        tokenHash: input.tokenHash,
        expiresAt: input.expiresAt,
        revokedAt: null,
        createdAt: new Date(),
        user: {
          id: input.userId,
          email: 'student@ucab.edu.ve',
          displayName: 'UCAB Student',
          role: ChatUserRole.USER,
        },
      };
      sessions.set(input.tokenHash, record);
      return record;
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
}

function extractCookieValue(setCookies: string[], name: string): string {
  const match = setCookies.find((cookie) => cookie.startsWith(`${name}=`));
  if (!match) {
    throw new Error(`Missing cookie: ${name}`);
  }

  return decodeURIComponent(match.split(';')[0].slice(name.length + 1));
}

describe('AuthController (e2e)', () => {
  let app: INestApplication;
  let configured: boolean;
  let nextClaims: GoogleIdTokenClaims;
  let fakeProvider: GoogleIdentityProviderPort;
  let fakeRepository: ConversationsRepositoryPort;

  beforeEach(async () => {
    configured = true;
    nextClaims = {
      sub: 'google-sub-1',
      email: 'student@ucab.edu.ve',
      emailVerified: true,
      name: 'UCAB Student',
      hd: ALLOWED_HD,
      nonce: '',
    };

    fakeProvider = {
      isConfigured: () => configured,
      buildAuthorizationUrl: (params: GoogleAuthUrlParams): string => {
        const url = new URL('https://accounts.google.com/o/oauth2/v2/auth');
        url.searchParams.set('scope', GOOGLE_OAUTH_SCOPES.join(' '));
        url.searchParams.set('state', params.state);
        url.searchParams.set('nonce', params.nonce);
        if (params.hd) {
          url.searchParams.set('hd', params.hd);
        }
        return url.toString();
      },
      exchangeCodeAndVerifyIdToken: vi.fn(async () => nextClaims),
    };

    fakeRepository = createInMemoryRepository();

    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({ isGlobal: true, ignoreEnvFile: true }),
        PrismaModule,
        AuthModule,
      ],
    })
      .overrideProvider(GOOGLE_IDENTITY_PROVIDER)
      .useValue(fakeProvider)
      .overrideProvider(CONVERSATIONS_REPOSITORY)
      .useValue(fakeRepository)
      .overrideProvider(SESSION_REPOSITORY)
      .useValue(createInMemorySessionRepository())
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

  it('should redirect with exact scopes and transient cookies when initiating login', async () => {
    const response = await request(app.getHttpServer()).get(AUTH_START_URL);

    expect(response.status).toBe(HttpStatus.FOUND);
    const redirectUrl = new URL(response.headers.location as string);
    expect(redirectUrl.searchParams.get('scope')).toBe(GOOGLE_OAUTH_SCOPES.join(' '));
    expect(redirectUrl.searchParams.get('hd')).toBe(ALLOWED_HD);

    const setCookies = response.headers['set-cookie'] as unknown as string[];
    const stateCookie = setCookies.find((cookie) =>
      cookie.startsWith(`${GOOGLE_STATE_COOKIE_NAME}=`),
    );
    const nonceCookie = setCookies.find((cookie) =>
      cookie.startsWith(`${GOOGLE_NONCE_COOKIE_NAME}=`),
    );

    expect(stateCookie).toContain('HttpOnly');
    expect(stateCookie).toContain('SameSite=Lax');
    expect(stateCookie).toContain(`Path=${GOOGLE_AUTH_COOKIE_PATH}`);
    expect(nonceCookie).toContain('HttpOnly');
    expect(extractCookieValue(setCookies, GOOGLE_STATE_COOKIE_NAME)).toBe(
      redirectUrl.searchParams.get('state'),
    );
  });

  it('should return 503 when Google OAuth is not configured', async () => {
    configured = false;

    const response = await request(app.getHttpServer()).get(AUTH_START_URL);

    expect(response.status).toBe(HttpStatus.SERVICE_UNAVAILABLE);
    expect(response.body.code).toBe(ErrorCode.GOOGLE_AUTH_NOT_CONFIGURED);
  });

  it('should reject callback when state does not match cookie', async () => {
    const response = await request(app.getHttpServer())
      .get(AUTH_CALLBACK_URL)
      .query({ code: 'auth-code', state: 'wrong-state' })
      .set(
        'Cookie',
        `${GOOGLE_STATE_COOKIE_NAME}=expected-state; ${GOOGLE_NONCE_COOKIE_NAME}=nonce`,
      );

    expect(response.status).toBe(HttpStatus.BAD_REQUEST);
    expect(response.body.code).toBe(ErrorCode.GOOGLE_AUTH_STATE_MISMATCH);
  });

  it('should return the same userId across two logins and omit Google tokens', async () => {
    const firstStart = await request(app.getHttpServer()).get(AUTH_START_URL);
    const firstCookies = firstStart.headers['set-cookie'] as unknown as string[];
    const firstState = extractCookieValue(firstCookies, GOOGLE_STATE_COOKIE_NAME);
    const firstNonce = extractCookieValue(firstCookies, GOOGLE_NONCE_COOKIE_NAME);
    nextClaims = { ...nextClaims, nonce: firstNonce };

    const firstCallback = await request(app.getHttpServer())
      .get(AUTH_CALLBACK_URL)
      .query({ code: 'code-1', state: firstState })
      .set('Cookie', [
        `${GOOGLE_STATE_COOKIE_NAME}=${firstState}`,
        `${GOOGLE_NONCE_COOKIE_NAME}=${firstNonce}`,
      ]);

    expect(firstCallback.status).toBe(HttpStatus.OK);
    expect(Object.keys(firstCallback.body).sort()).toEqual(['displayName', 'email', 'userId']);
    expect(firstCallback.body).not.toHaveProperty('idToken');
    expect(firstCallback.body).not.toHaveProperty('accessToken');
    expect(firstCallback.body).not.toHaveProperty('refreshToken');

    const secondStart = await request(app.getHttpServer()).get(AUTH_START_URL);
    const secondCookies = secondStart.headers['set-cookie'] as unknown as string[];
    const secondState = extractCookieValue(secondCookies, GOOGLE_STATE_COOKIE_NAME);
    const secondNonce = extractCookieValue(secondCookies, GOOGLE_NONCE_COOKIE_NAME);
    nextClaims = { ...nextClaims, nonce: secondNonce, email: 'updated@ucab.edu.ve' };

    const secondCallback = await request(app.getHttpServer())
      .get(AUTH_CALLBACK_URL)
      .query({ code: 'code-2', state: secondState })
      .set('Cookie', [
        `${GOOGLE_STATE_COOKIE_NAME}=${secondState}`,
        `${GOOGLE_NONCE_COOKIE_NAME}=${secondNonce}`,
      ]);

    expect(secondCallback.status).toBe(HttpStatus.OK);
    expect(secondCallback.body.userId).toBe(firstCallback.body.userId);
    expect(secondCallback.body.email).toBe('updated@ucab.edu.ve');
  });
});
