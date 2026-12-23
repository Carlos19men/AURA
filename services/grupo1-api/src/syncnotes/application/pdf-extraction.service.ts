import { createHash } from 'node:crypto';
import {
  ForbiddenException,
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
  UnprocessableEntityException,
} from '@nestjs/common';
import {
  MaterialStatus,
  MaterialVersionStatus,
  OperationStatus,
  OperationType,
  Prisma,
} from '@prisma/client';
import { UUID_V1_TO_V5_PATTERN } from '../../common/constants/http.constants.js';
import {
  MAX_ERROR_MESSAGE_LENGTH,
  SyncnotesCorrelationPrefix,
  SyncnotesErrorCode,
  SyncnotesErrorMessage,
  SyncnotesExtension,
  SyncnotesFormat,
  SyncnotesPipelineStatus,
  SyncnotesSortOrder,
} from '../syncnotes.constants.js';
import { PrismaService } from '../infrastructure/prisma.service.js';
import { PDF_MEDIA_TYPE } from '../domain/import-validation.js';
import { calculateOperationRetentionUntil } from '../infrastructure/import-worker.service.js';
import { extractPdfContent } from '../domain/pdf-parser.js';
import { SYNCNOTES_PDF_DOCUMENT_READER } from '../domain/pdf-extraction.types.js';
import {
  SyncnotesDomainEventPublisherService,
  safePublishSyncnotesEvent,
} from '../infrastructure/domain-event-publisher.service.js';
import {
  SYNCNOTES_DOMAIN_EVENT_PUBLISHER,
  type SyncnotesDomainEventPublisher,
} from '../domain/domain-events.types.js';
import { resolveSyncnotesCorrelationId } from '../domain/domain-events.utils.js';
import {
  SYNCNOTES_CLOCK,
  SYSTEM_SYNCNOTES_CLOCK,
  type SyncnotesClock,
} from '../infrastructure/syncnotes.config.js';
import type {
  ExtractedPdfPage,
  ExtractMaterialPdfInput,
  PdfDocumentReader,
  PdfExtractionErrorCode,
  PdfExtractionOptions,
  PdfMaterialExtractionResult,
  PdfSourceLocator,
  PersistedPdfBlock,
  RawPdfExtractionResult,
} from '../domain/pdf-extraction.types.js';

@Injectable()
export class PdfExtractionService {
  private readonly logger = new Logger(PdfExtractionService.name);
  private readonly clock: SyncnotesClock;
  private readonly eventPublisher: SyncnotesDomainEventPublisher;

  constructor(
    private readonly prisma: PrismaService,
    @Optional()
    @Inject(SYNCNOTES_PDF_DOCUMENT_READER)
    private readonly documentReader?: PdfDocumentReader,
    @Optional()
    @Inject(SYNCNOTES_DOMAIN_EVENT_PUBLISHER)
    eventPublisher?: SyncnotesDomainEventPublisher,
    @Optional()
    @Inject(SYNCNOTES_CLOCK)
    clock?: SyncnotesClock,
  ) {
    this.clock = clock ?? SYSTEM_SYNCNOTES_CLOCK;
    this.eventPublisher =
      eventPublisher ??
      new SyncnotesDomainEventPublisherService(undefined, this.clock);
  }

  /**
   * Pure, decoupled PDF extraction without persistence side effects.
   */
  extractFromBuffer(
    content: Buffer | Uint8Array,
    options?: PdfExtractionOptions,
  ): RawPdfExtractionResult {
    return extractPdfContent(content, options);
  }

  /**
   * Extracts structured PDF content for an already-validated SyncNotes material,
   * persisting a new `MaterialVersion`, `ContentBlock` records with `sourceLocator`,
   * and an `EXTRACT` `ProcessingOperation` while preserving material/version links.
   */
  async extractMaterialPdf(
    input: ExtractMaterialPdfInput,
  ): Promise<PdfMaterialExtractionResult> {
    const materialId = input.materialId?.trim();
    if (!materialId || !isUuid(materialId)) {
      throw new NotFoundException({
        code: SyncnotesErrorCode.MATERIAL_NOT_FOUND,
        message: SyncnotesErrorMessage.MATERIAL_NOT_FOUND,
      });
    }

    const material = await this.prisma.studyMaterial.findUnique({
      where: { id: materialId },
      include: {
        owner: {
          select: {
            id: true,
            externalId: true,
          },
        },
        sources: {
          orderBy: { createdAt: SyncnotesSortOrder.ASC },
          take: 1,
        },
        versions: {
          orderBy: { versionNumber: SyncnotesSortOrder.DESC },
          take: 1,
          select: { versionNumber: true },
        },
      },
    });

    if (!material) {
      throw new NotFoundException({
        code: SyncnotesErrorCode.MATERIAL_NOT_FOUND,
        message: SyncnotesErrorMessage.MATERIAL_NOT_FOUND,
      });
    }

    if (input.ownerId !== undefined) {
      const normalizedOwner = input.ownerId.trim();
      const matchesOwner =
        normalizedOwner.length > 0 &&
        (material.owner.id === normalizedOwner ||
          material.owner.externalId === normalizedOwner);

      if (!matchesOwner) {
        throw new ForbiddenException({
          code: SyncnotesErrorCode.MATERIAL_NOT_AUTHORIZED,
          message: SyncnotesErrorMessage.MATERIAL_NOT_OWNED,
        });
      }
    }

    if (material.status !== MaterialStatus.ACTIVE) {
      throw new UnprocessableEntityException({
        code: SyncnotesErrorCode.MATERIAL_NOT_ACTIVE,
        message: SyncnotesErrorMessage.MATERIAL_NOT_ACTIVE_PDF,
      });
    }

    const validatedSource = validatePersistedPdfSource(material.sources[0]);
    const nextVersionNumber = (material.versions[0]?.versionNumber ?? 0) + 1;

    const resolvedBinary = await this.resolvePdfBinary(
      input,
      material.id,
      material.ownerId,
      validatedSource.documentId,
    );

    const checksum = resolvedBinary.buffer
      ? createHash('sha256').update(resolvedBinary.buffer).digest('hex')
      : null;

    const retentionUntil = calculateOperationRetentionUntil();
    const version = await this.prisma.materialVersion.create({
      data: {
        materialId: material.id,
        versionNumber: nextVersionNumber,
        status: MaterialVersionStatus.PROCESSING,
        checksum,
      },
    });

    const operation = await this.prisma.processingOperation.create({
      data: {
        materialId: material.id,
        versionId: version.id,
        operationType: OperationType.EXTRACT,
        status: OperationStatus.PROCESSING,
        startedAt: new Date(),
        retentionUntil,
      },
    });

    if (!resolvedBinary.buffer) {
      const errorCode: PdfExtractionErrorCode =
        SyncnotesErrorCode.PDF_DOCUMENT_UNAVAILABLE;
      const errorMessage = sanitizeErrorMessage(
        resolvedBinary.unavailableReason ??
          SyncnotesErrorMessage.PDF_BINARY_UNAVAILABLE,
      );
      await this.markExtractionFailed(
        version.id,
        operation.id,
        errorCode,
        errorMessage,
      );

      return {
        status: SyncnotesPipelineStatus.FAILED,
        materialId: material.id,
        versionId: version.id,
        versionNumber: version.versionNumber,
        versionStatus: MaterialVersionStatus.FAILED,
        operationId: operation.id,
        operationStatus: OperationStatus.FAILED,
        documentId: validatedSource.documentId,
        checksum: null,
        title: material.title,
        pageCount: 0,
        pages: [],
        blocks: [],
        pagesWithoutText: [],
        extractedCharCount: 0,
        ocrMarked: false,
        ocrRequired: false,
        requiresReview: false,
        warnings: [],
        error: {
          code: errorCode,
          message: errorMessage,
        },
      };
    }

    try {
      const rawResult = extractPdfContent(resolvedBinary.buffer, {
        documentId: validatedSource.documentId,
        fallbackTitle: material.title,
        maxPages: input.maxPages,
        minExtractableChars: input.minExtractableChars,
        declaredMetadata: validatedSource.declaredMetadata,
        requiresOcr: input.requiresOcr ?? resolvedBinary.requiresOcr,
      });

      if (rawResult.status !== SyncnotesPipelineStatus.EXTRACTED) {
        const errorCode: PdfExtractionErrorCode =
          rawResult.error?.code ?? SyncnotesErrorCode.PDF_EXTRACTION_FAILED;
        const errorMessage = sanitizeErrorMessage(
          rawResult.error?.message ??
            SyncnotesErrorMessage.PDF_EXTRACTION_FAILED,
        );

        await this.markExtractionFailed(
          version.id,
          operation.id,
          errorCode,
          errorMessage,
        );

        return {
          status: rawResult.status,
          materialId: material.id,
          versionId: version.id,
          versionNumber: version.versionNumber,
          versionStatus: MaterialVersionStatus.FAILED,
          operationId: operation.id,
          operationStatus: OperationStatus.FAILED,
          documentId: validatedSource.documentId,
          checksum,
          title: rawResult.title,
          pageCount: rawResult.pageCount,
          pages: rawResult.pages,
          blocks: [],
          pagesWithoutText: rawResult.pagesWithoutText,
          extractedCharCount: rawResult.extractedCharCount,
          ocrMarked: rawResult.ocrMarked,
          ocrRequired: rawResult.ocrRequired,
          requiresReview: rawResult.requiresReview,
          warnings: rawResult.warnings,
          error: {
            code: errorCode,
            message: errorMessage,
          },
        };
      }

      const enrichedPages: ExtractedPdfPage[] = rawResult.pages.map((page) => ({
        ...page,
        blocks: page.blocks.map((block) => ({
          ...block,
          sourceLocator: {
            ...block.sourceLocator,
            materialId: material.id,
            versionNumber: version.versionNumber,
          },
        })),
      }));

      const blocksToPersist = rawResult.blocks.map((block, ordinal) => {
        const sourceLocator: PdfSourceLocator = {
          ...block.sourceLocator,
          materialId: material.id,
          versionNumber: version.versionNumber,
        };
        return {
          ordinal,
          blockType: block.blockType,
          text: block.text,
          sourceLocator,
        };
      });

      const updatedVersion = await this.prisma.materialVersion.update({
        where: { id: version.id },
        data: {
          status: MaterialVersionStatus.READY,
          blocks: {
            create: blocksToPersist.map((block) => ({
              ordinal: block.ordinal,
              blockType: block.blockType,
              text: block.text,
              sourceLocator: toInputJson(block.sourceLocator),
            })),
          },
        },
        include: {
          blocks: {
            orderBy: { ordinal: SyncnotesSortOrder.ASC },
          },
        },
      });

      const completedAt = this.clock.now();
      await this.prisma.processingOperation.update({
        where: { id: operation.id },
        data: {
          status: OperationStatus.SUCCEEDED,
          completedAt,
          errorCode: null,
          errorMessage: null,
        },
      });

      await safePublishSyncnotesEvent(
        () =>
          this.eventPublisher.publishMaterialIndexed({
            materialId: material.id,
            resourceVersion: updatedVersion.versionNumber,
            ownerId: material.ownerId,
            operationId: operation.id,
            correlationId: resolveSyncnotesCorrelationId(
              input.correlationId,
              `${SyncnotesCorrelationPrefix.DEFAULT}${operation.id}`,
            ),
            occurredAt: completedAt,
          }),
        this.logger,
        `PDF extraction completion for material ${material.id} v${updatedVersion.versionNumber}`,
      );

      const persistedBlocks: PersistedPdfBlock[] = updatedVersion.blocks.map(
        (persisted, index) => ({
          id: persisted.id,
          versionId: persisted.versionId,
          ordinal: persisted.ordinal,
          blockType: persisted.blockType,
          text: persisted.text,
          sourceLocator: blocksToPersist[index]!.sourceLocator,
        }),
      );

      return {
        status: SyncnotesPipelineStatus.EXTRACTED,
        materialId: material.id,
        versionId: updatedVersion.id,
        versionNumber: updatedVersion.versionNumber,
        versionStatus: MaterialVersionStatus.READY,
        operationId: operation.id,
        operationStatus: OperationStatus.SUCCEEDED,
        documentId: validatedSource.documentId,
        checksum,
        title: rawResult.title,
        pageCount: rawResult.pageCount,
        pages: enrichedPages,
        blocks: persistedBlocks,
        pagesWithoutText: rawResult.pagesWithoutText,
        extractedCharCount: rawResult.extractedCharCount,
        ocrMarked: rawResult.ocrMarked,
        ocrRequired: rawResult.ocrRequired,
        requiresReview: rawResult.requiresReview,
        warnings: rawResult.warnings,
        error: null,
      };
    } catch (error) {
      const errorMessage = sanitizeErrorMessage(
        error instanceof Error && error.message.trim().length > 0
          ? error.message
          : SyncnotesErrorMessage.PDF_PERSIST_FAILED,
      );
      await this.markExtractionFailed(
        version.id,
        operation.id,
        SyncnotesErrorCode.PDF_EXTRACTION_FAILED,
        errorMessage,
      );

      return {
        status: SyncnotesPipelineStatus.FAILED,
        materialId: material.id,
        versionId: version.id,
        versionNumber: version.versionNumber,
        versionStatus: MaterialVersionStatus.FAILED,
        operationId: operation.id,
        operationStatus: OperationStatus.FAILED,
        documentId: validatedSource.documentId,
        checksum,
        title: material.title,
        pageCount: 0,
        pages: [],
        blocks: [],
        pagesWithoutText: [],
        extractedCharCount: 0,
        ocrMarked: false,
        ocrRequired: false,
        requiresReview: false,
        warnings: [],
        error: {
          code: SyncnotesErrorCode.PDF_EXTRACTION_FAILED,
          message: errorMessage,
        },
      };
    }
  }

  private async resolvePdfBinary(
    input: ExtractMaterialPdfInput,
    materialId: string,
    ownerId: string,
    documentId: string,
  ): Promise<{
    buffer: Buffer | null;
    requiresOcr?: boolean;
    unavailableReason?: string;
  }> {
    if (input.content !== undefined) {
      return {
        buffer: Buffer.isBuffer(input.content)
          ? input.content
          : Buffer.from(input.content),
        requiresOcr: input.requiresOcr,
      };
    }

    if (!this.documentReader) {
      return {
        buffer: null,
        unavailableReason: SyncnotesErrorMessage.PDF_BINARY_UNAVAILABLE,
      };
    }

    try {
      const loaded = await this.documentReader.readPdf({
        documentId,
        ownerId,
        materialId,
      });
      return {
        buffer: Buffer.isBuffer(loaded.content)
          ? loaded.content
          : Buffer.from(loaded.content),
        requiresOcr: loaded.requiresOcr,
      };
    } catch (error) {
      return {
        buffer: null,
        unavailableReason:
          error instanceof Error && error.message.trim().length > 0
            ? error.message
            : SyncnotesErrorMessage.PDF_READ_FAILED,
      };
    }
  }

  private async markExtractionFailed(
    versionId: string,
    operationId: string,
    errorCode: PdfExtractionErrorCode,
    errorMessage: string,
  ): Promise<void> {
    try {
      await this.prisma.materialVersion.update({
        where: { id: versionId },
        data: { status: MaterialVersionStatus.FAILED },
      });
      await this.prisma.processingOperation.update({
        where: { id: operationId },
        data: {
          status: OperationStatus.FAILED,
          completedAt: new Date(),
          errorCode,
          errorMessage,
        },
      });
    } catch (persistError) {
      this.logger.error(
        `Failed to persist FAILED PDF extraction state for operation ${operationId}: ${
          persistError instanceof Error ? persistError.message : 'unknown error'
        }`,
      );
    }
  }
}

interface ValidatedPersistedPdfSource {
  documentId: string;
  declaredMetadata: Record<string, unknown> | null;
}

function validatePersistedPdfSource(
  source:
    | {
        reference: string | null;
        label: string | null;
        metadata: Prisma.JsonValue | null;
      }
    | undefined,
): ValidatedPersistedPdfSource {
  if (!source) {
    throw new UnprocessableEntityException({
      code: SyncnotesErrorCode.INVALID_IMPORT_SOURCE,
      message: SyncnotesErrorMessage.INVALID_IMPORT_SOURCE_MISSING,
    });
  }

  const documentId = source.reference?.trim();
  if (!documentId) {
    throw new UnprocessableEntityException({
      code: SyncnotesErrorCode.INVALID_IMPORT_SOURCE,
      message: SyncnotesErrorMessage.INVALID_IMPORT_SOURCE_REF_MISSING,
    });
  }

  if (!isPlainObject(source.metadata)) {
    throw new UnprocessableEntityException({
      code: SyncnotesErrorCode.INVALID_IMPORT_METADATA,
      message: SyncnotesErrorMessage.INVALID_IMPORT_METADATA,
    });
  }

  const { format, mediaType, extension, declaredMetadata } = source.metadata;
  const labelIsPdf =
    typeof source.label === 'string' &&
    source.label.trim().toLowerCase() === SyncnotesFormat.PDF;
  const formatIsPdf = format === SyncnotesFormat.PDF;
  const mediaTypeMatches =
    mediaType === undefined || mediaType === PDF_MEDIA_TYPE;
  const extensionMatches =
    extension === undefined || extension === SyncnotesExtension.PDF;

  if (
    !formatIsPdf ||
    !mediaTypeMatches ||
    !extensionMatches ||
    (source.label !== null && !labelIsPdf)
  ) {
    throw new UnprocessableEntityException({
      code: SyncnotesErrorCode.MATERIAL_NOT_PDF,
      message: SyncnotesErrorMessage.MATERIAL_NOT_PDF,
    });
  }

  const normalizedDeclared = isPlainObject(declaredMetadata)
    ? declaredMetadata
    : null;

  if (normalizedDeclared?.corrupted === true) {
    throw new UnprocessableEntityException({
      code: SyncnotesErrorCode.CORRUPTED_DOCUMENT,
      message: SyncnotesErrorMessage.CORRUPTED_DOCUMENT,
    });
  }

  if (
    normalizedDeclared?.encrypted === true ||
    normalizedDeclared?.passwordProtected === true
  ) {
    throw new UnprocessableEntityException({
      code: SyncnotesErrorCode.DOCUMENT_PROTECTED,
      message: SyncnotesErrorMessage.DOCUMENT_PROTECTED,
    });
  }

  return {
    documentId,
    declaredMetadata: normalizedDeclared,
  };
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isUuid(value: string): boolean {
  return UUID_V1_TO_V5_PATTERN.test(value);
}

function sanitizeErrorMessage(message: string): string {
  const normalized = message.trim();
  if (normalized.length === 0) {
    return SyncnotesErrorMessage.PDF_EXTRACTION_FAILED;
  }
  return normalized.slice(0, MAX_ERROR_MESSAGE_LENGTH);
}

function toInputJson(value: PdfSourceLocator): Prisma.InputJsonValue {
  return JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
}
