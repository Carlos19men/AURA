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
const G1_AUTH_URL = 'https://accounts.google.com/o/oauth2/v2/auth?state=g1-state-123';
const G1_STATE = 'g1-state-123';
const G1_EXPIRES_AT = new Date(Date.now() + 300_000).toISOString();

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
  it('should consume registered state only once for the matching user', () => {
    const service = new GoogleCalendarOAuthStateService(createConfigMock({}));
    service.registerState(STUDENT_USER.userId, G1_STATE, G1_EXPIRES_AT);

    expect(service.consumeState(G1_STATE, G1_STATE, OTHER_USER_ID)).toBe(false);

    service.registerState(STUDENT_USER.userId, G1_STATE, G1_EXPIRES_AT);
    expect(service.consumeState(G1_STATE, G1_STATE, STUDENT_USER.userId)).toBe(true);
    expect(service.consumeState(G1_STATE, G1_STATE, STUDENT_USER.userId)).toBe(false);
  });
});

describe('SyncacademiaGoogleCalendarController', () => {
  it('should call authorization operation, set state cookie, and redirect to returned url', async () => {
    const config = createConfigMock({ [EnvKey.CHAT_WEB_URL]: WEB_URL });
    const executor = createExecutorMock();
    executor.execute.mockResolvedValueOnce({
      data: {
        data: {
          authorizationUrl: G1_AUTH_URL,
          state: G1_STATE,
          expiresAt: G1_EXPIRES_AT,
        },
        meta: { requestId: 'req-auth' },
      },
    });
    const stateService = new GoogleCalendarOAuthStateService(config);
    const controller = new SyncacademiaGoogleCalendarController(
      executor,
      stateService,
      config,
    );
    const response = createResponseMock();

    await controller.startConsent(STUDENT_USER, response);

    expect(executor.execute).toHaveBeenCalledWith({
      operationId: G1OperationId.SYNCACADEMIA_AUTORIZACION_GOOGLE_CALENDAR,
      callerContext: G1CallerContext.PLATFORM_INTERNAL,
      user: STUDENT_USER,
      input: {},
    });
    expect(response.cookie).toHaveBeenCalledWith(
      GOOGLE_CALENDAR_STATE_COOKIE_NAME,
      G1_STATE,
      expect.objectContaining({ httpOnly: true }),
    );
    expect(response.redirect).toHaveBeenCalledWith(HttpStatus.FOUND, G1_AUTH_URL);
  });

  it('should redirect to agenda unavailable flag when authorization operation fails', async () => {
    const config = createConfigMock({ [EnvKey.CHAT_WEB_URL]: WEB_URL });
    const executor = createExecutorMock();
    executor.execute.mockRejectedValueOnce(
      new G1CatalogError(G1CatalogErrorCode.G1_UPSTREAM_UNAVAILABLE),
    );
    const stateService = new GoogleCalendarOAuthStateService(config);
    const controller = new SyncacademiaGoogleCalendarController(
      executor,
      stateService,
      config,
    );
    const response = createResponseMock();

    await controller.startConsent(STUDENT_USER, response);

    expect(response.redirect).toHaveBeenCalledWith(
      HttpStatus.FOUND,
      `${WEB_URL}/agenda?${GOOGLE_CALENDAR_RESULT_QUERY_PARAM}=${GOOGLE_CALENDAR_RESULT_UNAVAILABLE}`,
    );
  });

  it('should call status, disconnect, and sync operations with platform internal context', async () => {
    const config = createConfigMock({ [EnvKey.CHAT_WEB_URL]: WEB_URL });
    const executor = createExecutorMock();
    const syncedAt = new Date().toISOString();
    executor.execute
      .mockResolvedValueOnce({
        data: {
          data: {
            status: 'disconnected',
            calendarId: null,
            needsReconnection: false,
            lastSyncedAt: null,
            lastSyncError: null,
          },
          meta: { requestId: 'req-status' },
        },
      })
      .mockResolvedValueOnce({
        data: {
          data: {
            status: 'disconnected',
            calendarId: null,
            needsReconnection: false,
            lastSyncedAt: null,
            lastSyncError: null,
          },
          meta: { requestId: 'req-disconnect' },
        },
      })
      .mockResolvedValueOnce({
        data: {
          data: {
            status: 'connected',
            calendarId: 'cal-1',
            upsertedEvents: 4,
            deletedEvents: 1,
            recreatedCalendar: false,
            syncedAt,
          },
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
    expect(status.data.needsReconnection).toBe(false);
    expect(disconnected.data.status).toBe('disconnected');
    expect(synced.data.upsertedEvents).toBe(4);
    expect(synced.data.deletedEvents).toBe(1);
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
  it('should forward code and state and redirect with connected flag when state is valid', async () => {
    const config = createConfigMock({ [EnvKey.CHAT_WEB_URL]: WEB_URL });
    const stateService = new GoogleCalendarOAuthStateService(config);
    stateService.registerState(STUDENT_USER.userId, G1_STATE, G1_EXPIRES_AT);
    const executor = createExecutorMock();
    executor.execute.mockResolvedValueOnce({ data: { data: { status: 'connected' }, meta: {} } });
    const controller = new GoogleCalendarCallbackController(executor, stateService, config);
    const response = createResponseMock();
    const request = {
      headers: { cookie: `${GOOGLE_CALENDAR_STATE_COOKIE_NAME}=${G1_STATE}` },
    } as unknown as Request;

    await controller.handleCallback(
      STUDENT_USER,
      { code: 'oauth-code-xyz', state: G1_STATE },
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
          state: G1_STATE,
        },
      },
    });
    expect(response.redirect).toHaveBeenCalledWith(
      HttpStatus.FOUND,
      `${WEB_URL}/agenda?${GOOGLE_CALENDAR_RESULT_QUERY_PARAM}=${GOOGLE_CALENDAR_RESULT_CONNECTED}`,
    );
  });

  it('should redirect with error flag without calling backend when state is invalid', async () => {
    const config = createConfigMock({ [EnvKey.CHAT_WEB_URL]: WEB_URL });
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
    const config = createConfigMock({ [EnvKey.CHAT_WEB_URL]: WEB_URL });
    const stateService = new GoogleCalendarOAuthStateService(config);
    stateService.registerState(STUDENT_USER.userId, G1_STATE, G1_EXPIRES_AT);
    const executor = createExecutorMock();
    executor.execute.mockRejectedValueOnce(new Error('upstream failure'));
    const controller = new GoogleCalendarCallbackController(executor, stateService, config);
    const response = createResponseMock();
    const request = {
      headers: { cookie: `${GOOGLE_CALENDAR_STATE_COOKIE_NAME}=${G1_STATE}` },
    } as unknown as Request;

    await controller.handleCallback(
      STUDENT_USER,
      { code: 'secret-oauth-code', state: G1_STATE },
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
