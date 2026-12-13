import {
  ForbiddenException,
  HttpException,
  HttpStatus,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { OperationStatus, Prisma } from '@prisma/client';
import { PrismaService } from './prisma.service.js';
import {
  ImportMaterialAcceptedDto,
  ImportMaterialDto,
} from './dto/import-material.dto.js';
import {
  OperationStatusDto,
  SyncnotesOperationStatus,
} from './dto/operation-status.dto.js';
import { validateImportMaterialInput } from './import-validation.js';
import {
  buildMaterialUrl,
  buildOperationStatusUrl,
  calculateOperationRetentionUntil,
  SyncnotesImportWorker,
} from './import-worker.service.js';

const OPERATION_STATUS_MAP: Record<OperationStatus, SyncnotesOperationStatus> =
  {
    QUEUED: 'queued',
    PROCESSING: 'processing',
    SUCCEEDED: 'succeeded',
    FAILED: 'failed',
  };

@Injectable()
export class SyncnotesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly importWorker: SyncnotesImportWorker,
  ) {}

  getHealth() {
    return {
      status: 'ok',
      service: process.env.SYNCNOTES_SERVICE_NAME ?? 'g1.syncnotes',
      module: 'syncnotes',
    };
  }

  async importMaterial(
    dto: ImportMaterialDto,
  ): Promise<ImportMaterialAcceptedDto> {
    const validated = validateImportMaterialInput(dto);

    const owner = this.isUuid(validated.ownerId)
      ? await this.prisma.owner.findUnique({ where: { id: validated.ownerId } })
      : await this.prisma.owner.findUnique({
          where: { externalId: validated.ownerId },
        });
    if (!owner) {
      throw new ForbiddenException({
        code: 'DOCUMENT_NOT_AUTHORIZED',
        message: 'The document does not belong to the requesting user',
      });
    }

    const existingSource = await this.prisma.source.findFirst({
      where: { reference: validated.documentId },
      include: { material: { select: { ownerId: true } } },
    });
    if (existingSource && existingSource.material.ownerId !== owner.id) {
      throw new ForbiddenException({
        code: 'DOCUMENT_NOT_AUTHORIZED',
        message: 'The document does not belong to the requesting user',
      });
    }

    const sourceMetadata = JSON.parse(
      JSON.stringify({
        purpose: validated.purpose,
        fileName: validated.fileName,
        fileSize: validated.fileSize,
        format: validated.format,
        mediaType: validated.mediaType,
        extension: validated.extension,
        declaredMetadata: validated.metadata ?? null,
      }),
    ) as Prisma.InputJsonValue;

    const retentionUntil = calculateOperationRetentionUntil();

    const created = await this.prisma.studyMaterial.create({
      data: {
        ownerId: owner.id,
        subjectId: validated.subjectId,
        periodId: validated.periodId,
        title: validated.title,
        visibility: 'PRIVATE',
        sources: {
          create: {
            sourceType: 'EXTERNAL_REFERENCE',
            reference: validated.documentId,
            label: validated.format,
            metadata: sourceMetadata,
          },
        },
        operations: {
          create: {
            operationType: 'INGEST',
            status: 'QUEUED',
            retentionUntil,
          },
        },
      },
      include: { operations: true },
    });

    const operation = created.operations[0];
    if (!operation) {
      throw new HttpException(
        { code: 'IMPORT_NOT_REGISTERED', message: 'Import was not registered' },
        HttpStatus.INTERNAL_SERVER_ERROR,
      );
    }

    this.importWorker.enqueue(operation.id);

    return {
      operationId: operation.id,
      status: 'queued',
      statusUrl: buildOperationStatusUrl(operation.id),
      materialId: created.id,
      expiresAt: (operation.retentionUntil ?? retentionUntil).toISOString(),
    };
  }

  async getOperationStatus(
    operationId: string,
    requesterOwnerId?: string,
  ): Promise<OperationStatusDto> {
    const normalizedId = operationId.trim();
    if (!this.isUuid(normalizedId)) {
      throw new NotFoundException({
        code: 'OPERATION_NOT_FOUND',
        message: 'Processing operation was not found',
      });
    }

    const operation = await this.prisma.processingOperation.findUnique({
      where: { id: normalizedId },
      include: {
        material: {
          select: {
            id: true,
            ownerId: true,
            owner: {
              select: {
                id: true,
                externalId: true,
              },
            },
          },
        },
      },
    });

    if (!operation) {
      throw new NotFoundException({
        code: 'OPERATION_NOT_FOUND',
        message: 'Processing operation was not found',
      });
    }

    if (requesterOwnerId !== undefined) {
      const normalizedOwner = requesterOwnerId.trim();
      const matchesOwner =
        normalizedOwner.length > 0 &&
        (operation.material.owner.id === normalizedOwner ||
          operation.material.owner.externalId === normalizedOwner);

      if (!matchesOwner) {
        throw new ForbiddenException({
          code: 'OPERATION_NOT_AUTHORIZED',
          message: 'The operation does not belong to the requesting user',
        });
      }
    }

    const hasErrorMetadata =
      Boolean(operation.errorCode) || Boolean(operation.errorMessage);
    const status: SyncnotesOperationStatus =
      operation.status === 'FAILED' || hasErrorMetadata
        ? 'failed'
        : OPERATION_STATUS_MAP[operation.status];

    const updatedAt =
      operation.completedAt ?? operation.startedAt ?? operation.createdAt;

    return {
      operationId: operation.id,
      status,
      statusUrl: buildOperationStatusUrl(operation.id),
      materialId: operation.materialId,
      createdAt: operation.createdAt.toISOString(),
      updatedAt: updatedAt.toISOString(),
      startedAt: operation.startedAt ? operation.startedAt.toISOString() : null,
      completedAt: operation.completedAt
        ? operation.completedAt.toISOString()
        : null,
      expiresAt: operation.retentionUntil
        ? operation.retentionUntil.toISOString()
        : null,
      resultRefs:
        status === 'succeeded'
          ? [
              {
                kind: 'material',
                resourceId: operation.materialId,
                url: buildMaterialUrl(operation.materialId),
              },
            ]
          : [],
      error:
        status === 'failed'
          ? {
              code: operation.errorCode ?? 'IMPORT_PROCESSING_FAILED',
              message:
                operation.errorMessage ??
                'Asynchronous import processing failed',
            }
          : null,
    };
  }

  private isUuid(value: string): boolean {
    return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
      value,
    );
  }
}
