import { randomBytes } from 'node:crypto';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../src/app.module.js';
import {
  GOOGLE_CALENDAR_CLIENT_PORT,
  type GoogleCalendarClientPort,
} from '../src/syncacademia/application/ports/google-calendar-client.port.js';
import {
  GOOGLE_CALENDAR_REPOSITORY_PORT,
  type GoogleCalendarRepositoryPort,
} from '../src/syncacademia/application/ports/google-calendar-repository.port.js';
import type { PersistedGoogleCalendarConnection } from '../src/syncacademia/domain/google-calendar.types.js';
import {
  GoogleCalendarConnectionStatus,
  GoogleCalendarEnv,
  GoogleCalendarRoute,
} from '../src/syncacademia/google-calendar.constants.js';
import { SYNCACADEMIA_BASE_PATH } from '../src/syncacademia/syncacademia.constants.js';

const AUTH_HEADER = 'Bearer local-student-001';

function createFakeRepo(): GoogleCalendarRepositoryPort {
  let conn: PersistedGoogleCalendarConnection | null = null;
  return {
    async findConnectionByOwner(owner) {
      return conn?.ownerExternalId === owner ? conn : null;
    },
    async upsertConnection(input) {
      conn = {
        id: 'conn-e2e',
        ownerExternalId: input.ownerExternalId,
        encryptedRefreshToken: input.encryptedRefreshToken,
        calendarId: conn?.calendarId ?? null,
        needsReconnection: false,
        lastSyncedAt: conn?.lastSyncedAt ?? null,
        lastSyncError: null,
        syncedEventIds: conn?.syncedEventIds ?? [],
        createdAt: new Date(),
        updatedAt: new Date(),
      };
      return conn;
    },
    async deleteConnectionByOwner() {
      const had = conn !== null;
      conn = null;
      return had;
    },
    async markNeedsReconnection(_owner, err) {
      if (conn) {
        conn.needsReconnection = true;
        conn.lastSyncError = err;
      }
    },
    async recordSyncError(_owner, err) {
      if (conn) {
        conn.lastSyncError = err;
      }
    },
    async recordSyncSuccess(input) {
      if (conn) {
        conn.calendarId = input.calendarId;
        conn.syncedEventIds = input.syncedEventIds;
        conn.lastSyncedAt = input.syncedAt;
        conn.lastSyncError = null;
        conn.needsReconnection = false;
      }
    },
    async findActiveConfirmedClasses() {
      return [];
    },
    async findCanvasDeadlines() {
      return [
        {
          canvasCourseId: '10',
          canvasAssignmentId: '20',
          canvasCourseName: 'Cloud',
          title: 'Project 2',
          dueAt: new Date(Date.now() + 5 * 86_400_000),
          htmlUrl: 'https://modulo7.ucab.edu.ve/courses/10/assignments/20',
        },
      ];
    },
    async findPlanEvaluations() {
      return [];
    },
    async findNonTeachingDates() {
      return [];
    },
  };
}

describe('Google Calendar endpoints (e2e)', () => {
  let app: INestApplication;
  const fakeClient: GoogleCalendarClientPort = {
    exchangeCode: vi.fn().mockResolvedValue({
      accessToken: 'fake-access',
      refreshToken: 'fake-refresh',
    }),
    refreshAccessToken: vi.fn().mockResolvedValue('fake-access'),
    revokeToken: vi.fn().mockResolvedValue(undefined),
    createCalendar: vi.fn().mockResolvedValue('cal-e2e-1'),
    upsertEvent: vi.fn().mockResolvedValue(undefined),
    deleteEvent: vi.fn().mockResolvedValue(undefined),
  };

  beforeAll(async () => {
    process.env[GoogleCalendarEnv.CLIENT_ID] = 'e2e-client-id';
    process.env[GoogleCalendarEnv.CLIENT_SECRET] = 'e2e-client-secret';
    process.env[GoogleCalendarEnv.ENCRYPTION_KEY] =
      randomBytes(32).toString('base64');

    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    })
      .overrideProvider(GOOGLE_CALENDAR_CLIENT_PORT)
      .useValue(fakeClient)
      .overrideProvider(GOOGLE_CALENDAR_REPOSITORY_PORT)
      .useValue(createFakeRepo())
      .compile();

    app = moduleRef.createNestApplication();
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  it('should connect, sync, report status, and disconnect when using valid oauth state', async () => {
    // Arrange
    const base = `/${SYNCACADEMIA_BASE_PATH}`;
    const authRes = await request(app.getHttpServer())
      .get(`${base}/${GoogleCalendarRoute.AUTHORIZATION_URL}`)
      .set('Authorization', AUTH_HEADER)
      .expect(200);
    const { state } = authRes.body.data as { state: string };

    // Act - connect
    const connectRes = await request(app.getHttpServer())
      .post(`${base}/${GoogleCalendarRoute.CONNECT}`)
      .set('Authorization', AUTH_HEADER)
      .send({
        code: 'fake-code',
        redirectUri: 'http://localhost:3001/calendar/google/callback',
        state,
      })
      .expect(200);

    // Assert - connected without tokens
    expect(connectRes.body.data.status).toBe(
      GoogleCalendarConnectionStatus.CONNECTED,
    );
    expect(JSON.stringify(connectRes.body)).not.toContain('fake-refresh');

    // Act - sync twice
    const sync1 = await request(app.getHttpServer())
      .post(`${base}/${GoogleCalendarRoute.SYNC}`)
      .set('Authorization', AUTH_HEADER)
      .expect(200);
    const sync2 = await request(app.getHttpServer())
      .post(`${base}/${GoogleCalendarRoute.SYNC}`)
      .set('Authorization', AUTH_HEADER)
      .expect(200);

    // Assert - calendar created once
    expect(sync1.body.data.calendarId).toBe('cal-e2e-1');
    expect(sync2.body.data.calendarId).toBe('cal-e2e-1');
    expect(fakeClient.createCalendar).toHaveBeenCalledTimes(1);

    // Act - disconnect
    const discRes = await request(app.getHttpServer())
      .delete(`${base}/${GoogleCalendarRoute.DISCONNECT}`)
      .set('Authorization', AUTH_HEADER)
      .expect(200);

    // Assert - disconnected
    expect(discRes.body.data.status).toBe(
      GoogleCalendarConnectionStatus.DISCONNECTED,
    );
  });
});
