import { Injectable } from '@nestjs/common';
import {
  AcademicLoadStatus,
  AcademicPeriodStatus,
} from '@prisma/client';
import { PrismaService } from '../../../prisma/prisma.service.js';
import type {
  GoogleCalendarRepositoryPort,
  RecordGoogleCalendarSyncInput,
  UpsertGoogleCalendarConnectionInput,
} from '../../application/ports/google-calendar-repository.port.js';
import type {
  NonTeachingDateRange,
  PersistedGoogleCalendarConnection,
  SyncableAcademicClass,
  SyncableCanvasDeadline,
  SyncablePlanEvaluation,
} from '../../domain/google-calendar.types.js';

/**
 * Prisma-backed repository for Google Calendar connections and read-only
 * queries of active confirmed classes, Canvas deadlines, and non-teaching dates.
 */
@Injectable()
export class PrismaGoogleCalendarRepository
  implements GoogleCalendarRepositoryPort
{
  constructor(private readonly prisma: PrismaService) {}

  async findConnectionByOwner(
    ownerExternalId: string,
  ): Promise<PersistedGoogleCalendarConnection | null> {
    return this.prisma.googleCalendarConnection.findUnique({
      where: { ownerExternalId },
    });
  }

  async upsertConnection(
    input: UpsertGoogleCalendarConnectionInput,
  ): Promise<PersistedGoogleCalendarConnection> {
    return this.prisma.googleCalendarConnection.upsert({
      where: { ownerExternalId: input.ownerExternalId },
      create: {
        ownerExternalId: input.ownerExternalId,
        encryptedRefreshToken: input.encryptedRefreshToken,
        needsReconnection: false,
        lastSyncError: null,
      },
      update: {
        encryptedRefreshToken: input.encryptedRefreshToken,
        needsReconnection: false,
        lastSyncError: null,
      },
    });
  }

  async deleteConnectionByOwner(ownerExternalId: string): Promise<boolean> {
    const result = await this.prisma.googleCalendarConnection.deleteMany({
      where: { ownerExternalId },
    });
    return result.count > 0;
  }

  async markNeedsReconnection(
    ownerExternalId: string,
    errorCode: string,
  ): Promise<void> {
    await this.prisma.googleCalendarConnection.updateMany({
      where: { ownerExternalId },
      data: {
        needsReconnection: true,
        lastSyncError: errorCode,
      },
    });
  }

  async recordSyncError(
    ownerExternalId: string,
    errorCode: string,
  ): Promise<void> {
    await this.prisma.googleCalendarConnection.updateMany({
      where: { ownerExternalId },
      data: { lastSyncError: errorCode },
    });
  }

  async recordSyncSuccess(input: RecordGoogleCalendarSyncInput): Promise<void> {
    await this.prisma.googleCalendarConnection.update({
      where: { ownerExternalId: input.ownerExternalId },
      data: {
        calendarId: input.calendarId,
        syncedEventIds: input.syncedEventIds,
        lastSyncedAt: input.syncedAt,
        lastSyncError: null,
        needsReconnection: false,
      },
    });
  }

  async findActiveConfirmedClasses(
    ownerExternalId: string,
  ): Promise<SyncableAcademicClass[]> {
    const load = await this.prisma.academicLoad.findFirst({
      where: {
        owner: { externalId: ownerExternalId },
        status: AcademicLoadStatus.ACTIVE,
        period: { status: AcademicPeriodStatus.ACTIVE },
      },
      orderBy: { version: 'desc' },
      select: {
        period: { select: { endsAt: true } },
        classes: {
          orderBy: { ordinal: 'asc' },
          select: {
            id: true,
            title: true,
            dayOfWeek: true,
            startLocalTime: true,
            endLocalTime: true,
            timeZone: true,
            startsOn: true,
            endsOn: true,
            room: true,
            teacher: true,
          },
        },
      },
    });

    if (!load) {
      return [];
    }

    return load.classes.map((cls) => ({
      ...cls,
      periodEndsAt: load.period.endsAt,
    }));
  }

  async findCanvasDeadlines(
    ownerExternalId: string,
  ): Promise<SyncableCanvasDeadline[]> {
    return this.prisma.canvasAssignment.findMany({
      where: {
        ownerExternalId,
        published: true,
      },
      orderBy: { dueAt: 'asc' },
      select: {
        canvasCourseId: true,
        canvasAssignmentId: true,
        canvasCourseName: true,
        title: true,
        dueAt: true,
        htmlUrl: true,
      },
    });
  }

  async findPlanEvaluations(
    ownerExternalId: string,
  ): Promise<SyncablePlanEvaluation[]> {
    const items = await this.prisma.evaluationPlanItem.findMany({
      where: {
        plan: { ownerExternalId },
      },
      orderBy: [{ date: 'asc' }, { ordinal: 'asc' }],
      select: {
        id: true,
        title: true,
        date: true,
        time: true,
        weight: true,
        plan: {
          select: { courseName: true },
        },
      },
    });

    return items.map((item) => ({
      evaluationId: item.id,
      courseName: item.plan.courseName,
      title: item.title,
      date: item.date,
      time: item.time,
      weight: item.weight,
    }));
  }

  async findNonTeachingDates(): Promise<NonTeachingDateRange[]> {
    return this.prisma.academicDateReference.findMany({
      where: { nonTeaching: true },
      select: {
        startAt: true,
        endAt: true,
      },
    });
  }
}
