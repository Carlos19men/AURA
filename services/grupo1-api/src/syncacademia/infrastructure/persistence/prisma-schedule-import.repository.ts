import { Injectable } from '@nestjs/common';
import {
  AcademicImportOperationStatus,
  AcademicImportOperationType,
  AcademicSourceType,
  type Prisma,
} from '@prisma/client';
import {
  UUID_V1_TO_V5_PATTERN,
} from '../../../common/constants/http.constants.js';
import { PrismaService } from '../../../prisma/prisma.service.js';
import type {
  AcademicPeriodRecord,
  CompleteImportOperationInput,
  CreatedImportOperationRecord,
  CreateQueuedScheduleImportInput,
  IdempotentImportOperationRecord,
  ImportOperationDetailRecord,
  MarkOperationProcessingInput,
  ScheduleImportRepositoryPort,
  UpdateOperationProgressInput,
} from '../../application/ports/schedule-import-repository.port.js';

const OPERATION_DETAIL_INCLUDE = {
  source: {
    select: {
      sourceType: true,
      documentId: true,
      metadata: true,
    },
  },
  owner: {
    select: {
      externalId: true,
    },
  },
  period: {
    select: {
      externalId: true,
      name: true,
      startsAt: true,
      endsAt: true,
    },
  },
} as const;

type OperationWithRelations = Prisma.ImportOperationGetPayload<{
  include: typeof OPERATION_DETAIL_INCLUDE;
}>;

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

    return this.prisma.academicPeriod.findFirst({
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

  async findImportOperationById(
    operationId: string,
  ): Promise<ImportOperationDetailRecord | null> {
    const operation = await this.prisma.importOperation.findUnique({
      where: { id: operationId },
      include: OPERATION_DETAIL_INCLUDE,
    });

    if (!operation) {
      return null;
    }

    return this.mapToDetailRecord(operation);
  }

  async findInterruptedImportOperations(): Promise<
    ImportOperationDetailRecord[]
  > {
    if (typeof this.prisma.importOperation?.findMany !== 'function') {
      return [];
    }

    const operations = await this.prisma.importOperation.findMany({
      where: {
        status: {
          in: [
            AcademicImportOperationStatus.QUEUED,
            AcademicImportOperationStatus.PROCESSING,
          ],
        },
      },
      orderBy: { createdAt: 'asc' },
      include: OPERATION_DETAIL_INCLUDE,
    });

    return operations.map((operation) => this.mapToDetailRecord(operation));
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

      return tx.importOperation.create({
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
    });
  }

  async markOperationProcessing(
    input: MarkOperationProcessingInput,
  ): Promise<ImportOperationDetailRecord> {
    return this.prisma.$transaction(async (tx) => {
      const mergedMetadata = await this.mergeMetadataTx({
        tx,
        operationId: input.operationId,
        patch: input.metadataPatch,
        progress: input.progress,
      });

      const updated = await tx.importOperation.update({
        where: { id: input.operationId },
        data: {
          status: AcademicImportOperationStatus.PROCESSING,
          startedAt: input.startedAt,
          metadata: mergedMetadata,
        },
        include: OPERATION_DETAIL_INCLUDE,
      });

      return this.mapToDetailRecord(updated);
    });
  }

  async updateOperationProgress(
    input: UpdateOperationProgressInput,
  ): Promise<ImportOperationDetailRecord> {
    return this.prisma.$transaction(async (tx) => {
      const mergedMetadata = await this.mergeMetadataTx({
        tx,
        operationId: input.operationId,
        patch: input.metadataPatch,
        progress: input.progress,
      });

      const updated = await tx.importOperation.update({
        where: { id: input.operationId },
        data: {
          metadata: mergedMetadata,
        },
        include: OPERATION_DETAIL_INCLUDE,
      });

      return this.mapToDetailRecord(updated);
    });
  }

  async completeOperation(
    input: CompleteImportOperationInput,
  ): Promise<ImportOperationDetailRecord> {
    return this.prisma.$transaction(async (tx) => {
      const mergedMetadata = await this.mergeMetadataTx({
        tx,
        operationId: input.operationId,
        patch: input.metadataPatch,
      });

      const updated = await tx.importOperation.update({
        where: { id: input.operationId },
        data: {
          status: input.status,
          completedAt: input.completedAt,
          errorCode: input.errorCode ?? null,
          errorMessage: input.errorMessage ?? null,
          metadata: mergedMetadata,
        },
        include: OPERATION_DETAIL_INCLUDE,
      });

      return this.mapToDetailRecord(updated);
    });
  }

  private async mergeMetadataTx(params: {
    tx: Prisma.TransactionClient;
    operationId: string;
    patch: Record<string, unknown>;
    progress?: number;
  }): Promise<Prisma.InputJsonValue> {
    const existing = await params.tx.importOperation.findUnique({
      where: { id: params.operationId },
      select: { metadata: true },
    });

    const base = this.toRecord(existing?.metadata) ?? {};
    const next: Record<string, unknown> = {
      ...base,
      ...params.patch,
    };
    if (typeof params.progress === 'number') {
      next.progress = params.progress;
    }

    return this.toInputJson(next);
  }

  private mapToDetailRecord(
    operation: OperationWithRelations,
  ): ImportOperationDetailRecord {
    return {
      id: operation.id,
      status: operation.status,
      operationType: operation.operationType,
      purpose: operation.purpose,
      declaredFormat: operation.declaredFormat,
      requestId: operation.requestId,
      ownerExternalId: operation.owner?.externalId ?? null,
      periodExternalId: operation.period?.externalId ?? null,
      periodName: operation.period?.name ?? null,
      periodStartsAt: operation.period?.startsAt ?? null,
      periodEndsAt: operation.period?.endsAt ?? null,
      sourceType: operation.source.sourceType,
      sourceDocumentId: operation.source.documentId,
      sourceMetadata: this.toRecord(operation.source.metadata),
      metadata: this.toRecord(operation.metadata),
      errorCode: operation.errorCode,
      errorMessage: operation.errorMessage,
      createdAt: operation.createdAt,
      startedAt: operation.startedAt,
      completedAt: operation.completedAt,
    };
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
