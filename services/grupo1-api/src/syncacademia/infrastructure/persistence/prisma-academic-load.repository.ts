import { Injectable } from '@nestjs/common';
import {
  AcademicClassModality,
  AcademicImportOperationStatus,
  AcademicImportOperationType,
  AcademicLoadStatus,
  Prisma,
} from '@prisma/client';
import { PrismaService } from '../../../prisma/prisma.service.js';
import { AcademicEventType } from '../../academic-event.constants.js';
import {
  AcademicLoadWriteStatus,
  type AcademicLoadRepositoryPort,
  type ConfirmAcademicLoadInput,
  type ConfirmAcademicLoadResult,
  type ConfirmationIdempotencyRecord,
  type ScheduleImportReviewRecord,
} from '../../application/ports/academic-load-repository.port.js';
import { ScheduleClassModality } from '../../domain/syncacademia.enums.js';
import { ACADEMIC_LOAD_RESULT_KIND } from '../../schedule-confirmation.constants.js';
import { ImportProgress } from '../../syncacademia.constants.js';
import { recordAcademicEvent } from './academic-event-outbox.writer.js';

const PRISMA_UNIQUE_VIOLATION_CODE = 'P2002';

const MODALITY_TO_PRISMA: Record<ScheduleClassModality, AcademicClassModality> = {
  [ScheduleClassModality.IN_PERSON]: AcademicClassModality.IN_PERSON,
  [ScheduleClassModality.ONLINE]: AcademicClassModality.ONLINE,
  [ScheduleClassModality.HYBRID]: AcademicClassModality.HYBRID,
  [ScheduleClassModality.UNKNOWN]: AcademicClassModality.UNKNOWN,
};

const IMPORT_REVIEW_INCLUDE = {
  owner: {
    select: {
      externalId: true,
    },
  },
  period: {
    select: {
      externalId: true,
      startsAt: true,
      endsAt: true,
      status: true,
    },
  },
  source: {
    select: {
      documentId: true,
    },
  },
  academicLoad: {
    select: {
      version: true,
    },
  },
} as const;

/** Prisma-backed repository owning versioned AcademicLoad persistence. */
@Injectable()
export class PrismaAcademicLoadRepository implements AcademicLoadRepositoryPort {
  constructor(private readonly prisma: PrismaService) {}

  async findScheduleImportById(
    importId: string,
  ): Promise<ScheduleImportReviewRecord | null> {
    const operation = await this.prisma.importOperation.findFirst({
      where: {
        id: importId,
        operationType: AcademicImportOperationType.SCHEDULE_IMPORT,
      },
      include: IMPORT_REVIEW_INCLUDE,
    });

    if (!operation) {
      return null;
    }

    return {
      id: operation.id,
      status: operation.status,
      ownerId: operation.ownerId,
      ownerExternalId: operation.owner?.externalId ?? null,
      periodId: operation.periodId,
      periodExternalId: operation.period?.externalId ?? null,
      periodStartsAt: operation.period?.startsAt ?? null,
      periodEndsAt: operation.period?.endsAt ?? null,
      periodStatus: operation.period?.status ?? null,
      sourceId: operation.sourceId,
      sourceDocumentId: operation.source.documentId,
      metadata: this.toRecord(operation.metadata),
      createdAt: operation.createdAt,
      completedAt: operation.completedAt,
      confirmedLoadVersion: operation.academicLoad?.version ?? null,
    };
  }

  async findCurrentPeriodLoadVersion(
    ownerId: string,
    periodId: string,
  ): Promise<number> {
    const latest = await this.prisma.academicLoad.findFirst({
      where: { ownerId, periodId },
      orderBy: { version: 'desc' },
      select: { version: true },
    });
    return latest?.version ?? 0;
  }

  async findConfirmationIdempotencyRecord(
    idempotencyKey: string,
  ): Promise<ConfirmationIdempotencyRecord | null> {
    const row = await this.prisma.scheduleConfirmationIdempotencyKey.findUnique({
      where: { idempotencyKey },
    });
    if (!row || row.expiresAt.getTime() <= Date.now()) {
      return null;
    }

    return {
      idempotencyKey: row.idempotencyKey,
      importOperationId: row.importOperationId,
      actorId: row.actorId,
      requestHash: row.requestHash,
      loadId: row.loadId,
      periodExternalId: row.periodExternalId,
      responseVersion: row.responseVersion,
      responseConfirmedAt: row.responseConfirmedAt,
      replacedPreviousVersion: row.replacedPreviousVersion,
      expiresAt: row.expiresAt,
    };
  }

  async confirmAcademicLoad(
    input: ConfirmAcademicLoadInput,
  ): Promise<ConfirmAcademicLoadResult> {
    try {
      return await this.prisma.$transaction(async (tx) => {
        const operation = await tx.importOperation.findUnique({
          where: { id: input.importOperationId },
          select: {
            id: true,
            status: true,
            metadata: true,
          },
        });
        if (
          !operation ||
          operation.status !== AcademicImportOperationStatus.NEEDS_INPUT
        ) {
          return { status: AcademicLoadWriteStatus.INVALID_OPERATION_STATE };
        }

        const latest = await tx.academicLoad.findFirst({
          where: { ownerId: input.ownerId, periodId: input.periodId },
          orderBy: { version: 'desc' },
          select: { id: true, version: true, status: true },
        });
        const currentVersion = latest?.version ?? 0;
        if (input.expectedVersion !== currentVersion + 1) {
          return { status: AcademicLoadWriteStatus.VERSION_CONFLICT };
        }

        const created = await tx.academicLoad.create({
          data: {
            ownerId: input.ownerId,
            periodId: input.periodId,
            sourceId: input.sourceId,
            importOperationId: input.importOperationId,
            version: input.expectedVersion,
            status: AcademicLoadStatus.ACTIVE,
            confirmedAt: input.confirmedAt,
          },
          select: { id: true, version: true, confirmedAt: true },
        });

        let replacedPreviousVersion: number | null = null;
        if (latest) {
          const superseded = await tx.academicLoad.updateMany({
            where: {
              ownerId: input.ownerId,
              periodId: input.periodId,
              status: AcademicLoadStatus.ACTIVE,
              id: { not: created.id },
            },
            data: {
              status: AcademicLoadStatus.SUPERSEDED,
              supersededAt: input.confirmedAt,
              supersededByLoadId: created.id,
            },
          });
          if (superseded.count > 0) {
            replacedPreviousVersion = latest.version;
          }
        }

        await tx.academicLoadClass.createMany({
          data: input.classes.map((entry, index) => ({
            loadId: created.id,
            ordinal: index,
            subjectId: entry.subjectId,
            courseOfferingId: entry.courseOfferingId,
            title: entry.title,
            dayOfWeek: entry.dayOfWeek,
            startLocalTime: entry.startLocalTime,
            endLocalTime: entry.endLocalTime,
            timeZone: entry.timeZone,
            startsOn: this.toSqlDate(entry.startsOn),
            endsOn: this.toSqlDate(entry.endsOn),
            room: entry.room,
            teacher: entry.teacher,
            modality: MODALITY_TO_PRISMA[entry.modality],
          })),
        });

        const baseMetadata = this.toRecord(operation.metadata) ?? {};
        const nextMetadata = this.toInputJson({
          ...baseMetadata,
          confirmed: true,
          progress: ImportProgress.COMPLETED,
          resultRefs: [
            {
              kind: ACADEMIC_LOAD_RESULT_KIND,
              id: created.id,
              version: created.version,
            },
          ],
        });

        await tx.importOperation.update({
          where: { id: input.importOperationId },
          data: {
            status: AcademicImportOperationStatus.SUCCEEDED,
            completedAt: input.confirmedAt,
            errorCode: null,
            errorMessage: null,
            metadata: nextMetadata,
          },
        });

        await this.saveIdempotencyKey(tx, input, {
          loadId: created.id,
          replacedPreviousVersion,
        });

        await recordAcademicEvent(tx, {
          eventType: AcademicEventType.LOAD_UPDATED,
          resourceId: created.id,
          resourceVersion: created.version,
          correlationId: input.correlationId,
          ownerExternalId: input.actorId,
          operationId: input.importOperationId,
          occurredAt: created.confirmedAt,
        });

        return {
          status: AcademicLoadWriteStatus.SAVED,
          loadId: created.id,
          periodId: input.periodExternalId,
          version: created.version,
          confirmedAt: created.confirmedAt,
          replacedPreviousVersion,
        };
      });
    } catch (error) {
      if (this.isUniqueConstraintError(error)) {
        return this.classifyUniqueConflict(error);
      }
      throw error;
    }
  }

  private async saveIdempotencyKey(
    tx: Prisma.TransactionClient,
    input: ConfirmAcademicLoadInput,
    result: { loadId: string; replacedPreviousVersion: number | null },
  ): Promise<void> {
    await tx.scheduleConfirmationIdempotencyKey.deleteMany({
      where: {
        idempotencyKey: input.idempotencyKey,
        expiresAt: { lte: new Date() },
      },
    });
    await tx.scheduleConfirmationIdempotencyKey.create({
      data: {
        idempotencyKey: input.idempotencyKey,
        importOperationId: input.importOperationId,
        actorId: input.actorId,
        requestHash: input.requestHash,
        loadId: result.loadId,
        periodExternalId: input.periodExternalId,
        responseVersion: input.expectedVersion,
        responseConfirmedAt: input.confirmedAt,
        replacedPreviousVersion: result.replacedPreviousVersion,
        expiresAt: input.idempotencyExpiresAt,
      },
    });
  }

  private classifyUniqueConflict(
    error: Prisma.PrismaClientKnownRequestError,
  ): ConfirmAcademicLoadResult {
    const rawTarget = error.meta?.target;
    const targets = Array.isArray(rawTarget)
      ? rawTarget.map(String)
      : typeof rawTarget === 'string'
        ? [rawTarget]
        : [];
    if (targets.some((field) => field.includes('idempotency_key'))) {
      return { status: AcademicLoadWriteStatus.IDEMPOTENCY_CONFLICT };
    }
    return { status: AcademicLoadWriteStatus.VERSION_CONFLICT };
  }

  private isUniqueConstraintError(
    error: unknown,
  ): error is Prisma.PrismaClientKnownRequestError {
    return (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === PRISMA_UNIQUE_VIOLATION_CODE
    );
  }

  private toSqlDate(isoDate: string): Date {
    return new Date(`${isoDate}T00:00:00.000Z`);
  }

  private toRecord(value: unknown): Record<string, unknown> | null {
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
      return null;
    }
    return value as Record<string, unknown>;
  }

  private toInputJson(value: Record<string, unknown>): Prisma.InputJsonValue {
    return JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
  }
}
