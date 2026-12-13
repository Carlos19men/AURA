import {
  ForbiddenException,
  HttpException,
  HttpStatus,
  Injectable,
  UnprocessableEntityException,
  UnsupportedMediaTypeException,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from './prisma.service.js';
import {
  ImportMaterialDto,
  SYNCNOTES_IMPORT_PURPOSES,
} from './dto/import-material.dto.js';

const PDF_MEDIA_TYPES = new Set(['application/pdf', 'pdf', '.pdf']);
const XLSX_MEDIA_TYPES = new Set([
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'xlsx',
  '.xlsx',
]);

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
    this.validateRequiredText(dto.documentId, 'documentId');
    this.validateRequiredText(dto.ownerId, 'ownerId');
    this.validateRequiredText(dto.subjectId, 'subjectId');
    this.validateRequiredText(dto.periodId, 'periodId');
    this.validateRequiredText(dto.purpose, 'purpose');

    if (this.isArbitraryUrl(dto.documentId)) {
      throw new UnprocessableEntityException({
        code: 'INVALID_DOCUMENT_REFERENCE',
        message: 'documentId must be a document reference, not a URL',
      });
    }

    if (!SYNCNOTES_IMPORT_PURPOSES.includes(dto.purpose as never)) {
      throw new UnprocessableEntityException({
        code: 'INVALID_PURPOSE',
        message: 'The import purpose is not supported',
      });
    }

    const format = this.resolveFormat(dto.mediaType, dto.extension);
    if (!format) {
      throw new UnsupportedMediaTypeException({
        code: 'UNSUPPORTED_FORMAT',
        message: 'Only PDF and XLSX documents are supported',
      });
    }

    const owner = this.isUuid(dto.ownerId)
      ? await this.prisma.owner.findUnique({ where: { id: dto.ownerId } })
      : await this.prisma.owner.findUnique({
          where: { externalId: dto.ownerId.trim() },
        });
    if (!owner) {
      throw new ForbiddenException({
        code: 'DOCUMENT_NOT_AUTHORIZED',
        message: 'The document does not belong to the requesting user',
      });
    }

    const existingSource = await this.prisma.source.findFirst({
      where: { reference: dto.documentId },
      include: { material: { select: { ownerId: true } } },
    });
    if (existingSource && existingSource.material.ownerId !== owner.id) {
      throw new ForbiddenException({
        code: 'DOCUMENT_NOT_AUTHORIZED',
        message: 'The document does not belong to the requesting user',
      });
    }

    const title =
      typeof dto.metadata?.title === 'string' && dto.metadata.title.trim()
        ? dto.metadata.title.trim()
        : `SyncNotes material ${dto.documentId}`;
    const sourceMetadata = JSON.parse(
      JSON.stringify({
        purpose: dto.purpose,
        mediaType: dto.mediaType ?? null,
        extension: dto.extension ?? null,
        declaredMetadata: dto.metadata ?? null,
      }),
    ) as Prisma.InputJsonValue;

    const created = await this.prisma.studyMaterial.create({
      data: {
        ownerId: owner.id,
        subjectId: dto.subjectId.trim(),
        periodId: dto.periodId.trim(),
        title,
        visibility: 'PRIVATE',
        sources: {
          create: {
            sourceType: 'EXTERNAL_REFERENCE',
            reference: dto.documentId.trim(),
            label: format,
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

  private validateRequiredText(value: string | undefined, field: string): void {
    if (typeof value !== 'string' || value.trim().length === 0) {
      throw new UnprocessableEntityException({
        code: 'INVALID_INPUT',
        message: `${field} is required`,
      });
    }
  }

  private resolveFormat(
    mediaType?: string,
    extension?: string,
  ): 'pdf' | 'xlsx' | undefined {
    const declarations = [mediaType, extension]
      .filter((value): value is string => typeof value === 'string')
      .map((value) => value.trim().toLowerCase());

    if (declarations.length === 0) {
      return undefined;
    }
    if (declarations.some((value) => PDF_MEDIA_TYPES.has(value))) {
      return 'pdf';
    }
    if (declarations.some((value) => XLSX_MEDIA_TYPES.has(value))) {
      return 'xlsx';
    }
    return undefined;
  }

  private isArbitraryUrl(documentId: string): boolean {
    return /^(https?|ftp):\/\//i.test(documentId.trim());
  }

  private isUuid(value: string): boolean {
    return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
      value,
    );
  }
}
