import { HttpStatus, Inject, Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service.js';
import {
  ImportScheduleRequestDto,
  ScheduleImportAcceptedEnvelopeDto,
  SYNCACADEMIA_ALLOWED_SCHEDULE_FORMATS,
  SYNCACADEMIA_MAX_PDF_BYTES,
  SYNCACADEMIA_SCHEDULE_IMPORT_PURPOSES,
} from './dto/import-schedule.dto.js';
import { SyncacademiaProblemException } from './errors/syncacademia-problem.exception.js';
import type { AuthenticatedActor } from './ports/actor-context.port.js';
import {
  DOCUMENT_STORAGE_PORT,
  type DocumentStoragePort,
  type StorageMode,
} from './ports/document-storage.port.js';
import { isArbitraryUrlOrUnsafeReference } from './validators/is-safe-document-reference.validator.js';

export interface ReceiveScheduleImportContext {
  requestId: string;
  idempotencyKey?: string;
}

const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/**
 * Servicio de dominio de SyncAcademia.
 * Gestiona la salud del módulo y la recepción validada de referencias de horarios PDF.
 */
@Injectable()
export class SyncacademiaService {
  constructor(
    private readonly prisma: PrismaService,
    @Inject(DOCUMENT_STORAGE_PORT)
    private readonly documentStorage: DocumentStoragePort,
  ) {}

  getHealth() {
    return {
      status: 'ok',
      service: process.env.SYNCACADEMIA_SERVICE_NAME ?? 'g1.syncacademia',
      module: 'syncacademia',
    };
  }

  /**
   * Valida identidad, referencia, propiedad, período, finalidad y formato PDF,
   * y registra la operación en estado QUEUED sin iniciar extracción todavía.
   */
  async receiveScheduleImport(
    dto: ImportScheduleRequestDto,
    actor: AuthenticatedActor,
    context: ReceiveScheduleImportContext,
  ): Promise<ScheduleImportAcceptedEnvelopeDto> {
    const documentId = dto.documentId.trim();
    const periodInput = dto.periodId.trim();
    const purpose = dto.purpose.trim();
    const declaredFormat = dto.declaredFormat.trim().toLowerCase();
    const idempotencyKey =
      typeof context.idempotencyKey === 'string'
        ? context.idempotencyKey.trim()
        : undefined;

    if (
      context.idempotencyKey !== undefined &&
      (!idempotencyKey || idempotencyKey.length > 128)
    ) {
      throw new SyncacademiaProblemException({
        status: HttpStatus.BAD_REQUEST,
        code: 'BAD_REQUEST',
        detail: 'Idempotency-Key must be a non-empty string up to 128 chars',
      });
    }

    if (isArbitraryUrlOrUnsafeReference(documentId)) {
      throw new SyncacademiaProblemException({
        status: HttpStatus.BAD_REQUEST,
        code: 'BAD_REQUEST',
        detail:
          'documentId must be an authorized opaque reference and must not be an arbitrary URL or path',
      });
    }

    if (!SYNCACADEMIA_SCHEDULE_IMPORT_PURPOSES.includes(purpose as never)) {
      throw new SyncacademiaProblemException({
        status: HttpStatus.UNPROCESSABLE_ENTITY,
        code: 'INVALID_OR_INSUFFICIENT_INPUT',
        detail: `Unsupported import purpose: ${purpose}`,
      });
    }

    if (
      !SYNCACADEMIA_ALLOWED_SCHEDULE_FORMATS.includes(declaredFormat as never)
    ) {
      throw new SyncacademiaProblemException({
        status: HttpStatus.UNSUPPORTED_MEDIA_TYPE,
        code: 'UNSUPPORTED_FORMAT',
        detail: 'Only application/pdf schedule documents are supported',
      });
    }

    const descriptor =
      await this.documentStorage.getDocumentDescriptor(documentId);
    if (!descriptor) {
      throw new SyncacademiaProblemException({
        status: HttpStatus.NOT_FOUND,
        code: 'RESOURCE_NOT_FOUND',
        detail: `Document reference "${documentId}" was not found`,
      });
    }

    const isOwner = descriptor.ownerExternalId === actor.actorId;
    const isExplicitlyAuthorized =
      descriptor.authorizedActorIds?.includes(actor.actorId) ?? false;
    if (!isOwner && !isExplicitlyAuthorized) {
      throw new SyncacademiaProblemException({
        status: HttpStatus.FORBIDDEN,
        code: 'ACCESS_DENIED',
        detail: 'The document does not belong to the authenticated actor',
      });
    }

    if (!descriptor.allowedPurposes.includes(purpose)) {
      throw new SyncacademiaProblemException({
        status: HttpStatus.FORBIDDEN,
        code: 'ACCESS_DENIED',
        detail: 'The document reference is not authorized for this purpose',
      });
    }

    const actualMimeType = descriptor.mimeType.trim().toLowerCase();
    if (actualMimeType !== 'application/pdf') {
      throw new SyncacademiaProblemException({
        status: HttpStatus.UNSUPPORTED_MEDIA_TYPE,
        code: 'UNSUPPORTED_FORMAT',
        detail: 'Stored document format is not application/pdf',
      });
    }

    if (descriptor.sizeBytes > SYNCACADEMIA_MAX_PDF_BYTES) {
      throw new SyncacademiaProblemException({
        status: HttpStatus.PAYLOAD_TOO_LARGE,
        code: 'FILE_TOO_LARGE',
        detail: 'Schedule PDF exceeds the maximum allowed size of 20 MiB',
      });
    }

    const period = await this.prisma.academicPeriod.findFirst({
      where: {
        OR: [
          { externalId: periodInput },
          { name: periodInput },
          ...(UUID_PATTERN.test(periodInput) ? [{ id: periodInput }] : []),
        ],
      },
    });
    if (!period) {
      throw new SyncacademiaProblemException({
        status: HttpStatus.NOT_FOUND,
        code: 'RESOURCE_NOT_FOUND',
        detail: `Academic period "${periodInput}" was not found`,
      });
    }

    if (period.status === 'CLOSED' || period.status === 'ARCHIVED') {
      throw new SyncacademiaProblemException({
        status: HttpStatus.UNPROCESSABLE_ENTITY,
        code: 'INVALID_OR_INSUFFICIENT_INPUT',
        detail: `Academic period "${period.name}" is ${period.status} and cannot receive schedule imports`,
      });
    }

    if (
      descriptor.periodId &&
      ![period.externalId, period.name, period.id].includes(descriptor.periodId)
    ) {
      throw new SyncacademiaProblemException({
        status: HttpStatus.UNPROCESSABLE_ENTITY,
        code: 'INVALID_OR_INSUFFICIENT_INPUT',
        detail:
          'Declared periodId does not match the period metadata of the authorized document',
      });
    }

    if (idempotencyKey) {
      const existingOperation = await this.prisma.importOperation.findUnique({
        where: { idempotencyKey },
        include: {
          source: true,
          owner: true,
        },
      });
      if (existingOperation) {
        const isSamePayload =
          existingOperation.owner?.externalId === actor.actorId &&
          existingOperation.source.documentId === descriptor.documentId &&
          existingOperation.periodId === period.id &&
          existingOperation.purpose === purpose &&
          existingOperation.declaredFormat === declaredFormat;

        if (!isSamePayload) {
          throw new SyncacademiaProblemException({
            status: HttpStatus.CONFLICT,
            code: 'VERSION_OR_IDEMPOTENCY_CONFLICT',
            detail:
              'Idempotency-Key was already used with different schedule import parameters',
          });
        }

        const existingStatus =
          existingOperation.status === 'PROCESSING' ? 'processing' : 'queued';
        return this.buildAcceptedEnvelope(
          existingOperation.id,
          existingStatus,
          context.requestId,
          descriptor.storageMode,
        );
      }
    }

    const sourceMetadata = this.toInputJson({
      origin: 'student_pdf_reference',
      storageMode: descriptor.storageMode,
      authMode: actor.authMode,
      serviceId: actor.serviceId,
      correlationId: actor.correlationId,
      requestId: context.requestId,
      purpose,
      periodId: period.externalId,
      periodName: period.name,
      declaredFormat,
      actualMimeType,
      extension: descriptor.extension ?? '.pdf',
      fileName: descriptor.fileName,
      sizeBytes: descriptor.sizeBytes,
      pageCount: descriptor.pageCount ?? null,
      uploadedAt: descriptor.uploadedAt,
      documentMetadata: descriptor.metadata ?? null,
      declaredMetadata: dto.metadata ?? null,
    });

    const operationMetadata = this.toInputJson({
      storageMode: descriptor.storageMode,
      authMode: actor.authMode,
      correlationId: actor.correlationId,
      sourceVersion: 1,
      extractionStarted: false,
    });

    const operation = await this.prisma.$transaction(async (tx) => {
      const owner = await tx.academicOwner.upsert({
        where: { externalId: actor.actorId },
        update: actor.displayName ? { displayName: actor.displayName } : {},
        create: {
          externalId: actor.actorId,
          displayName: actor.displayName ?? null,
        },
      });

      const source = await tx.academicSource.create({
        data: {
          sourceType: 'PDF',
          documentId: descriptor.documentId,
          uploadedBy: actor.actorId,
          checksum: descriptor.checksumSha256,
          metadata: sourceMetadata,
        },
      });

      return tx.importOperation.create({
        data: {
          sourceId: source.id,
          ownerId: owner.id,
          periodId: period.id,
          operationType: 'SCHEDULE_IMPORT',
          status: 'QUEUED',
          purpose,
          declaredFormat,
          idempotencyKey: idempotencyKey ?? null,
          requestId: context.requestId,
          metadata: operationMetadata,
        },
      });
    });

    return this.buildAcceptedEnvelope(
      operation.id,
      'queued',
      context.requestId,
      descriptor.storageMode,
    );
  }

  private buildAcceptedEnvelope(
    operationId: string,
    status: 'queued' | 'processing',
    requestId: string,
    storageMode: StorageMode,
  ): ScheduleImportAcceptedEnvelopeDto {
    const warnings =
      storageMode === 'local_double'
        ? [
            'STORAGE_DOUBLE_ACTIVE: Referencia verificada mediante doble local controlado (local_double); sin almacenamiento real de plataforma ni extracción ejecutada.',
          ]
        : [];

    return {
      data: {
        operationId,
        status,
        statusUrl: `/api/v1/syncacademia/operaciones/${operationId}`,
      },
      meta: {
        requestId,
        generatedAt: new Date().toISOString(),
        completeness: 'complete',
        warnings,
        missingFields: [],
      },
    };
  }

  private toInputJson(value: Record<string, unknown>): Prisma.InputJsonValue {
    return JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
  }
}
