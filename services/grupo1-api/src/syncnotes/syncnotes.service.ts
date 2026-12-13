import {
  ForbiddenException,
  HttpException,
  HttpStatus,
  Injectable,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from './prisma.service.js';
import { ImportMaterialDto } from './dto/import-material.dto.js';
import { validateImportMaterialInput } from './import-validation.js';

@Injectable()
export class SyncnotesService {
  constructor(private readonly prisma: PrismaService) {}

  getHealth() {
    return {
      status: 'ok',
      service: process.env.SYNCNOTES_SERVICE_NAME ?? 'g1.syncnotes',
      module: 'syncnotes',
    };
  }

  async importMaterial(dto: ImportMaterialDto) {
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

    return {
      operationId: operation.id,
      status: 'queued' as const,
      materialId: created.id,
    };
  }

  private isUuid(value: string): boolean {
    return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
      value,
    );
  }
}
