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
import {
  DEFAULT_CHAT_WEB_URL,
  ENV_ERROR_MESSAGES,
  EnvKey,
} from '../src/common/constants/app.constants.js';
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
const SESSION_URL = '/auth/session';
const DEFAULT_CONVERSATION_REDIRECT = `${DEFAULT_CHAT_WEB_URL}${CHAT_WEB_CONVERSATION_PATH}`;

function createInMemoryStores(): {
  conversationsRepository: ConversationsRepositoryPort;
  sessionRepository: SessionRepositoryPort;
} {
  const usersBySub = new Map<string, ChatUser>();
  const usersById = new Map<string, ChatUser>();
  const sessions = new Map<string, StoredSessionWithUser>();
  let userSequence = 0;
  let sessionSequence = 0;

  const conversationsRepository: ConversationsRepositoryPort = {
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
        usersById.set(updated.id, updated);
        return updated;
      }

      userSequence += 1;
      const created: ChatUser = {
        id: `00000000-0000-4000-8000-00000000000${userSequence}`,
        googleSub: input.googleSub,
        email: input.email,
        displayName: input.displayName ?? null,
        role: ChatUserRole.USER,
        createdAt: new Date(),
        updatedAt: new Date(),
      };
      usersBySub.set(input.googleSub, created);
      usersById.set(created.id, created);
      return created;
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

  const sessionRepository: SessionRepositoryPort = {
    async createSession(input: CreateSessionInput): Promise<StoredSessionWithUser> {
      sessionSequence += 1;
      const user = usersById.get(input.userId);
      const record: StoredSessionWithUser = {
        id: `session-${sessionSequence}`,
        userId: input.userId,
        tokenHash: input.tokenHash,
        expiresAt: input.expiresAt,
        revokedAt: null,
        createdAt: new Date(),
        user: {
          id: input.userId,
          email: user?.email ?? 'student@ucab.edu.ve',
          displayName: user?.displayName ?? 'UCAB Student',
          role: user?.role ?? ChatUserRole.USER,
        },
      };
      sessions.set(input.tokenHash, record);
      return record;
    },
    async findByTokenHash(tokenHash: string): Promise<StoredSessionWithUser | null> {
      const record = sessions.get(tokenHash);
      if (!record) {
        return null;
      }

      const latestUser = usersById.get(record.userId);
      if (!latestUser) {
        return record;
      }

      return {
        ...record,
        user: {
          id: latestUser.id,
          email: latestUser.email,
          displayName: latestUser.displayName,
          role: latestUser.role,
        },
      };
    },
    async revokeByTokenHash(tokenHash: string, revokedAt: Date): Promise<void> {
      const existing = sessions.get(tokenHash);
      if (existing && existing.revokedAt === null) {
        sessions.set(tokenHash, { ...existing, revokedAt });
      }
    },
  };

  return { conversationsRepository, sessionRepository };
}

function getSetCookies(headers: Record<string, unknown>): string[] {
  const raw = headers['set-cookie'];
  if (Array.isArray(raw)) {
    return raw.filter((value): value is string => typeof value === 'string');
  }

  return typeof raw === 'string' ? [raw] : [];
}

function extractCookieValue(setCookies: string[], name: string): string {
  const match = setCookies.find((cookie) => cookie.startsWith(`${name}=`));
  if (!match) {
    throw new Error(`Missing cookie: ${name}`);
  }

  return decodeURIComponent(match.split(';')[0].slice(name.length + 1));
}

function expectTransientCookiesCleared(setCookies: string[]): void {
  const stateClear = setCookies.find((cookie) =>
    cookie.startsWith(`${GOOGLE_STATE_COOKIE_NAME}=;`),
  );
  const nonceClear = setCookies.find((cookie) =>
    cookie.startsWith(`${GOOGLE_NONCE_COOKIE_NAME}=;`),
  );

  expect(stateClear).toBeDefined();
  expect(stateClear).toContain(`Path=${GOOGLE_AUTH_COOKIE_PATH}`);
  expect(stateClear).toContain('Expires=Thu, 01 Jan 1970');
  expect(nonceClear).toBeDefined();
  expect(nonceClear).toContain(`Path=${GOOGLE_AUTH_COOKIE_PATH}`);
  expect(nonceClear).toContain('Expires=Thu, 01 Jan 1970');
}

async function createAuthApp(options: {
  fakeProvider: GoogleIdentityProviderPort;
  chatWebUrl?: string;
}): Promise<INestApplication> {
  const { conversationsRepository, sessionRepository } = createInMemoryStores();

  const moduleFixture: TestingModule = await Test.createTestingModule({
    imports: [
      ConfigModule.forRoot({ isGlobal: true, ignoreEnvFile: true }),
      PrismaModule,
      AuthModule,
    ],
  })
    .overrideProvider(GOOGLE_IDENTITY_PROVIDER)
    .useValue(options.fakeProvider)
    .overrideProvider(CONVERSATIONS_REPOSITORY)
    .useValue(conversationsRepository)
    .overrideProvider(SESSION_REPOSITORY)
    .useValue(sessionRepository)
    .overrideProvider(PrismaService)
    .useValue({})
    .overrideProvider(ConfigService)
    .useValue({
      get: (key: string) => {
        if (key === EnvKey.GOOGLE_ALLOWED_HD) {
          return ALLOWED_HD;
        }
        if (key === EnvKey.CHAT_WEB_URL) {
          return options.chatWebUrl;
        }
        return undefined;
      },
    })
    .compile();

  const instance = moduleFixture.createNestApplication();
  await instance.init();
  return instance;
}

describe('AuthController (e2e)', () => {
  let app: INestApplication;
  let configured: boolean;
  let nextClaims: GoogleIdTokenClaims;
  let fakeProvider: GoogleIdentityProviderPort;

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

    app = await createAuthApp({ fakeProvider });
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

    const setCookies = getSetCookies(response.headers);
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

  it('should reject callback on state mismatch, clear transient cookies, and emit no session or redirect', async () => {
    const response = await request(app.getHttpServer())
      .get(AUTH_CALLBACK_URL)
      .query({ code: 'auth-code', state: 'wrong-state' })
      .set(
        'Cookie',
        `${GOOGLE_STATE_COOKIE_NAME}=expected-state; ${GOOGLE_NONCE_COOKIE_NAME}=nonce`,
      );

    expect(response.status).toBe(HttpStatus.BAD_REQUEST);
    expect(response.body.code).toBe(ErrorCode.GOOGLE_AUTH_STATE_MISMATCH);
    expect(response.headers.location).toBeUndefined();

    const setCookies = getSetCookies(response.headers);
    expectTransientCookiesCleared(setCookies);
    expect(setCookies.some((cookie) => cookie.startsWith(`${SESSION_COOKIE_NAME}=`))).toBe(false);
  });

  it('should reject callback on Google error, clear transient cookies, and emit no session or redirect', async () => {
    const response = await request(app.getHttpServer())
      .get(AUTH_CALLBACK_URL)
      .query({ error: 'access_denied', state: 'expected-state' })
      .set(
        'Cookie',
        `${GOOGLE_STATE_COOKIE_NAME}=expected-state; ${GOOGLE_NONCE_COOKIE_NAME}=nonce`,
      );

    expect(response.status).toBe(HttpStatus.BAD_REQUEST);
    expect(response.body.code).toBe(ErrorCode.GOOGLE_AUTH_CALLBACK_ERROR);
    expect(response.headers.location).toBeUndefined();

    const setCookies = getSetCookies(response.headers);
    expectTransientCookiesCleared(setCookies);
    expect(setCookies.some((cookie) => cookie.startsWith(`${SESSION_COOKIE_NAME}=`))).toBe(false);
  });

  it('should redirect 302 to chat-web, set HttpOnly session cookie, clear transient cookies, rotate previous session, and omit user/tokens', async () => {
    const firstStart = await request(app.getHttpServer()).get(AUTH_START_URL);
    const firstCookies = getSetCookies(firstStart.headers);
    const firstState = extractCookieValue(firstCookies, GOOGLE_STATE_COOKIE_NAME);
    const firstNonce = extractCookieValue(firstCookies, GOOGLE_NONCE_COOKIE_NAME);
    nextClaims = { ...nextClaims, nonce: firstNonce };

    const firstCallback = await request(app.getHttpServer())
      .get(AUTH_CALLBACK_URL)
      .query({
        code: 'code-1',
        state: firstState,
        redirect: 'https://evil.example/phish',
        returnTo: 'https://evil.example/phish',
      })
      .set('Cookie', [
        `${GOOGLE_STATE_COOKIE_NAME}=${firstState}`,
        `${GOOGLE_NONCE_COOKIE_NAME}=${firstNonce}`,
      ]);

    expect(firstCallback.status).toBe(HttpStatus.FOUND);
    expect(firstCallback.headers.location).toBe(DEFAULT_CONVERSATION_REDIRECT);

    const firstCallbackCookies = getSetCookies(firstCallback.headers);
    expectTransientCookiesCleared(firstCallbackCookies);
    const firstSessionSetCookie = firstCallbackCookies.find((cookie) =>
      cookie.startsWith(`${SESSION_COOKIE_NAME}=`),
    );
    expect(firstSessionSetCookie).toContain('HttpOnly');
    expect(firstSessionSetCookie).toContain('SameSite=Lax');
    expect(firstSessionSetCookie).toContain(`Path=${SESSION_COOKIE_PATH}`);

    const firstSessionToken = extractCookieValue(firstCallbackCookies, SESSION_COOKIE_NAME);
    expect(firstCallback.text).not.toContain(firstSessionToken);
    expect(firstCallback.text).not.toContain('student@ucab.edu.ve');
    expect(firstCallback.text).not.toContain('userId');
    expect(firstCallback.text).not.toContain('idToken');
    expect(firstCallback.text).not.toContain('accessToken');
    expect(firstCallback.text).not.toContain('refreshToken');
    expect(firstCallback.headers.location).not.toContain(firstSessionToken);

    const firstSessionCheck = await request(app.getHttpServer())
      .get(SESSION_URL)
      .set('Cookie', `${SESSION_COOKIE_NAME}=${firstSessionToken}`);
    expect(firstSessionCheck.status).toBe(HttpStatus.OK);
    expect(firstSessionCheck.body.email).toBe('student@ucab.edu.ve');

    const secondStart = await request(app.getHttpServer()).get(AUTH_START_URL);
    const secondCookies = getSetCookies(secondStart.headers);
    const secondState = extractCookieValue(secondCookies, GOOGLE_STATE_COOKIE_NAME);
    const secondNonce = extractCookieValue(secondCookies, GOOGLE_NONCE_COOKIE_NAME);
    nextClaims = { ...nextClaims, nonce: secondNonce, email: 'updated@ucab.edu.ve' };

    const secondCallback = await request(app.getHttpServer())
      .get(AUTH_CALLBACK_URL)
      .query({ code: 'code-2', state: secondState })
      .set('Cookie', [
        `${GOOGLE_STATE_COOKIE_NAME}=${secondState}`,
        `${GOOGLE_NONCE_COOKIE_NAME}=${secondNonce}`,
        `${SESSION_COOKIE_NAME}=${firstSessionToken}`,
      ]);

    expect(secondCallback.status).toBe(HttpStatus.FOUND);
    expect(secondCallback.headers.location).toBe(DEFAULT_CONVERSATION_REDIRECT);

    const secondCallbackCookies = getSetCookies(secondCallback.headers);
    expectTransientCookiesCleared(secondCallbackCookies);
    const secondSessionToken = extractCookieValue(secondCallbackCookies, SESSION_COOKIE_NAME);
    expect(secondSessionToken).not.toBe(firstSessionToken);

    const revokedSessionCheck = await request(app.getHttpServer())
      .get(SESSION_URL)
      .set('Cookie', `${SESSION_COOKIE_NAME}=${firstSessionToken}`);
    expect(revokedSessionCheck.status).toBe(HttpStatus.UNAUTHORIZED);
    expect(revokedSessionCheck.body.code).toBe(ErrorCode.SESSION_REVOKED);

    const secondSessionCheck = await request(app.getHttpServer())
      .get(SESSION_URL)
      .set('Cookie', `${SESSION_COOKIE_NAME}=${secondSessionToken}`);
    expect(secondSessionCheck.status).toBe(HttpStatus.OK);
    expect(secondSessionCheck.body.userId).toBe(firstSessionCheck.body.userId);
    expect(secondSessionCheck.body.email).toBe('updated@ucab.edu.ve');
  });

  it('should redirect to a valid configured CHAT_WEB_URL conversation destination', async () => {
    const customApp = await createAuthApp({
      fakeProvider,
      chatWebUrl: 'https://chat.ucab.edu.ve/',
    });

    try {
      const start = await request(customApp.getHttpServer()).get(AUTH_START_URL);
      const startCookies = getSetCookies(start.headers);
      const state = extractCookieValue(startCookies, GOOGLE_STATE_COOKIE_NAME);
      const nonce = extractCookieValue(startCookies, GOOGLE_NONCE_COOKIE_NAME);
      nextClaims = { ...nextClaims, nonce };

      const callback = await request(customApp.getHttpServer())
        .get(AUTH_CALLBACK_URL)
        .query({ code: 'custom-code', state })
        .set('Cookie', [
          `${GOOGLE_STATE_COOKIE_NAME}=${state}`,
          `${GOOGLE_NONCE_COOKIE_NAME}=${nonce}`,
        ]);

      expect(callback.status).toBe(HttpStatus.FOUND);
      expect(callback.headers.location).toBe('https://chat.ucab.edu.ve/conversation');
    } finally {
      await customApp.close();
    }
  });

  it('should reject invalid or non-HTTP CHAT_WEB_URL configuration on module initialization', async () => {
    await expect(
      createAuthApp({ fakeProvider, chatWebUrl: 'javascript:alert(1)' }),
    ).rejects.toThrow(ENV_ERROR_MESSAGES.INVALID_CHAT_WEB_URL);

    await expect(
      createAuthApp({ fakeProvider, chatWebUrl: 'http://user:pass@localhost:5173' }),
    ).rejects.toThrow(ENV_ERROR_MESSAGES.INVALID_CHAT_WEB_URL);
  });
});
