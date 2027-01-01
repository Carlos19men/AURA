import { randomBytes } from 'node:crypto';
import {
  GoogleCalendarConnectionStatus,
  GoogleCalendarDefaults,
  GoogleCalendarEnv,
  GoogleCalendarErrorDetail,
} from '../google-calendar.constants.js';
import type { PersistedGoogleCalendarConnection } from '../domain/google-calendar.types.js';
import { GoogleCalendarTokenCryptoService } from '../infrastructure/crypto/google-calendar-token-crypto.service.js';
import { ErrorCode } from '../syncacademia.constants.js';
import { GoogleCalendarService } from './google-calendar.service.js';
import {
  GoogleCalendarClientError,
  GoogleCalendarClientErrorKind,
  type GoogleCalendarClientPort,
} from './ports/google-calendar-client.port.js';
import type { GoogleCalendarRepositoryPort } from './ports/google-calendar-repository.port.js';

function createMocks() {
  const repository: GoogleCalendarRepositoryPort = {
    findConnectionByOwner: vi.fn(),
    upsertConnection: vi.fn(),
    deleteConnectionByOwner: vi.fn(),
    markNeedsReconnection: vi.fn(),
    recordSyncError: vi.fn(),
    recordSyncSuccess: vi.fn(),
    findActiveConfirmedClasses: vi.fn(),
    findCanvasDeadlines: vi.fn(),
    findPlanEvaluations: vi.fn(),
    findNonTeachingDates: vi.fn(),
  };
  const client: GoogleCalendarClientPort = {
    exchangeCode: vi.fn(),
    refreshAccessToken: vi.fn(),
    revokeToken: vi.fn(),
    createCalendar: vi.fn(),
    upsertEvent: vi.fn(),
    deleteEvent: vi.fn(),
  };
  const crypto = new GoogleCalendarTokenCryptoService();
  return { repository, client, crypto };
}

function makeConnection(
  crypto: GoogleCalendarTokenCryptoService,
  overrides: Partial<PersistedGoogleCalendarConnection> = {},
): PersistedGoogleCalendarConnection {
  return {
    id: 'conn-1',
    ownerExternalId: 'student-1',
    encryptedRefreshToken: crypto.encrypt('refresh-secret'),
    calendarId: 'cal-aura-1',
    needsReconnection: false,
    lastSyncedAt: null,
    lastSyncError: null,
    syncedEventIds: [],
    createdAt: new Date(),
    updatedAt: new Date(),
    ...overrides,
  };
}

describe('GoogleCalendarService', () => {
  const savedEnv = {
    clientId: process.env[GoogleCalendarEnv.CLIENT_ID],
    clientSecret: process.env[GoogleCalendarEnv.CLIENT_SECRET],
    key: process.env[GoogleCalendarEnv.ENCRYPTION_KEY],
  };

  beforeEach(() => {
    process.env[GoogleCalendarEnv.CLIENT_ID] = 'test-client-id';
    process.env[GoogleCalendarEnv.CLIENT_SECRET] = 'test-client-secret';
    process.env[GoogleCalendarEnv.ENCRYPTION_KEY] =
      randomBytes(32).toString('base64');
  });

  afterEach(() => {
    if (savedEnv.clientId === undefined) {
      delete process.env[GoogleCalendarEnv.CLIENT_ID];
    } else {
      process.env[GoogleCalendarEnv.CLIENT_ID] = savedEnv.clientId;
    }
    if (savedEnv.clientSecret === undefined) {
      delete process.env[GoogleCalendarEnv.CLIENT_SECRET];
    } else {
      process.env[GoogleCalendarEnv.CLIENT_SECRET] = savedEnv.clientSecret;
    }
    if (savedEnv.key === undefined) {
      delete process.env[GoogleCalendarEnv.ENCRYPTION_KEY];
    } else {
      process.env[GoogleCalendarEnv.ENCRYPTION_KEY] = savedEnv.key;
    }
  });

  it('should return unavailable status when env config is missing', async () => {
    // Arrange
    delete process.env[GoogleCalendarEnv.ENCRYPTION_KEY];
    const { repository, client, crypto } = createMocks();
    const service = new GoogleCalendarService(repository, client, crypto);

    // Act
    const result = await service.getStatus('student-1', 'req-1');

    // Assert
    expect(result.data.status).toBe(GoogleCalendarConnectionStatus.UNAVAILABLE);
  });

  it('should reject connect when oauth state is invalid or reused', async () => {
    // Arrange
    const { repository, client, crypto } = createMocks();
    const service = new GoogleCalendarService(repository, client, crypto);
    const { data } = service.getAuthorizationUrl('student-1', 'req-auth');
    vi.mocked(client.exchangeCode).mockResolvedValue({
      accessToken: 'acc-1',
      refreshToken: 'ref-1',
    });
    vi.mocked(repository.upsertConnection).mockResolvedValue(
      makeConnection(crypto),
    );

    // Act
    await service.connect(
      'student-1',
      {
        code: 'auth-code',
        redirectUri: 'http://localhost:3001/calendar/google/callback',
        state: data.state,
      },
      'req-c1',
    );

    // Assert
    await expect(
      service.connect(
        'student-1',
        {
          code: 'auth-code',
          redirectUri: 'http://localhost:3001/calendar/google/callback',
          state: data.state,
        },
        'req-c2',
      ),
    ).rejects.toMatchObject({
      code: ErrorCode.BAD_REQUEST,
      detail: GoogleCalendarErrorDetail.INVALID_STATE,
    });
  });

  it('should write only changed events when syncing again', async () => {
    // Arrange
    const { repository, client, crypto } = createMocks();
    const service = new GoogleCalendarService(repository, client, crypto);
    const dueAt = new Date(Date.now() + 2 * 86_400_000);
    const deadline = (canvasAssignmentId: string, title: string) => ({
      canvasCourseId: '1',
      canvasAssignmentId,
      canvasCourseName: 'Cloud',
      title,
      dueAt,
      htmlUrl: null,
    });
    const connection = makeConnection(crypto, { calendarId: 'cal-1' });
    vi.mocked(repository.findConnectionByOwner).mockResolvedValue(connection);
    vi.mocked(client.refreshAccessToken).mockResolvedValue('acc-1');
    vi.mocked(repository.findActiveConfirmedClasses).mockResolvedValue([]);
    vi.mocked(repository.findPlanEvaluations).mockResolvedValue([]);
    vi.mocked(repository.findNonTeachingDates).mockResolvedValue([]);
    vi.mocked(repository.findCanvasDeadlines).mockResolvedValue([
      deadline('1', 'HW 1'),
      deadline('2', 'HW 2'),
      deadline('3', 'HW 3'),
    ]);
    await service.sync('student-1', 'req-first');
    const written = vi.mocked(repository.recordSyncSuccess).mock.calls[0][0].syncedEventIds;
    connection.syncedEventIds = written;
    vi.mocked(client.upsertEvent).mockClear();
    vi.mocked(repository.findCanvasDeadlines).mockResolvedValue([
      deadline('1', 'HW 1'),
      deadline('2', 'HW 2'),
      deadline('3', 'HW 3 moved'),
    ]);

    // Act
    await service.sync('student-1', 'req-second');

    // Assert: the probe event plus the one that changed; nothing is deleted
    expect(client.upsertEvent).toHaveBeenCalledTimes(2);
    expect(client.deleteEvent).not.toHaveBeenCalled();
  });

  it('should create aura calendar once and upsert events idempotently when syncing', async () => {
    // Arrange
    const { repository, client, crypto } = createMocks();
    const service = new GoogleCalendarService(repository, client, crypto);
    const dueAt = new Date(Date.now() + 2 * 86_400_000);
    vi.mocked(repository.findConnectionByOwner).mockResolvedValue(
      makeConnection(crypto, { calendarId: null, syncedEventIds: ['old-id'] }),
    );
    vi.mocked(client.refreshAccessToken).mockResolvedValue('acc-1');
    vi.mocked(client.createCalendar).mockResolvedValue('cal-new');
    vi.mocked(repository.findActiveConfirmedClasses).mockResolvedValue([]);
    vi.mocked(repository.findPlanEvaluations).mockResolvedValue([]);
    vi.mocked(repository.findNonTeachingDates).mockResolvedValue([]);
    vi.mocked(repository.findCanvasDeadlines).mockResolvedValue([
      {
        canvasCourseId: '1',
        canvasAssignmentId: '2',
        canvasCourseName: 'Cloud',
        title: 'HW 1',
        dueAt,
        htmlUrl: null,
      },
    ]);

    // Act
    const result = await service.sync('student-1', 'req-sync');

    // Assert
    expect(client.createCalendar).toHaveBeenCalledWith(
      'acc-1',
      GoogleCalendarDefaults.CALENDAR_SUMMARY,
      GoogleCalendarDefaults.TIME_ZONE,
    );
    expect(client.upsertEvent).toHaveBeenCalledTimes(1);
    expect(client.deleteEvent).toHaveBeenCalledWith(
      'acc-1',
      'cal-new',
      'old-id',
    );
    expect(result.data.calendarId).toBe('cal-new');
    expect(result.data.deletedEvents).toBe(1);
  });

  it('should recreate calendar when google returns not found on sync', async () => {
    // Arrange
    const { repository, client, crypto } = createMocks();
    const service = new GoogleCalendarService(repository, client, crypto);
    vi.mocked(repository.findConnectionByOwner).mockResolvedValue(
      makeConnection(crypto, { calendarId: 'cal-deleted' }),
    );
    vi.mocked(client.refreshAccessToken).mockResolvedValue('acc-1');
    vi.mocked(repository.findActiveConfirmedClasses).mockResolvedValue([]);
    vi.mocked(repository.findPlanEvaluations).mockResolvedValue([]);
    vi.mocked(repository.findNonTeachingDates).mockResolvedValue([]);
    vi.mocked(repository.findCanvasDeadlines).mockResolvedValue([
      {
        canvasCourseId: '1',
        canvasAssignmentId: '2',
        canvasCourseName: 'Cloud',
        title: 'HW 1',
        dueAt: new Date(Date.now() + 86_400_000),
        htmlUrl: null,
      },
    ]);
    vi.mocked(client.upsertEvent)
      .mockRejectedValueOnce(
        new GoogleCalendarClientError(
          GoogleCalendarClientErrorKind.CALENDAR_NOT_FOUND,
          GoogleCalendarErrorDetail.UPSTREAM_UNAVAILABLE,
        ),
      )
      .mockResolvedValueOnce();
    vi.mocked(client.createCalendar).mockResolvedValue('cal-recreated');

    // Act
    const result = await service.sync('student-1', 'req-recreate');

    // Assert
    expect(result.data.calendarId).toBe('cal-recreated');
    expect(result.data.recreatedCalendar).toBe(true);
  });

  it('should mark needs reconnection when google returns invalid_grant', async () => {
    // Arrange
    const { repository, client, crypto } = createMocks();
    const service = new GoogleCalendarService(repository, client, crypto);
    vi.mocked(repository.findConnectionByOwner).mockResolvedValue(
      makeConnection(crypto),
    );
    vi.mocked(client.refreshAccessToken).mockRejectedValue(
      new GoogleCalendarClientError(
        GoogleCalendarClientErrorKind.INVALID_GRANT,
        GoogleCalendarErrorDetail.INVALID_GRANT,
      ),
    );

    // Act / Assert
    await expect(service.sync('student-1', 'req-ig')).rejects.toMatchObject({
      code: ErrorCode.AUTHENTICATION_REQUIRED,
      detail: GoogleCalendarErrorDetail.INVALID_GRANT,
    });
    expect(repository.markNeedsReconnection).toHaveBeenCalledWith(
      'student-1',
      GoogleCalendarDefaults.INVALID_GRANT_ERROR,
    );
  });

  it('should preserve existing state when google is unavailable during sync', async () => {
    // Arrange
    const { repository, client, crypto } = createMocks();
    const service = new GoogleCalendarService(repository, client, crypto);
    vi.mocked(repository.findConnectionByOwner).mockResolvedValue(
      makeConnection(crypto),
    );
    vi.mocked(client.refreshAccessToken).mockRejectedValue(
      new GoogleCalendarClientError(
        GoogleCalendarClientErrorKind.UNAVAILABLE,
        GoogleCalendarErrorDetail.UPSTREAM_UNAVAILABLE,
      ),
    );

    // Act / Assert
    await expect(service.sync('student-1', 'req-down')).rejects.toMatchObject({
      code: ErrorCode.DEPENDENCY_UNAVAILABLE,
      detail: GoogleCalendarErrorDetail.UPSTREAM_UNAVAILABLE,
    });
    expect(repository.recordSyncError).toHaveBeenCalledWith(
      'student-1',
      ErrorCode.DEPENDENCY_UNAVAILABLE,
    );
    expect(repository.deleteConnectionByOwner).not.toHaveBeenCalled();
  });

  it('should revoke token and delete connection when disconnecting', async () => {
    // Arrange
    const { repository, client, crypto } = createMocks();
    const service = new GoogleCalendarService(repository, client, crypto);
    vi.mocked(repository.findConnectionByOwner).mockResolvedValue(
      makeConnection(crypto),
    );
    vi.mocked(client.revokeToken).mockResolvedValue();
    vi.mocked(repository.deleteConnectionByOwner).mockResolvedValue(true);

    // Act
    const result = await service.disconnect('student-1', 'req-disc');

    // Assert
    expect(client.revokeToken).toHaveBeenCalledWith('refresh-secret');
    expect(repository.deleteConnectionByOwner).toHaveBeenCalledWith(
      'student-1',
    );
    expect(result.data.status).toBe(
      GoogleCalendarConnectionStatus.DISCONNECTED,
    );
  });
});
