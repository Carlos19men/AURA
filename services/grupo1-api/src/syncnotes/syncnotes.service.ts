import {
  ForbiddenException,
  HttpException,
  HttpStatus,
  Injectable,
  Optional,
} from '@nestjs/common';
import { MaterialStatus, OperationStatus, Prisma } from '@prisma/client';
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
import { MaterialAccessService } from './material-access.service.js';
import type { SyncnotesActorIdentityInput } from './material-access.types.js';

const OPERATION_STATUS_MAP: Record<OperationStatus, SyncnotesOperationStatus> =
  {
    QUEUED: 'queued',
    PROCESSING: 'processing',
    SUCCEEDED: 'succeeded',
    FAILED: 'failed',
  };

@Injectable()
export class SyncnotesService {
  private readonly access: MaterialAccessService;

  constructor(
    private readonly prisma: PrismaService,
    private readonly importWorker: SyncnotesImportWorker,
    @Optional()
    materialAccess?: MaterialAccessService,
  ) {
    this.access = materialAccess ?? new MaterialAccessService(this.prisma);
  }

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

    const owner = await this.access.findOwnerByIdentifier(validated.ownerId);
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
        visibility: this.access.getDefaultVisibility(),
        status: MaterialStatus.ACTIVE,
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
    requester?: string | SyncnotesActorIdentityInput,
  ): Promise<OperationStatusDto> {
    const actorInput: SyncnotesActorIdentityInput =
      typeof requester === 'string'
        ? { actorId: requester }
        : (requester ?? {});

    const { operation } = await this.access.authorizeOperationRead(
      operationId,
      actorInput,
    );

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
}
