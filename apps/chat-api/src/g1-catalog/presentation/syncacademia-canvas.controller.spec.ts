import { HttpException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import type { AuthenticatedUser } from '../../auth/domain/session.types.js';
import { ChatUserRole } from '../../conversations/conversations.constants.js';
import type { G1CatalogExecutorService } from '../application/g1-catalog-executor.service.js';
import { G1CatalogError } from '../domain/g1-operation.types.js';
import {
  G1CallerContext,
  G1CatalogErrorCode,
  G1OperationId,
} from '../g1-catalog.constants.js';
import { SyncacademiaCanvasController } from './syncacademia-canvas.controller.js';

const STUDENT_USER: AuthenticatedUser = {
  userId: '00000000-0000-4000-8000-000000000001',
  email: 'student@est.ucab.edu.ve',
  displayName: 'Test Student',
  role: ChatUserRole.USER,
};

function createExecutorMock() {
  return {
    execute: vi.fn(),
  } as unknown as G1CatalogExecutorService & {
    execute: ReturnType<typeof vi.fn>;
  };
}

describe('SyncacademiaCanvasController', () => {
  it('should call status operation with platform internal context when checking status', async () => {
    const executor = createExecutorMock();
    executor.execute.mockResolvedValueOnce({
      data: {
        data: {
          status: 'disconnected',
          canvasUserId: null,
          canvasUserName: null,
          lastSyncedAt: null,
          lastSyncError: null,
        },
        meta: { requestId: 'req-status' },
      },
    });
    const controller = new SyncacademiaCanvasController(executor);

    const response = await controller.getStatus(STUDENT_USER);

    expect(executor.execute).toHaveBeenCalledWith({
      operationId: G1OperationId.SYNCACADEMIA_ESTADO_CANVAS,
      callerContext: G1CallerContext.PLATFORM_INTERNAL,
      user: STUDENT_USER,
      input: {},
    });
    expect(response.data.status).toBe('disconnected');
  });

  it('should forward token to connect operation without returning it when connecting', async () => {
    const executor = createExecutorMock();
    executor.execute.mockResolvedValueOnce({
      data: {
        data: {
          status: 'connected',
          canvasUserId: '42',
          canvasUserName: 'Student Name',
          lastSyncedAt: null,
          lastSyncError: null,
        },
        meta: { requestId: 'req-connect' },
      },
    });
    const controller = new SyncacademiaCanvasController(executor);

    const response = await controller.connect(STUDENT_USER, { token: 'canvas-pat-123' });

    expect(executor.execute).toHaveBeenCalledWith({
      operationId: G1OperationId.SYNCACADEMIA_CONECTAR_CANVAS,
      callerContext: G1CallerContext.PLATFORM_INTERNAL,
      user: STUDENT_USER,
      input: { body: { token: 'canvas-pat-123' } },
    });
    expect(response.data.status).toBe('connected');
    expect(JSON.stringify(response)).not.toContain('canvas-pat-123');
  });

  it('should call disconnect operation with platform internal context when disconnecting', async () => {
    const executor = createExecutorMock();
    executor.execute.mockResolvedValueOnce({
      data: {
        data: {
          status: 'disconnected',
          canvasUserId: null,
          canvasUserName: null,
          lastSyncedAt: null,
          lastSyncError: null,
        },
        meta: { requestId: 'req-disconnect' },
      },
    });
    const controller = new SyncacademiaCanvasController(executor);

    const response = await controller.disconnect(STUDENT_USER);

    expect(executor.execute).toHaveBeenCalledWith({
      operationId: G1OperationId.SYNCACADEMIA_DESCONECTAR_CANVAS,
      callerContext: G1CallerContext.PLATFORM_INTERNAL,
      user: STUDENT_USER,
      input: {},
    });
    expect(response.data.status).toBe('disconnected');
  });

  it('should call sync operation and return counts when syncing', async () => {
    const nowIso = new Date().toISOString();
    const executor = createExecutorMock();
    executor.execute.mockResolvedValueOnce({
      data: {
        data: {
          status: 'connected',
          syncedCourses: 2,
          upsertedAssignments: 4,
          removedAssignments: 0,
          syncedAt: nowIso,
        },
        meta: { requestId: 'req-sync' },
      },
    });
    const controller = new SyncacademiaCanvasController(executor);

    const response = await controller.sync(STUDENT_USER);

    expect(executor.execute).toHaveBeenCalledWith({
      operationId: G1OperationId.SYNCACADEMIA_SINCRONIZAR_CANVAS,
      callerContext: G1CallerContext.PLATFORM_INTERNAL,
      user: STUDENT_USER,
      input: {},
    });
    expect(response.data.upsertedAssignments).toBe(4);
  });

  it('should map G1CatalogError to HttpException when upstream fails', async () => {
    const executor = createExecutorMock();
    executor.execute.mockRejectedValueOnce(
      new G1CatalogError(G1CatalogErrorCode.G1_UPSTREAM_UNAVAILABLE),
    );
    const controller = new SyncacademiaCanvasController(executor);

    await expect(controller.getStatus(STUDENT_USER)).rejects.toBeInstanceOf(HttpException);
  });
});
