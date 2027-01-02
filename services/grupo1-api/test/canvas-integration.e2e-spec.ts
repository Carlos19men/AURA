import { randomBytes } from 'node:crypto';
import { AgendaService } from '../src/syncacademia/application/agenda.service.js';
import { CanvasService } from '../src/syncacademia/application/canvas.service.js';
import type { AgendaRepositoryPort } from '../src/syncacademia/application/ports/agenda-repository.port.js';
import type { CanvasClientPort } from '../src/syncacademia/application/ports/canvas-client.port.js';
import type { CanvasRepositoryPort } from '../src/syncacademia/application/ports/canvas-repository.port.js';
import {
  CanvasConnectionStatus,
  CanvasEnv,
} from '../src/syncacademia/canvas.constants.js';
import type {
  PersistedCanvasAssignment,
  PersistedCanvasConnection,
} from '../src/syncacademia/domain/canvas.types.js';
import { CanvasTokenCryptoService } from '../src/syncacademia/infrastructure/crypto/canvas-token-crypto.service.js';

describe('Canvas integration flow (e2e with fake Canvas)', () => {
  const originalKey = process.env[CanvasEnv.ENCRYPTION_KEY];

  beforeEach(() => {
    process.env[CanvasEnv.ENCRYPTION_KEY] = randomBytes(32).toString('base64');
  });

  afterEach(() => {
    if (originalKey === undefined) {
      delete process.env[CanvasEnv.ENCRYPTION_KEY];
    } else {
      process.env[CanvasEnv.ENCRYPTION_KEY] = originalKey;
    }
  });

  it('should connect, sync assignments into agenda without confirmed schedule, and disconnect cleanly', async () => {
    // Arrange
    const connections = new Map<string, PersistedCanvasConnection>();
    let assignments: PersistedCanvasAssignment[] = [];

    const canvasRepo: CanvasRepositoryPort = {
      findConnectionByOwner: async (owner) => connections.get(owner) ?? null,
      upsertConnection: async (input) => {
        const record: PersistedCanvasConnection = {
          id: 'conn-1',
          ownerExternalId: input.ownerExternalId,
          encryptedToken: input.encryptedToken,
          canvasUserId: input.canvasUserId,
          canvasUserName: input.canvasUserName,
          lastSyncedAt: null,
          lastSyncError: null,
          createdAt: new Date(),
          updatedAt: new Date(),
        };
        connections.set(input.ownerExternalId, record);
        return record;
      },
      deleteConnectionByOwner: async (owner) => {
        assignments = assignments.filter((a) => a.ownerExternalId !== owner);
        return connections.delete(owner);
      },
      recordSyncError: async () => undefined,
      syncAssignments: async (input) => {
        const previousCount = assignments.filter(
          (a) => a.ownerExternalId === input.ownerExternalId,
        ).length;
        assignments = input.assignments.map((item, idx) => ({
          id: `assign-${idx}`,
          connectionId: input.connectionId,
          ownerExternalId: input.ownerExternalId,
          ...item,
          syncedAt: input.syncedAt,
        }));
        return {
          upsertedCount: assignments.length,
          removedCount: Math.max(0, previousCount - assignments.length),
        };
      },
      findAssignmentsInInterval: async (owner, from, to) =>
        assignments.filter(
          (a) =>
            a.ownerExternalId === owner &&
            a.dueAt >= from &&
            a.dueAt < to,
        ),
    };

    const fakeCanvas: CanvasClientPort = {
      getSelf: async () => ({ id: 99, name: 'Test Student' }),
      getActiveCourses: async () => [{ id: 101, name: 'Sistemas Distribuidos' }],
      getCourseAssignments: async () => [
        {
          id: 501,
          name: 'Proyecto 2',
          due_at: '2026-01-15T18:00:00Z',
          published: true,
        },
        {
          id: 502,
          name: 'Oculta',
          due_at: '2026-01-15T20:00:00Z',
          published: false,
        },
      ],
    };

    const agendaRepo: AgendaRepositoryPort = {
      findAcademicPeriodByIdentifier: async () => ({
        id: 'period-uuid',
        externalId: 'period-2026-1',
        startsAt: new Date('2026-01-01T00:00:00Z'),
        endsAt: new Date('2026-06-30T23:59:59Z'),
      }),
      findActiveAcademicLoad: async () => null,
      findAcademicDatesOverlapping: async () => [],
    };

    const crypto = new CanvasTokenCryptoService();
    const canvasService = new CanvasService(canvasRepo, fakeCanvas, crypto);
    const agendaService = new AgendaService(agendaRepo, canvasRepo);

    // Act
    await canvasService.connect('student-1', 'pat-fake', 'req-1');
    const syncResult = await canvasService.sync('student-1', 'req-2');
    const agenda = await agendaService.getAgenda({
      query: {
        periodId: 'period-2026-1',
        from: '2026-01-12T00:00:00-04:00',
        to: '2026-01-19T00:00:00-04:00',
      },
      actorExternalId: 'student-1',
      requestId: 'req-3',
    });
    const disconnectResult = await canvasService.disconnect('student-1', 'req-4');
    const agendaAfter = await agendaService.getAgenda({
      query: {
        periodId: 'period-2026-1',
        from: '2026-01-12T00:00:00-04:00',
        to: '2026-01-19T00:00:00-04:00',
      },
      actorExternalId: 'student-1',
      requestId: 'req-5',
    });

    // Assert
    expect(syncResult.data.upsertedAssignments).toBe(1);
    expect(agenda.data.classes).toEqual([]);
    expect(agenda.data.evaluations).toHaveLength(1);
    expect(agenda.data.evaluations[0].title).toBe('Proyecto 2');
    expect(disconnectResult.data.status).toBe(
      CanvasConnectionStatus.DISCONNECTED,
    );
    expect(agendaAfter.data.evaluations).toEqual([]);
  });
});
