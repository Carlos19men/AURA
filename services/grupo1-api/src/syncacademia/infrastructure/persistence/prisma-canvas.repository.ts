import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../prisma/prisma.service.js';
import type {
  CanvasRepositoryPort,
  SyncCanvasAssignmentsInput,
  SyncCanvasAssignmentsResult,
  UpsertCanvasConnectionInput,
} from '../../application/ports/canvas-repository.port.js';
import type {
  PersistedCanvasAssignment,
  PersistedCanvasConnection,
} from '../../domain/canvas.types.js';

/**
 * Prisma-backed repository managing per-user Canvas connections and synced
 * assignments. Never touches the shared AcademicEvaluation table.
 */
@Injectable()
export class PrismaCanvasRepository implements CanvasRepositoryPort {
  constructor(private readonly prisma: PrismaService) {}

  async findConnectionByOwner(
    ownerExternalId: string,
  ): Promise<PersistedCanvasConnection | null> {
    return this.prisma.canvasConnection.findUnique({
      where: { ownerExternalId },
    });
  }

  async upsertConnection(
    input: UpsertCanvasConnectionInput,
  ): Promise<PersistedCanvasConnection> {
    return this.prisma.canvasConnection.upsert({
      where: { ownerExternalId: input.ownerExternalId },
      create: {
        ownerExternalId: input.ownerExternalId,
        encryptedToken: input.encryptedToken,
        canvasUserId: input.canvasUserId,
        canvasUserName: input.canvasUserName,
        lastSyncError: null,
      },
      update: {
        encryptedToken: input.encryptedToken,
        canvasUserId: input.canvasUserId,
        canvasUserName: input.canvasUserName,
        lastSyncError: null,
      },
    });
  }

  async deleteConnectionByOwner(ownerExternalId: string): Promise<boolean> {
    const result = await this.prisma.canvasConnection.deleteMany({
      where: { ownerExternalId },
    });
    return result.count > 0;
  }

  async recordSyncError(
    ownerExternalId: string,
    errorCode: string,
  ): Promise<void> {
    await this.prisma.canvasConnection.updateMany({
      where: { ownerExternalId },
      data: { lastSyncError: errorCode },
    });
  }

  async syncAssignments(
    input: SyncCanvasAssignmentsInput,
  ): Promise<SyncCanvasAssignmentsResult> {
    return this.prisma.$transaction(async (tx) => {
      const incomingKeys = new Set<string>();

      for (const item of input.assignments) {
        incomingKeys.add(`${item.canvasCourseId}:${item.canvasAssignmentId}`);
        await tx.canvasAssignment.upsert({
          where: {
            ownerExternalId_canvasCourseId_canvasAssignmentId: {
              ownerExternalId: input.ownerExternalId,
              canvasCourseId: item.canvasCourseId,
              canvasAssignmentId: item.canvasAssignmentId,
            },
          },
          create: {
            connectionId: input.connectionId,
            ownerExternalId: input.ownerExternalId,
            canvasCourseId: item.canvasCourseId,
            canvasCourseName: item.canvasCourseName,
            canvasAssignmentId: item.canvasAssignmentId,
            title: item.title,
            dueAt: item.dueAt,
            pointsPossible: item.pointsPossible,
            htmlUrl: item.htmlUrl,
            submissionTypes: item.submissionTypes,
            published: item.published,
            syncedAt: input.syncedAt,
          },
          update: {
            canvasCourseName: item.canvasCourseName,
            title: item.title,
            dueAt: item.dueAt,
            pointsPossible: item.pointsPossible,
            htmlUrl: item.htmlUrl,
            submissionTypes: item.submissionTypes,
            published: item.published,
            syncedAt: input.syncedAt,
          },
        });
      }

      const existing = await tx.canvasAssignment.findMany({
        where: { ownerExternalId: input.ownerExternalId },
        select: {
          id: true,
          canvasCourseId: true,
          canvasAssignmentId: true,
        },
      });

      const idsToDelete = existing
        .filter(
          (row) =>
            !incomingKeys.has(`${row.canvasCourseId}:${row.canvasAssignmentId}`),
        )
        .map((row) => row.id);

      let removedCount = 0;
      if (idsToDelete.length > 0) {
        const deleted = await tx.canvasAssignment.deleteMany({
          where: {
            id: { in: idsToDelete },
            ownerExternalId: input.ownerExternalId,
          },
        });
        removedCount = deleted.count;
      }

      await tx.canvasConnection.update({
        where: { id: input.connectionId },
        data: {
          lastSyncedAt: input.syncedAt,
          lastSyncError: null,
        },
      });

      return {
        upsertedCount: input.assignments.length,
        removedCount,
      };
    });
  }

  async findAssignmentsInInterval(
    ownerExternalId: string,
    from: Date,
    to: Date,
  ): Promise<PersistedCanvasAssignment[]> {
    return this.prisma.canvasAssignment.findMany({
      where: {
        ownerExternalId,
        published: true,
        dueAt: {
          gte: from,
          lt: to,
        },
      },
      orderBy: { dueAt: 'asc' },
    });
  }
}
