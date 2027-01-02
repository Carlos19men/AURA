import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import {
  CanvasConnectionStatus,
  CanvasErrorDetail,
  CanvasInputLimits,
} from '../canvas.constants.js';
import { normalizeCanvasAssignments } from '../domain/canvas.policy.js';
import type {
  CanvasEnvelope,
  CanvasStatusData,
  CanvasSyncResultData,
  NormalizedCanvasAssignment,
} from '../domain/canvas.types.js';
import { CanvasTokenCryptoService } from '../infrastructure/crypto/canvas-token-crypto.service.js';
import { SyncacademiaProblemException } from '../presentation/errors/syncacademia-problem.exception.js';
import { ErrorCode } from '../syncacademia.constants.js';
import {
  CANVAS_CLIENT_PORT,
  CanvasClientError,
  CanvasClientErrorKind,
  type CanvasClientPort,
} from './ports/canvas-client.port.js';
import {
  CANVAS_REPOSITORY_PORT,
  type CanvasRepositoryPort,
} from './ports/canvas-repository.port.js';

/**
 * Application service managing per-user Canvas personal access token
 * connections and read-only synchronization of due assignments.
 */
@Injectable()
export class CanvasService {
  constructor(
    @Inject(CANVAS_REPOSITORY_PORT)
    private readonly repository: CanvasRepositoryPort,
    @Inject(CANVAS_CLIENT_PORT)
    private readonly canvasClient: CanvasClientPort,
    private readonly crypto: CanvasTokenCryptoService,
  ) {}

  /** Returns the current Canvas connection status without any token material. */
  async getStatus(
    ownerExternalId: string,
    requestId: string,
  ): Promise<CanvasEnvelope<CanvasStatusData>> {
    if (!this.crypto.isConfigured()) {
      return this.wrap(
        {
          status: CanvasConnectionStatus.UNAVAILABLE,
          canvasUserId: null,
          canvasUserName: null,
          lastSyncedAt: null,
          lastSyncError: null,
        },
        requestId,
      );
    }

    const connection = await this.repository.findConnectionByOwner(
      ownerExternalId,
    );
    if (!connection) {
      return this.wrap(
        {
          status: CanvasConnectionStatus.DISCONNECTED,
          canvasUserId: null,
          canvasUserName: null,
          lastSyncedAt: null,
          lastSyncError: null,
        },
        requestId,
      );
    }

    return this.wrap(
      {
        status: CanvasConnectionStatus.CONNECTED,
        canvasUserId: connection.canvasUserId,
        canvasUserName: connection.canvasUserName,
        lastSyncedAt: connection.lastSyncedAt
          ? connection.lastSyncedAt.toISOString()
          : null,
        lastSyncError: connection.lastSyncError,
      },
      requestId,
    );
  }

  /** Validates a personal access token against Canvas and stores it encrypted. */
  async connect(
    ownerExternalId: string,
    rawToken: string,
    requestId: string,
  ): Promise<CanvasEnvelope<CanvasStatusData>> {
    this.assertAvailable();

    const token = rawToken.trim();
    if (token.length < CanvasInputLimits.MIN_TOKEN_LENGTH) {
      throw new SyncacademiaProblemException({
        status: HttpStatus.BAD_REQUEST,
        code: ErrorCode.BAD_REQUEST,
        detail: CanvasErrorDetail.EMPTY_TOKEN,
      });
    }
    if (token.length > CanvasInputLimits.MAX_TOKEN_LENGTH) {
      throw new SyncacademiaProblemException({
        status: HttpStatus.BAD_REQUEST,
        code: ErrorCode.BAD_REQUEST,
        detail: CanvasErrorDetail.TOKEN_TOO_LONG,
      });
    }

    let profile;
    try {
      profile = await this.canvasClient.getSelf(token);
    } catch (error) {
      this.rethrowCanvasError(error);
    }

    const encryptedToken = this.crypto.encrypt(token);
    const saved = await this.repository.upsertConnection({
      ownerExternalId,
      encryptedToken,
      canvasUserId: String(profile.id),
      canvasUserName: profile.name?.trim() || null,
    });

    return this.wrap(
      {
        status: CanvasConnectionStatus.CONNECTED,
        canvasUserId: saved.canvasUserId,
        canvasUserName: saved.canvasUserName,
        lastSyncedAt: saved.lastSyncedAt
          ? saved.lastSyncedAt.toISOString()
          : null,
        lastSyncError: saved.lastSyncError,
      },
      requestId,
    );
  }

  /** Deletes the user's stored Canvas token and all imported assignments. */
  async disconnect(
    ownerExternalId: string,
    requestId: string,
  ): Promise<CanvasEnvelope<CanvasStatusData>> {
    await this.repository.deleteConnectionByOwner(ownerExternalId);
    const status = this.crypto.isConfigured()
      ? CanvasConnectionStatus.DISCONNECTED
      : CanvasConnectionStatus.UNAVAILABLE;

    return this.wrap(
      {
        status,
        canvasUserId: null,
        canvasUserName: null,
        lastSyncedAt: null,
        lastSyncError: null,
      },
      requestId,
    );
  }

  /**
   * Synchronizes active courses and due assignments from Canvas for the caller.
   * Preserves previously synced assignments if Canvas is unavailable or times out.
   */
  async sync(
    ownerExternalId: string,
    requestId: string,
  ): Promise<CanvasEnvelope<CanvasSyncResultData>> {
    this.assertAvailable();

    const connection = await this.repository.findConnectionByOwner(
      ownerExternalId,
    );
    if (!connection) {
      throw new SyncacademiaProblemException({
        status: HttpStatus.NOT_FOUND,
        code: ErrorCode.RESOURCE_NOT_FOUND,
        detail: CanvasErrorDetail.NOT_CONNECTED,
      });
    }

    let token: string;
    try {
      token = this.crypto.decrypt(connection.encryptedToken);
    } catch {
      await this.repository.recordSyncError(
        ownerExternalId,
        ErrorCode.DEPENDENCY_UNAVAILABLE,
      );
      throw new SyncacademiaProblemException({
        status: HttpStatus.SERVICE_UNAVAILABLE,
        code: ErrorCode.DEPENDENCY_UNAVAILABLE,
        detail: CanvasErrorDetail.DECRYPTION_FAILED,
      });
    }

    let courses;
    const normalized: NormalizedCanvasAssignment[] = [];
    try {
      courses = await this.canvasClient.getActiveCourses(token);
      for (const course of courses) {
        const rawAssignments = await this.canvasClient.getCourseAssignments(
          token,
          String(course.id),
        );
        normalized.push(...normalizeCanvasAssignments(course, rawAssignments));
      }
    } catch (error) {
      await this.repository.recordSyncError(
        ownerExternalId,
        ErrorCode.DEPENDENCY_UNAVAILABLE,
      );
      this.rethrowCanvasError(error);
    }

    const syncedAt = new Date();
    const result = await this.repository.syncAssignments({
      connectionId: connection.id,
      ownerExternalId,
      assignments: normalized,
      syncedAt,
    });

    return this.wrap(
      {
        status: CanvasConnectionStatus.CONNECTED,
        syncedCourses: courses.length,
        upsertedAssignments: result.upsertedCount,
        removedAssignments: result.removedCount,
        syncedAt: syncedAt.toISOString(),
      },
      requestId,
    );
  }

  private assertAvailable(): void {
    if (!this.crypto.isConfigured()) {
      throw new SyncacademiaProblemException({
        status: HttpStatus.SERVICE_UNAVAILABLE,
        code: ErrorCode.DEPENDENCY_UNAVAILABLE,
        detail: CanvasErrorDetail.UNAVAILABLE,
      });
    }
  }

  private rethrowCanvasError(error: unknown): never {
    if (error instanceof CanvasClientError) {
      if (error.kind === CanvasClientErrorKind.UNAUTHORIZED) {
        throw new SyncacademiaProblemException({
          status: HttpStatus.UNAUTHORIZED,
          code: ErrorCode.AUTHENTICATION_REQUIRED,
          detail: CanvasErrorDetail.INVALID_TOKEN,
        });
      }
      if (error.kind === CanvasClientErrorKind.TIMEOUT) {
        throw new SyncacademiaProblemException({
          status: HttpStatus.GATEWAY_TIMEOUT,
          code: ErrorCode.PROCESSING_DEADLINE_EXCEEDED,
          detail: CanvasErrorDetail.UPSTREAM_TIMEOUT,
        });
      }
      if (error.kind === CanvasClientErrorKind.UNSAFE_PAGINATION) {
        throw new SyncacademiaProblemException({
          status: HttpStatus.SERVICE_UNAVAILABLE,
          code: ErrorCode.DEPENDENCY_UNAVAILABLE,
          detail: CanvasErrorDetail.UNSAFE_PAGINATION_URL,
        });
      }
    }

    throw new SyncacademiaProblemException({
      status: HttpStatus.SERVICE_UNAVAILABLE,
      code: ErrorCode.DEPENDENCY_UNAVAILABLE,
      detail: CanvasErrorDetail.UPSTREAM_UNAVAILABLE,
    });
  }

  private wrap<T>(data: T, requestId: string): CanvasEnvelope<T> {
    return {
      data,
      meta: {
        requestId,
        generatedAt: new Date().toISOString(),
      },
    };
  }
}
