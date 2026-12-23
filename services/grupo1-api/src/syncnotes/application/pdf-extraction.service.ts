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
import { Prisma } from '@prisma/client';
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

const MAX_ERROR_MESSAGE_LENGTH = 500;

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
        code: 'MATERIAL_NOT_FOUND',
        message: 'Study material was not found',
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
          orderBy: { createdAt: 'asc' },
          take: 1,
        },
        versions: {
          orderBy: { versionNumber: 'desc' },
          take: 1,
          select: { versionNumber: true },
        },
      },
    });

    if (!material) {
      throw new NotFoundException({
        code: 'MATERIAL_NOT_FOUND',
        message: 'Study material was not found',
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
          code: 'MATERIAL_NOT_AUTHORIZED',
          message: 'The material does not belong to the requesting user',
        });
      }
    }

    if (material.status !== 'ACTIVE') {
      throw new UnprocessableEntityException({
        code: 'MATERIAL_NOT_ACTIVE',
        message: 'Material is not active for PDF extraction',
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
        status: 'PROCESSING',
        checksum,
      },
    });

    const operation = await this.prisma.processingOperation.create({
      data: {
        materialId: material.id,
        versionId: version.id,
        operationType: 'EXTRACT',
        status: 'PROCESSING',
        startedAt: new Date(),
        retentionUntil,
      },
    });

    if (!resolvedBinary.buffer) {
      const errorCode: PdfExtractionErrorCode = 'PDF_DOCUMENT_UNAVAILABLE';
      const errorMessage = sanitizeErrorMessage(
        resolvedBinary.unavailableReason ??
          'No PDF binary content or authorized document reader was provided',
      );
      await this.markExtractionFailed(
        version.id,
        operation.id,
        errorCode,
        errorMessage,
      );

      return {
        status: 'failed',
        materialId: material.id,
        versionId: version.id,
        versionNumber: version.versionNumber,
        versionStatus: 'FAILED',
        operationId: operation.id,
        operationStatus: 'FAILED',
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

      if (rawResult.status !== 'extracted') {
        const errorCode: PdfExtractionErrorCode =
          rawResult.error?.code ?? 'PDF_EXTRACTION_FAILED';
        const errorMessage = sanitizeErrorMessage(
          rawResult.error?.message ?? 'PDF content extraction failed',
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
          versionStatus: 'FAILED',
          operationId: operation.id,
          operationStatus: 'FAILED',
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
          status: 'READY',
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
            orderBy: { ordinal: 'asc' },
          },
        },
      });

      const completedAt = this.clock.now();
      await this.prisma.processingOperation.update({
        where: { id: operation.id },
        data: {
          status: 'SUCCEEDED',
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
              `corr-${operation.id}`,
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
        status: 'extracted',
        materialId: material.id,
        versionId: updatedVersion.id,
        versionNumber: updatedVersion.versionNumber,
        versionStatus: 'READY',
        operationId: operation.id,
        operationStatus: 'SUCCEEDED',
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
          : 'Unexpected error while persisting PDF extraction',
      );
      await this.markExtractionFailed(
        version.id,
        operation.id,
        'PDF_EXTRACTION_FAILED',
        errorMessage,
      );

      return {
        status: 'failed',
        materialId: material.id,
        versionId: version.id,
        versionNumber: version.versionNumber,
        versionStatus: 'FAILED',
        operationId: operation.id,
        operationStatus: 'FAILED',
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
          code: 'PDF_EXTRACTION_FAILED',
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
        unavailableReason:
          'No PDF binary content or authorized document reader was provided',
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
            : 'Authorized PDF content could not be read from document storage',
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
        data: { status: 'FAILED' },
      });
      await this.prisma.processingOperation.update({
        where: { id: operationId },
        data: {
          status: 'FAILED',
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
      code: 'INVALID_IMPORT_SOURCE',
      message: 'Persisted material source is missing',
    });
  }

  const documentId = source.reference?.trim();
  if (!documentId) {
    throw new UnprocessableEntityException({
      code: 'INVALID_IMPORT_SOURCE',
      message: 'Persisted material source reference is missing',
    });
  }

  if (!isPlainObject(source.metadata)) {
    throw new UnprocessableEntityException({
      code: 'INVALID_IMPORT_METADATA',
      message: 'Persisted material source metadata is missing or invalid',
    });
  }

  const { format, mediaType, extension, declaredMetadata } = source.metadata;
  const labelIsPdf =
    typeof source.label === 'string' &&
    source.label.trim().toLowerCase() === 'pdf';
  const formatIsPdf = format === 'pdf';
  const mediaTypeMatches =
    mediaType === undefined || mediaType === PDF_MEDIA_TYPE;
  const extensionMatches = extension === undefined || extension === '.pdf';

  if (
    !formatIsPdf ||
    !mediaTypeMatches ||
    !extensionMatches ||
    (source.label !== null && !labelIsPdf)
  ) {
    throw new UnprocessableEntityException({
      code: 'MATERIAL_NOT_PDF',
      message: 'Material source is not a validated PDF document',
    });
  }

  const normalizedDeclared = isPlainObject(declaredMetadata)
    ? declaredMetadata
    : null;

  if (normalizedDeclared?.corrupted === true) {
    throw new UnprocessableEntityException({
      code: 'CORRUPTED_DOCUMENT',
      message: 'Corrupted documents cannot be extracted',
    });
  }

  if (
    normalizedDeclared?.encrypted === true ||
    normalizedDeclared?.passwordProtected === true
  ) {
    throw new UnprocessableEntityException({
      code: 'DOCUMENT_PROTECTED',
      message: 'Encrypted or password-protected documents are not supported',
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
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
    value,
  );
}

function sanitizeErrorMessage(message: string): string {
  const normalized = message.trim();
  if (normalized.length === 0) {
    return 'PDF content extraction failed';
  }
  return normalized.slice(0, MAX_ERROR_MESSAGE_LENGTH);
}

function toInputJson(value: PdfSourceLocator): Prisma.InputJsonValue {
  return JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
}
