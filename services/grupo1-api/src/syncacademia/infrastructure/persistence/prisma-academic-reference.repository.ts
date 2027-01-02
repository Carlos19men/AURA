import { Injectable } from '@nestjs/common';
import {
  AcademicEvaluationState as PrismaEvaluationState,
  AcademicSourceType,
  Prisma,
} from '@prisma/client';
import { PrismaService } from '../../../prisma/prisma.service.js';
import { AcademicEventType } from '../../academic-event.constants.js';
import {
  AcademicReferenceWriteStatus,
  type AcademicReferenceRepositoryPort,
  type AcademicReferenceVersionRecord,
  type PersistedReferenceSourceInput,
  type UpsertAcademicDatePersistenceInput,
  type UpsertAcademicReferencePersistenceResult,
  type UpsertEvaluationPersistenceInput,
} from '../../application/ports/academic-reference-repository.port.js';
import type { ReferenceIdempotencyRecord } from '../../application/ports/resource-catalog-repository.port.js';
import { ReferenceSourceOrigin } from '../../academic-reference.constants.js';
import { AcademicEvaluationState } from '../../domain/syncacademia.enums.js';
import { NEW_REFERENCE_VERSION } from '../../resource-catalog.constants.js';
import { recordAcademicEvent } from './academic-event-outbox.writer.js';

const PRISMA_UNIQUE_VIOLATION_CODE = 'P2002';

const STATE_TO_PRISMA: Record<AcademicEvaluationState, PrismaEvaluationState> = {
  [AcademicEvaluationState.SCHEDULED]: PrismaEvaluationState.SCHEDULED,
  [AcademicEvaluationState.CANCELLED]: PrismaEvaluationState.CANCELLED,
};

type RowWriteResult =
  | { status: typeof AcademicReferenceWriteStatus.SAVED; id: string }
  | { status: typeof AcademicReferenceWriteStatus.CONFLICT }
  | { status: typeof AcademicReferenceWriteStatus.NOT_FOUND };

/** Prisma-backed repository owning SyncAcademia evaluation and academic date writes. */
@Injectable()
export class PrismaAcademicReferenceRepository
  implements AcademicReferenceRepositoryPort
{
  constructor(private readonly prisma: PrismaService) {}

  findEvaluationByReferenceId(
    referenceId: string,
  ): Promise<AcademicReferenceVersionRecord | null> {
    return this.prisma.academicEvaluation.findUnique({
      where: { externalId: referenceId },
      select: { id: true, version: true },
    });
  }

  findAcademicDateByReferenceId(
    referenceId: string,
  ): Promise<AcademicReferenceVersionRecord | null> {
    return this.prisma.academicDateReference.findUnique({
      where: { externalId: referenceId },
      select: { id: true, version: true },
    });
  }

  async findIdempotencyRecord(
    idempotencyKey: string,
  ): Promise<ReferenceIdempotencyRecord | null> {
    const row = await this.prisma.referenceIdempotencyKey.findUnique({
      where: { idempotencyKey },
    });
    if (!row || row.expiresAt.getTime() <= Date.now()) {
      return null;
    }

    return {
      idempotencyKey: row.idempotencyKey,
      referenceId: row.referenceId,
      actorId: row.actorId,
      requestHash: row.requestHash,
      responseVersion: row.responseVersion,
      responseUpdatedAt: row.responseUpdatedAt,
      expiresAt: row.expiresAt,
    };
  }

  async upsertEvaluationReference(
    input: UpsertEvaluationPersistenceInput,
  ): Promise<UpsertAcademicReferencePersistenceResult> {
    try {
      return await this.prisma.$transaction(async (tx) => {
        const written = await this.writeEvaluationRow(tx, input);
        if (written.status !== AcademicReferenceWriteStatus.SAVED) {
          return written;
        }

        const sourceId = await this.createSource(
          tx,
          ReferenceSourceOrigin.EVALUATION,
          input,
        );
        const { updatedAt } = await tx.academicEvaluation.update({
          where: { id: written.id },
          data: { sourceId },
          select: { updatedAt: true },
        });
        await this.saveIdempotencyKey(tx, input, updatedAt);
        await recordAcademicEvent(tx, {
          eventType: AcademicEventType.EVALUATION_UPDATED,
          resourceId: input.referenceId,
          resourceVersion: input.nextVersion,
          correlationId: input.correlationId,
          ownerExternalId: null,
          operationId: null,
          occurredAt: updatedAt,
        });

        return {
          status: AcademicReferenceWriteStatus.SAVED,
          version: input.nextVersion,
          updatedAt,
        };
      });
    } catch (error) {
      if (this.isUniqueConstraintError(error)) {
        return { status: AcademicReferenceWriteStatus.CONFLICT };
      }
      throw error;
    }
  }

  async upsertAcademicDateReference(
    input: UpsertAcademicDatePersistenceInput,
  ): Promise<UpsertAcademicReferencePersistenceResult> {
    try {
      return await this.prisma.$transaction(async (tx) => {
        const written = await this.writeAcademicDateRow(tx, input);
        if (written.status !== AcademicReferenceWriteStatus.SAVED) {
          return written;
        }

        const sourceId = await this.createSource(
          tx,
          ReferenceSourceOrigin.ACADEMIC_DATE,
          input,
        );
        const { updatedAt } = await tx.academicDateReference.update({
          where: { id: written.id },
          data: { sourceId },
          select: { updatedAt: true },
        });
        await this.saveIdempotencyKey(tx, input, updatedAt);
        await recordAcademicEvent(tx, {
          eventType: AcademicEventType.CALENDAR_UPDATED,
          resourceId: input.referenceId,
          resourceVersion: input.nextVersion,
          correlationId: input.correlationId,
          ownerExternalId: null,
          operationId: null,
          occurredAt: updatedAt,
        });

        return {
          status: AcademicReferenceWriteStatus.SAVED,
          version: input.nextVersion,
          updatedAt,
        };
      });
    } catch (error) {
      if (this.isUniqueConstraintError(error)) {
        return { status: AcademicReferenceWriteStatus.CONFLICT };
      }
      throw error;
    }
  }

  private async writeEvaluationRow(
    tx: Prisma.TransactionClient,
    input: UpsertEvaluationPersistenceInput,
  ): Promise<RowWriteResult> {
    const data = {
      subjectId: input.subjectId,
      courseOfferingId: input.courseOfferingId,
      periodId: input.periodId,
      title: input.title,
      dueAt: input.dueAt,
      kind: input.kind,
      weightPercent: input.weightPercent,
      state: STATE_TO_PRISMA[input.state],
      version: input.nextVersion,
      ...this.toSourceColumns(input),
    };

    if (input.expectedVersion === NEW_REFERENCE_VERSION) {
      const created = await tx.academicEvaluation.create({
        data: { externalId: input.referenceId, ...data },
        select: { id: true },
      });
      return { status: AcademicReferenceWriteStatus.SAVED, id: created.id };
    }

    const existing = await tx.academicEvaluation.findUnique({
      where: { externalId: input.referenceId },
      select: { id: true },
    });
    if (!existing) {
      return { status: AcademicReferenceWriteStatus.NOT_FOUND };
    }

    const updated = await tx.academicEvaluation.updateMany({
      where: { id: existing.id, version: input.expectedVersion },
      data,
    });
    return updated.count === 0
      ? { status: AcademicReferenceWriteStatus.CONFLICT }
      : { status: AcademicReferenceWriteStatus.SAVED, id: existing.id };
  }

  private async writeAcademicDateRow(
    tx: Prisma.TransactionClient,
    input: UpsertAcademicDatePersistenceInput,
  ): Promise<RowWriteResult> {
    const data = {
      title: input.title,
      startAt: input.startAt,
      endAt: input.endAt,
      campus: input.campus,
      nonTeaching: input.nonTeaching,
      version: input.nextVersion,
      ...this.toSourceColumns(input),
    };

    if (input.expectedVersion === NEW_REFERENCE_VERSION) {
      const created = await tx.academicDateReference.create({
        data: { externalId: input.referenceId, ...data },
        select: { id: true },
      });
      return { status: AcademicReferenceWriteStatus.SAVED, id: created.id };
    }

    const existing = await tx.academicDateReference.findUnique({
      where: { externalId: input.referenceId },
      select: { id: true },
    });
    if (!existing) {
      return { status: AcademicReferenceWriteStatus.NOT_FOUND };
    }

    const updated = await tx.academicDateReference.updateMany({
      where: { id: existing.id, version: input.expectedVersion },
      data,
    });
    return updated.count === 0
      ? { status: AcademicReferenceWriteStatus.CONFLICT }
      : { status: AcademicReferenceWriteStatus.SAVED, id: existing.id };
  }

  private toSourceColumns(input: PersistedReferenceSourceInput) {
    return {
      sourceExternalId: input.sourceExternalId,
      sourceTitle: input.sourceTitle,
      sourceDocumentId: input.sourceDocumentId,
      sourceVersion: input.sourceVersion,
      validationScope: input.validationScope,
      reviewedAt: input.reviewedAt,
      reviewedBy: input.reviewedBy,
      validFrom: this.toSqlDate(input.validFrom),
      validUntil: input.validUntil ? this.toSqlDate(input.validUntil) : null,
    };
  }

  private async createSource(
    tx: Prisma.TransactionClient,
    origin: string,
    input: PersistedReferenceSourceInput & { nextVersion: number },
  ): Promise<string> {
    const source = await tx.academicSource.create({
      data: {
        sourceType: AcademicSourceType.MANUAL,
        documentId: input.sourceDocumentId,
        uploadedBy: input.reviewedBy,
        metadata: {
          origin,
          sourceId: input.sourceExternalId,
          title: input.sourceTitle,
          validationScope: input.validationScope,
          sourceVersion: input.sourceVersion,
          version: input.nextVersion,
        },
      },
      select: { id: true },
    });
    return source.id;
  }

  private async saveIdempotencyKey(
    tx: Prisma.TransactionClient,
    input: {
      idempotencyKey: string;
      referenceId: string;
      reviewedBy: string;
      requestHash: string;
      nextVersion: number;
      idempotencyExpiresAt: Date;
    },
    updatedAt: Date,
  ): Promise<void> {
    const { idempotencyKey } = input;
    await tx.referenceIdempotencyKey.deleteMany({
      where: { idempotencyKey, expiresAt: { lte: new Date() } },
    });
    await tx.referenceIdempotencyKey.create({
      data: {
        idempotencyKey,
        referenceId: input.referenceId,
        actorId: input.reviewedBy,
        requestHash: input.requestHash,
        responseVersion: input.nextVersion,
        responseUpdatedAt: updatedAt,
        expiresAt: input.idempotencyExpiresAt,
      },
    });
  }

  private toSqlDate(isoDate: string): Date {
    return new Date(`${isoDate}T00:00:00.000Z`);
  }

  private isUniqueConstraintError(error: unknown): boolean {
    return (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      error.code === PRISMA_UNIQUE_VIOLATION_CODE
    );
  }
}
