import { randomBytes } from 'node:crypto';
import { HttpStatus } from '@nestjs/common';
import {
  CanvasConnectionStatus,
  CanvasEnv,
  CanvasErrorDetail,
} from '../canvas.constants.js';
import type { PersistedCanvasConnection } from '../domain/canvas.types.js';
import { CanvasTokenCryptoService } from '../infrastructure/crypto/canvas-token-crypto.service.js';
import { SyncacademiaProblemException } from '../presentation/errors/syncacademia-problem.exception.js';
import { ErrorCode } from '../syncacademia.constants.js';
import { CanvasService } from './canvas.service.js';
import {
  CanvasClientError,
  CanvasClientErrorKind,
  type CanvasClientPort,
} from './ports/canvas-client.port.js';
import type { CanvasRepositoryPort } from './ports/canvas-repository.port.js';

function createMocks() {
  const repository: CanvasRepositoryPort = {
    findConnectionByOwner: vi.fn(),
    upsertConnection: vi.fn(),
    deleteConnectionByOwner: vi.fn(),
    recordSyncError: vi.fn(),
    syncAssignments: vi.fn(),
    findAssignmentsInInterval: vi.fn(),
  };
  const client: CanvasClientPort = {
    getSelf: vi.fn(),
    getActiveCourses: vi.fn(),
    getCourseAssignments: vi.fn(),
  };
  const crypto = new CanvasTokenCryptoService();
  return { repository, client, crypto };
}

describe('CanvasService', () => {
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

  it('should return unavailable status when encryption key is missing', async () => {
    // Arrange
    delete process.env[CanvasEnv.ENCRYPTION_KEY];
    const { repository, client, crypto } = createMocks();
    const service = new CanvasService(repository, client, crypto);

    // Act
    const response = await service.getStatus('student-1', 'req-1');

    // Assert
    expect(response.data.status).toBe(CanvasConnectionStatus.UNAVAILABLE);
    expect(response.data.canvasUserId).toBeNull();
  });

  it('should throw 503 when connecting without encryption key', async () => {
    // Arrange
    delete process.env[CanvasEnv.ENCRYPTION_KEY];
    const { repository, client, crypto } = createMocks();
    const service = new CanvasService(repository, client, crypto);

    // Act / Assert
    await expect(
      service.connect('student-1', 'fake-token', 'req-2'),
    ).rejects.toMatchObject({
      code: ErrorCode.DEPENDENCY_UNAVAILABLE,
      detail: CanvasErrorDetail.UNAVAILABLE,
    });
  });

  it('should validate token, encrypt it at rest, and never return it when connecting', async () => {
    // Arrange
    const { repository, client, crypto } = createMocks();
    const rawToken = 'canvas-secret-pat-12345';
    vi.mocked(client.getSelf).mockResolvedValue({
      id: 42,
      name: 'Ada Lovelace',
    });
    vi.mocked(repository.upsertConnection).mockImplementation(async (input) => ({
      id: 'conn-1',
      ownerExternalId: input.ownerExternalId,
      encryptedToken: input.encryptedToken,
      canvasUserId: input.canvasUserId,
      canvasUserName: input.canvasUserName,
      lastSyncedAt: null,
      lastSyncError: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    }));
    const service = new CanvasService(repository, client, crypto);

    // Act
    const response = await service.connect('student-1', rawToken, 'req-3');

    // Assert
    expect(client.getSelf).toHaveBeenCalledWith(rawToken);
    expect(response.data.status).toBe(CanvasConnectionStatus.CONNECTED);
    expect(response.data.canvasUserId).toBe('42');
    expect(JSON.stringify(response)).not.toContain(rawToken);
    const savedCall = vi.mocked(repository.upsertConnection).mock.calls[0][0];
    expect(savedCall.encryptedToken).not.toContain(rawToken);
    expect(crypto.decrypt(savedCall.encryptedToken)).toBe(rawToken);
  });

  it('should throw 401 when Canvas rejects the personal access token', async () => {
    // Arrange
    const { repository, client, crypto } = createMocks();
    vi.mocked(client.getSelf).mockRejectedValue(
      new CanvasClientError(
        CanvasClientErrorKind.UNAUTHORIZED,
        CanvasErrorDetail.INVALID_TOKEN,
      ),
    );
    const service = new CanvasService(repository, client, crypto);

    // Act / Assert
    const error = await service
      .connect('student-1', 'bad-token', 'req-4')
      .catch((err: unknown) => err);
    expect(error).toBeInstanceOf(SyncacademiaProblemException);
    expect((error as SyncacademiaProblemException).getStatus()).toBe(
      HttpStatus.UNAUTHORIZED,
    );
    expect((error as SyncacademiaProblemException).detail).toBe(
      CanvasErrorDetail.INVALID_TOKEN,
    );
  });

  it('should preserve previous assignments and record error when Canvas is down during sync', async () => {
    // Arrange
    const { repository, client, crypto } = createMocks();
    const connection: PersistedCanvasConnection = {
      id: 'conn-1',
      ownerExternalId: 'student-1',
      encryptedToken: crypto.encrypt('pat-123'),
      canvasUserId: '42',
      canvasUserName: 'Ada',
      lastSyncedAt: new Date('2026-01-10T00:00:00.000Z'),
      lastSyncError: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    };
    vi.mocked(repository.findConnectionByOwner).mockResolvedValue(connection);
    vi.mocked(client.getActiveCourses).mockRejectedValue(
      new CanvasClientError(
        CanvasClientErrorKind.UNAVAILABLE,
        CanvasErrorDetail.UPSTREAM_UNAVAILABLE,
      ),
    );
    const service = new CanvasService(repository, client, crypto);

    // Act / Assert
    await expect(service.sync('student-1', 'req-5')).rejects.toMatchObject({
      code: ErrorCode.DEPENDENCY_UNAVAILABLE,
      detail: CanvasErrorDetail.UPSTREAM_UNAVAILABLE,
    });
    expect(repository.syncAssignments).not.toHaveBeenCalled();
    expect(repository.recordSyncError).toHaveBeenCalledWith(
      'student-1',
      ErrorCode.DEPENDENCY_UNAVAILABLE,
    );
  });

  it('should delete stored connection and return disconnected when disconnecting', async () => {
    // Arrange
    const { repository, client, crypto } = createMocks();
    vi.mocked(repository.deleteConnectionByOwner).mockResolvedValue(true);
    const service = new CanvasService(repository, client, crypto);

    // Act
    const response = await service.disconnect('student-1', 'req-6');

    // Assert
    expect(repository.deleteConnectionByOwner).toHaveBeenCalledWith('student-1');
    expect(response.data.status).toBe(CanvasConnectionStatus.DISCONNECTED);
  });
});
