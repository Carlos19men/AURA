import { Injectable } from '@nestjs/common';
import {
  AcademicImportOperationStatus,
  AcademicImportOperationType,
  AcademicSourceType,
  type Prisma,
} from '@prisma/client';
import { UUID_V1_TO_V5_PATTERN } from '../../../common/constants/http.constants.js';
import { PrismaService } from '../../../prisma/prisma.service.js';
import type {
  AcademicPeriodRecord,
  CreatedImportOperationRecord,
  CreateQueuedScheduleImportInput,
  IdempotentImportOperationRecord,
  ScheduleImportRepositoryPort,
} from '../../application/ports/schedule-import-repository.port.js';

/**
 * Prisma-backed implementation of the SyncAcademia schedule import repository.
 */
@Injectable()
export class PrismaScheduleImportRepository
  implements ScheduleImportRepositoryPort
{
  constructor(private readonly prisma: PrismaService) {}

  async findAcademicPeriodByIdentifier(
    identifier: string,
  ): Promise<AcademicPeriodRecord | null> {
    const idFilter = UUID_V1_TO_V5_PATTERN.test(identifier)
      ? [{ id: identifier }]
      : [];

    const period = await this.prisma.academicPeriod.findFirst({
      where: {
        OR: [{ externalId: identifier }, { name: identifier }, ...idFilter],
      },
      select: {
        id: true,
        externalId: true,
        name: true,
        status: true,
      },
    });

    return period;
  }

  async findImportOperationByIdempotencyKey(
    idempotencyKey: string,
  ): Promise<IdempotentImportOperationRecord | null> {
    const existing = await this.prisma.importOperation.findUnique({
      where: { idempotencyKey },
      include: {
        source: {
          select: {
            documentId: true,
          },
        },
        owner: {
          select: {
            externalId: true,
          },
        },
      },
    });

    if (!existing) {
      return null;
    }

    return {
      id: existing.id,
      status: existing.status,
      periodId: existing.periodId,
      purpose: existing.purpose,
      declaredFormat: existing.declaredFormat,
      ownerExternalId: existing.owner?.externalId ?? null,
      documentId: existing.source.documentId,
    };
  }

  async createQueuedScheduleImport(
    input: CreateQueuedScheduleImportInput,
  ): Promise<CreatedImportOperationRecord> {
    const sourceMetadata = this.toInputJson(input.sourceMetadata);
    const operationMetadata = this.toInputJson(input.operationMetadata);

    return this.prisma.$transaction(async (tx) => {
      const owner = await tx.academicOwner.upsert({
        where: { externalId: input.actorId },
        update: input.actorDisplayName
          ? { displayName: input.actorDisplayName }
          : {},
        create: {
          externalId: input.actorId,
          displayName: input.actorDisplayName ?? null,
        },
      });

      const source = await tx.academicSource.create({
        data: {
          sourceType: AcademicSourceType.PDF,
          documentId: input.documentId,
          uploadedBy: input.actorId,
          checksum: input.checksumSha256,
          metadata: sourceMetadata,
        },
      });

      const operation = await tx.importOperation.create({
        data: {
          sourceId: source.id,
          ownerId: owner.id,
          periodId: input.periodId,
          operationType: AcademicImportOperationType.SCHEDULE_IMPORT,
          status: AcademicImportOperationStatus.QUEUED,
          purpose: input.purpose,
          declaredFormat: input.declaredFormat,
          idempotencyKey: input.idempotencyKey ?? null,
          requestId: input.requestId,
          metadata: operationMetadata,
        },
        select: {
          id: true,
          status: true,
        },
      });

      return operation;
    });
  }

  private toInputJson(value: Record<string, unknown>): Prisma.InputJsonValue {
    return JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
  }
}
