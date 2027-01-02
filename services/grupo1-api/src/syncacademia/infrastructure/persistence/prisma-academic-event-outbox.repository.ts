import { Injectable } from '@nestjs/common';
import { AcademicEventOutboxStatus } from '@prisma/client';
import { PrismaService } from '../../../prisma/prisma.service.js';
import { AcademicEventFailureCode } from '../../academic-event.constants.js';
import type {
  AcademicEventOutboxPort,
  ClaimAcademicEventInput,
  PendingAcademicEvent,
  ScheduleEventRetryInput,
} from '../../application/ports/academic-event-outbox.port.js';

/** Prisma-backed outbox holding committed academic events until delivery. */
@Injectable()
export class PrismaAcademicEventOutboxRepository
  implements AcademicEventOutboxPort
{
  constructor(private readonly prisma: PrismaService) {}

  findDueEvents(now: Date, limit: number): Promise<PendingAcademicEvent[]> {
    return this.prisma.academicEventOutbox.findMany({
      where: {
        status: AcademicEventOutboxStatus.PENDING,
        nextAttemptAt: { lte: now },
      },
      orderBy: { sequence: 'asc' },
      take: limit,
      select: {
        id: true,
        attempts: true,
        eventId: true,
        eventType: true,
        resourceId: true,
        resourceVersion: true,
        correlationId: true,
        ownerExternalId: true,
        operationId: true,
        occurredAt: true,
      },
    });
  }

  async claimEvent(input: ClaimAcademicEventInput): Promise<boolean> {
    // The attempt counter acts as an optimistic lock between instances.
    const claimed = await this.prisma.academicEventOutbox.updateMany({
      where: {
        id: input.id,
        status: AcademicEventOutboxStatus.PENDING,
        attempts: input.attempts,
      },
      data: {
        attempts: { increment: 1 },
        nextAttemptAt: input.leaseUntil,
      },
    });
    return claimed.count === 1;
  }

  async markPublished(id: string, publishedAt: Date): Promise<void> {
    await this.prisma.academicEventOutbox.updateMany({
      where: { id },
      data: {
        status: AcademicEventOutboxStatus.PUBLISHED,
        publishedAt,
        failureCode: null,
      },
    });
  }

  async scheduleRetry(input: ScheduleEventRetryInput): Promise<void> {
    await this.prisma.academicEventOutbox.updateMany({
      where: { id: input.id, status: AcademicEventOutboxStatus.PENDING },
      data: {
        nextAttemptAt: input.nextAttemptAt,
        failureCode: input.failureCode,
      },
    });
  }

  async markFailed(
    id: string,
    failureCode: AcademicEventFailureCode,
  ): Promise<void> {
    await this.prisma.academicEventOutbox.updateMany({
      where: { id, status: AcademicEventOutboxStatus.PENDING },
      data: { status: AcademicEventOutboxStatus.FAILED, failureCode },
    });
  }

  async expirePendingEvents(createdBefore: Date): Promise<number> {
    const expired = await this.prisma.academicEventOutbox.updateMany({
      where: {
        status: AcademicEventOutboxStatus.PENDING,
        createdAt: { lt: createdBefore },
      },
      data: {
        status: AcademicEventOutboxStatus.FAILED,
        failureCode: AcademicEventFailureCode.DELIVERY_WINDOW_EXPIRED,
      },
    });
    return expired.count;
  }

  async deleteEventsCreatedBefore(createdBefore: Date): Promise<number> {
    const deleted = await this.prisma.academicEventOutbox.deleteMany({
      where: { createdAt: { lt: createdBefore } },
    });
    return deleted.count;
  }
}
