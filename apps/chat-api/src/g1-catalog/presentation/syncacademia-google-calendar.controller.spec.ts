import { HttpException, HttpStatus } from '@nestjs/common';
import type { ConfigService } from '@nestjs/config';
import type { Request, Response } from 'express';
import { describe, expect, it, vi } from 'vitest';
import type { AuthenticatedUser } from '../../auth/domain/session.types.js';
import { EnvKey } from '../../common/constants/app.constants.js';
import { ChatUserRole } from '../../conversations/conversations.constants.js';
import type { G1CatalogExecutorService } from '../application/g1-catalog-executor.service.js';
import { GoogleCalendarOAuthStateService } from '../application/google-calendar-oauth-state.service.js';
import { G1CatalogError } from '../domain/g1-operation.types.js';
import {
  G1CallerContext,
  G1CatalogErrorCode,
  G1OperationId,
  GOOGLE_CALENDAR_DEFAULT_REDIRECT_URI,
  GOOGLE_CALENDAR_OAUTH_ACCESS_TYPE,
  GOOGLE_CALENDAR_OAUTH_AUTHORIZATION_URL,
  GOOGLE_CALENDAR_OAUTH_PROMPT,
  GOOGLE_CALENDAR_OAUTH_SCOPE,
  GOOGLE_CALENDAR_RESULT_CONNECTED,
  GOOGLE_CALENDAR_RESULT_ERROR,
  GOOGLE_CALENDAR_RESULT_QUERY_PARAM,
  GOOGLE_CALENDAR_RESULT_UNAVAILABLE,
  GOOGLE_CALENDAR_STATE_COOKIE_NAME,
} from '../g1-catalog.constants.js';
import { GoogleCalendarCallbackController } from './google-calendar-callback.controller.js';
import { SyncacademiaGoogleCalendarController } from './syncacademia-google-calendar.controller.js';

const STUDENT_USER: AuthenticatedUser = {
  userId: '00000000-0000-4000-8000-000000000001',
  email: 'student@est.ucab.edu.ve',
  displayName: 'Test Student',
  role: ChatUserRole.USER,
};

const OTHER_USER_ID = '00000000-0000-4000-8000-000000000002';
const WEB_URL = 'http://localhost:5173';
const CLIENT_ID = 'test-gcal-client-id.apps.googleusercontent.com';

function createConfigMock(values: Record<string, string | undefined>): ConfigService {
  return {
    get: vi.fn((key: string) => values[key]),
  } as unknown as ConfigService;
}

function createExecutorMock() {
  return {
    execute: vi.fn(),
  } as unknown as G1CatalogExecutorService & {
    execute: ReturnType<typeof vi.fn>;
  };
}

function createResponseMock() {
  return {
    cookie: vi.fn(),
    clearCookie: vi.fn(),
    redirect: vi.fn(),
  } as unknown as Response & {
    cookie: ReturnType<typeof vi.fn>;
    clearCookie: ReturnType<typeof vi.fn>;
    redirect: ReturnType<typeof vi.fn>;
  };
}

describe('GoogleCalendarOAuthStateService', () => {
  it('should return null when GOOGLE_CALENDAR_CLIENT_ID is not configured', () => {
    const service = new GoogleCalendarOAuthStateService(createConfigMock({}));

    expect(service.isConfigured()).toBe(false);
    expect(service.startConsent(STUDENT_USER.userId)).toBeNull();
  });

  it('should build consent URL with required scope and offline params when configured', () => {
    const service = new GoogleCalendarOAuthStateService(
      createConfigMock({
        [EnvKey.GOOGLE_CALENDAR_CLIENT_ID]: CLIENT_ID,
      }),
    );

    const consent = service.startConsent(STUDENT_USER.userId);

    expect(consent).not.toBeNull();
    const url = new URL(consent!.authorizationUrl);
    expect(url.origin + url.pathname).toBe(GOOGLE_CALENDAR_OAUTH_AUTHORIZATION_URL);
    expect(url.searchParams.get('client_id')).toBe(CLIENT_ID);
    expect(url.searchParams.get('redirect_uri')).toBe(GOOGLE_CALENDAR_DEFAULT_REDIRECT_URI);
    expect(url.searchParams.get('scope')).toBe(GOOGLE_CALENDAR_OAUTH_SCOPE);
    expect(url.searchParams.get('access_type')).toBe(GOOGLE_CALENDAR_OAUTH_ACCESS_TYPE);
    expect(url.searchParams.get('prompt')).toBe(GOOGLE_CALENDAR_OAUTH_PROMPT);
    expect(url.searchParams.get('state')).toBe(consent!.state);
  });

  it('should consume state only once for the matching user', () => {
    const service = new GoogleCalendarOAuthStateService(
      createConfigMock({
        [EnvKey.GOOGLE_CALENDAR_CLIENT_ID]: CLIENT_ID,
      }),
    );
    const consent = service.startConsent(STUDENT_USER.userId)!;

    expect(service.consumeState(consent.state, consent.state, OTHER_USER_ID)).toBe(false);
    const secondConsent = service.startConsent(STUDENT_USER.userId)!;
    expect(
      service.consumeState(secondConsent.state, secondConsent.state, STUDENT_USER.userId),
    ).toBe(true);
    expect(
      service.consumeState(secondConsent.state, secondConsent.state, STUDENT_USER.userId),
    ).toBe(false);
  });
});

describe('SyncacademiaGoogleCalendarController', () => {
  it('should redirect to Google consent and set state cookie when configured', () => {
    const config = createConfigMock({
      [EnvKey.GOOGLE_CALENDAR_CLIENT_ID]: CLIENT_ID,
      [EnvKey.CHAT_WEB_URL]: WEB_URL,
    });
    const stateService = new GoogleCalendarOAuthStateService(config);
    const controller = new SyncacademiaGoogleCalendarController(
      createExecutorMock(),
      stateService,
      config,
    );
    const response = createResponseMock();

    controller.startConsent(STUDENT_USER, response);

    expect(response.cookie).toHaveBeenCalledWith(
      GOOGLE_CALENDAR_STATE_COOKIE_NAME,
      expect.any(String),
      expect.objectContaining({ httpOnly: true }),
    );
    expect(response.redirect).toHaveBeenCalledWith(
      HttpStatus.FOUND,
      expect.stringContaining(GOOGLE_CALENDAR_OAUTH_AUTHORIZATION_URL),
    );
  });

  it('should redirect to agenda unavailable flag when not configured', () => {
    const config = createConfigMock({ [EnvKey.CHAT_WEB_URL]: WEB_URL });
    const stateService = new GoogleCalendarOAuthStateService(config);
    const controller = new SyncacademiaGoogleCalendarController(
      createExecutorMock(),
      stateService,
      config,
    );
    const response = createResponseMock();

    controller.startConsent(STUDENT_USER, response);

    expect(response.redirect).toHaveBeenCalledWith(
      HttpStatus.FOUND,
      `${WEB_URL}/agenda?${GOOGLE_CALENDAR_RESULT_QUERY_PARAM}=${GOOGLE_CALENDAR_RESULT_UNAVAILABLE}`,
    );
  });

  it('should call status, disconnect, and sync operations with platform internal context', async () => {
    const config = createConfigMock({ [EnvKey.CHAT_WEB_URL]: WEB_URL });
    const executor = createExecutorMock();
    executor.execute
      .mockResolvedValueOnce({
        data: {
          data: { status: 'disconnected', calendarId: null, lastSyncedAt: null, lastSyncError: null },
          meta: { requestId: 'req-status' },
        },
      })
      .mockResolvedValueOnce({
        data: {
          data: { status: 'disconnected', calendarId: null, lastSyncedAt: null, lastSyncError: null },
          meta: { requestId: 'req-disconnect' },
        },
      })
      .mockResolvedValueOnce({
        data: {
          data: { status: 'connected', createdEvents: 3, updatedEvents: 1, deletedEvents: 0 },
          meta: { requestId: 'req-sync' },
        },
      });
    const controller = new SyncacademiaGoogleCalendarController(
      executor,
      new GoogleCalendarOAuthStateService(config),
      config,
    );

    const status = await controller.getStatus(STUDENT_USER);
    const disconnected = await controller.disconnect(STUDENT_USER);
    const synced = await controller.sync(STUDENT_USER);

    expect(status.data.status).toBe('disconnected');
    expect(disconnected.data.status).toBe('disconnected');
    expect(synced.data.createdEvents).toBe(3);
    expect(executor.execute).toHaveBeenNthCalledWith(1, {
      operationId: G1OperationId.SYNCACADEMIA_ESTADO_GOOGLE_CALENDAR,
      callerContext: G1CallerContext.PLATFORM_INTERNAL,
      user: STUDENT_USER,
      input: {},
    });
    expect(executor.execute).toHaveBeenNthCalledWith(2, {
      operationId: G1OperationId.SYNCACADEMIA_DESCONECTAR_GOOGLE_CALENDAR,
      callerContext: G1CallerContext.PLATFORM_INTERNAL,
      user: STUDENT_USER,
      input: {},
    });
    expect(executor.execute).toHaveBeenNthCalledWith(3, {
      operationId: G1OperationId.SYNCACADEMIA_SINCRONIZAR_GOOGLE_CALENDAR,
      callerContext: G1CallerContext.PLATFORM_INTERNAL,
      user: STUDENT_USER,
      input: {},
    });
  });

  it('should map G1CatalogError to HttpException when upstream fails', async () => {
    const config = createConfigMock({ [EnvKey.CHAT_WEB_URL]: WEB_URL });
    const executor = createExecutorMock();
    executor.execute.mockRejectedValueOnce(
      new G1CatalogError(G1CatalogErrorCode.G1_UPSTREAM_UNAVAILABLE),
    );
    const controller = new SyncacademiaGoogleCalendarController(
      executor,
      new GoogleCalendarOAuthStateService(config),
      config,
    );

    await expect(controller.getStatus(STUDENT_USER)).rejects.toBeInstanceOf(HttpException);
  });
});

describe('GoogleCalendarCallbackController', () => {
  it('should forward code and redirect with connected flag when state is valid', async () => {
    const config = createConfigMock({
      [EnvKey.GOOGLE_CALENDAR_CLIENT_ID]: CLIENT_ID,
      [EnvKey.CHAT_WEB_URL]: WEB_URL,
    });
    const stateService = new GoogleCalendarOAuthStateService(config);
    const consent = stateService.startConsent(STUDENT_USER.userId)!;
    const executor = createExecutorMock();
    executor.execute.mockResolvedValueOnce({ data: { data: { status: 'connected' }, meta: {} } });
    const controller = new GoogleCalendarCallbackController(executor, stateService, config);
    const response = createResponseMock();
    const request = {
      headers: { cookie: `${GOOGLE_CALENDAR_STATE_COOKIE_NAME}=${consent.state}` },
    } as unknown as Request;

    await controller.handleCallback(
      STUDENT_USER,
      { code: 'oauth-code-xyz', state: consent.state },
      request,
      response,
    );

    expect(response.clearCookie).toHaveBeenCalledWith(
      GOOGLE_CALENDAR_STATE_COOKIE_NAME,
      expect.any(Object),
    );
    expect(executor.execute).toHaveBeenCalledWith({
      operationId: G1OperationId.SYNCACADEMIA_CONECTAR_GOOGLE_CALENDAR,
      callerContext: G1CallerContext.PLATFORM_INTERNAL,
      user: STUDENT_USER,
      input: {
        body: {
          code: 'oauth-code-xyz',
          redirectUri: GOOGLE_CALENDAR_DEFAULT_REDIRECT_URI,
        },
      },
    });
    expect(response.redirect).toHaveBeenCalledWith(
      HttpStatus.FOUND,
      `${WEB_URL}/agenda?${GOOGLE_CALENDAR_RESULT_QUERY_PARAM}=${GOOGLE_CALENDAR_RESULT_CONNECTED}`,
    );
  });

  it('should redirect with error flag without calling backend when state is invalid', async () => {
    const config = createConfigMock({
      [EnvKey.GOOGLE_CALENDAR_CLIENT_ID]: CLIENT_ID,
      [EnvKey.CHAT_WEB_URL]: WEB_URL,
    });
    const stateService = new GoogleCalendarOAuthStateService(config);
    const executor = createExecutorMock();
    const controller = new GoogleCalendarCallbackController(executor, stateService, config);
    const response = createResponseMock();
    const request = { headers: { cookie: '' } } as unknown as Request;

    await controller.handleCallback(
      STUDENT_USER,
      { code: 'oauth-code-xyz', state: 'bad-state' },
      request,
      response,
    );

    expect(executor.execute).not.toHaveBeenCalled();
    expect(response.redirect).toHaveBeenCalledWith(
      HttpStatus.FOUND,
      `${WEB_URL}/agenda?${GOOGLE_CALENDAR_RESULT_QUERY_PARAM}=${GOOGLE_CALENDAR_RESULT_ERROR}`,
    );
  });

  it('should redirect with error flag and not leak code when upstream fails', async () => {
    const config = createConfigMock({
      [EnvKey.GOOGLE_CALENDAR_CLIENT_ID]: CLIENT_ID,
      [EnvKey.CHAT_WEB_URL]: WEB_URL,
    });
    const stateService = new GoogleCalendarOAuthStateService(config);
    const consent = stateService.startConsent(STUDENT_USER.userId)!;
    const executor = createExecutorMock();
    executor.execute.mockRejectedValueOnce(new Error('upstream failure'));
    const controller = new GoogleCalendarCallbackController(executor, stateService, config);
    const response = createResponseMock();
    const request = {
      headers: { cookie: `${GOOGLE_CALENDAR_STATE_COOKIE_NAME}=${consent.state}` },
    } as unknown as Request;

    await controller.handleCallback(
      STUDENT_USER,
      { code: 'secret-oauth-code', state: consent.state },
      request,
      response,
    );

    const redirectTarget = response.redirect.mock.calls[0]?.[1] as string;
    expect(redirectTarget).toBe(
      `${WEB_URL}/agenda?${GOOGLE_CALENDAR_RESULT_QUERY_PARAM}=${GOOGLE_CALENDAR_RESULT_ERROR}`,
    );
    expect(redirectTarget).not.toContain('secret-oauth-code');
  });
});
