import {
  Inject,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
  UnprocessableEntityException,
} from '@nestjs/common';
import { MaterialStatus } from '@prisma/client';
import {
  SyncnotesCorrelationPrefix,
  SyncnotesErrorCode,
  SyncnotesErrorMessage,
  SyncnotesPipelineStatus,
  UNKNOWN_ERROR_MESSAGE,
} from '../syncnotes.constants.js';
import { ExtractionRepository } from '../infrastructure/persistence/extraction.repository.js';
import { extractPdfContent } from '../domain/pdf-parser.js';
import { applyOcrPages } from '../domain/pdf/pdf-ocr.js';
import { GeminiOcrClient } from '../infrastructure/gemini-ocr.client.js';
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
  ExtractMaterialPdfInput,
  PdfDocumentReader,
  PdfExtractionErrorCode,
  PdfExtractionOptions,
  PdfMaterialExtractionResult,
  RawPdfExtractionResult,
} from '../domain/pdf-extraction.types.js';
import {
  assertMaterialOwnership,
  assertValidMaterialId,
  computeSha256Checksum,
  sanitizeExtractionErrorMessage,
  toBuffer,
} from './extraction/extraction-common.helpers.js';
import {
  buildPdfBlocksToPersist,
  buildPdfFailureResult,
  buildPdfSuccessResult,
  enrichPdfPages,
  mapPersistedPdfBlocks,
  validatePersistedPdfSource,
} from './extraction/pdf-extraction.helpers.js';

@Injectable()
export class PdfExtractionService {
  private readonly logger = new Logger(PdfExtractionService.name);
  private readonly clock: SyncnotesClock;
  private readonly eventPublisher: SyncnotesDomainEventPublisher;

  constructor(
    private readonly extractionRepository: ExtractionRepository,
    @Optional()
    @Inject(SYNCNOTES_PDF_DOCUMENT_READER)
    private readonly documentReader?: PdfDocumentReader,
    @Optional()
    @Inject(SYNCNOTES_DOMAIN_EVENT_PUBLISHER)
    eventPublisher?: SyncnotesDomainEventPublisher,
    @Optional()
    @Inject(SYNCNOTES_CLOCK)
    clock?: SyncnotesClock,
    @Optional()
    private readonly ocrClient?: GeminiOcrClient,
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
    const materialId = assertValidMaterialId(input.materialId);

    const material =
      await this.extractionRepository.findMaterialForExtraction(materialId);

    if (!material) {
      throw new NotFoundException({
        code: SyncnotesErrorCode.MATERIAL_NOT_FOUND,
        message: SyncnotesErrorMessage.MATERIAL_NOT_FOUND,
      });
    }

    assertMaterialOwnership(material.owner, input.ownerId);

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
    const checksum = computeSha256Checksum(resolvedBinary.buffer);

    const version = await this.extractionRepository.createProcessingVersion({
      materialId: material.id,
      versionNumber: nextVersionNumber,
      checksum,
    });

    const operation = await this.extractionRepository.createExtractOperation({
      materialId: material.id,
      versionId: version.id,
    });

    if (!resolvedBinary.buffer) {
      const errorCode: PdfExtractionErrorCode =
        SyncnotesErrorCode.PDF_DOCUMENT_UNAVAILABLE;
      const errorMessage = sanitizeExtractionErrorMessage(
        resolvedBinary.unavailableReason ??
          SyncnotesErrorMessage.PDF_BINARY_UNAVAILABLE,
        SyncnotesErrorMessage.PDF_EXTRACTION_FAILED,
      );
      await this.markExtractionFailed(
        version.id,
        operation.id,
        errorCode,
        errorMessage,
      );

      return buildPdfFailureResult({
        status: SyncnotesPipelineStatus.FAILED,
        materialId: material.id,
        versionId: version.id,
        versionNumber: version.versionNumber,
        operationId: operation.id,
        documentId: validatedSource.documentId,
        checksum: null,
        title: material.title,
        errorCode,
        errorMessage,
      });
    }

    try {
      const parsedResult = extractPdfContent(resolvedBinary.buffer, {
        documentId: validatedSource.documentId,
        fallbackTitle: material.title,
        maxPages: input.maxPages,
        minExtractableChars: input.minExtractableChars,
        declaredMetadata: validatedSource.declaredMetadata,
        requiresOcr: input.requiresOcr ?? resolvedBinary.requiresOcr,
      });
      const rawResult = await this.readScannedPages(
        parsedResult,
        resolvedBinary.buffer,
        validatedSource.documentId,
      );

      if (rawResult.status !== SyncnotesPipelineStatus.EXTRACTED) {
        const errorCode: PdfExtractionErrorCode =
          rawResult.error?.code ?? SyncnotesErrorCode.PDF_EXTRACTION_FAILED;
        const errorMessage = sanitizeExtractionErrorMessage(
          rawResult.error?.message ??
            SyncnotesErrorMessage.PDF_EXTRACTION_FAILED,
          SyncnotesErrorMessage.PDF_EXTRACTION_FAILED,
        );
        await this.markExtractionFailed(
          version.id,
          operation.id,
          errorCode,
          errorMessage,
        );

        return buildPdfFailureResult({
          status: rawResult.status,
          materialId: material.id,
          versionId: version.id,
          versionNumber: version.versionNumber,
          operationId: operation.id,
          documentId: validatedSource.documentId,
          checksum,
          title: rawResult.title,
          errorCode,
          errorMessage,
          raw: rawResult,
        });
      }

      const enrichedPages = enrichPdfPages(
        rawResult.pages,
        material.id,
        version.versionNumber,
      );
      const blocksToPersist = buildPdfBlocksToPersist(
        rawResult.blocks,
        material.id,
        version.versionNumber,
      );

      const updatedVersion =
        await this.extractionRepository.markVersionReadyWithBlocks(
          version.id,
          blocksToPersist,
        );

      const completedAt = this.clock.now();
      await this.extractionRepository.markOperationSucceeded(
        operation.id,
        completedAt,
      );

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

      return buildPdfSuccessResult({
        materialId: material.id,
        versionId: updatedVersion.id,
        versionNumber: updatedVersion.versionNumber,
        operationId: operation.id,
        documentId: validatedSource.documentId,
        checksum,
        rawResult,
        pages: enrichedPages,
        blocks: mapPersistedPdfBlocks(updatedVersion.blocks, blocksToPersist),
      });
    } catch (error) {
      const errorMessage = sanitizeExtractionErrorMessage(
        error instanceof Error && error.message.trim().length > 0
          ? error.message
          : SyncnotesErrorMessage.PDF_PERSIST_FAILED,
        SyncnotesErrorMessage.PDF_EXTRACTION_FAILED,
      );
      await this.markExtractionFailed(
        version.id,
        operation.id,
        SyncnotesErrorCode.PDF_EXTRACTION_FAILED,
        errorMessage,
      );

      return buildPdfFailureResult({
        status: SyncnotesPipelineStatus.FAILED,
        materialId: material.id,
        versionId: version.id,
        versionNumber: version.versionNumber,
        operationId: operation.id,
        documentId: validatedSource.documentId,
        checksum,
        title: material.title,
        errorCode: SyncnotesErrorCode.PDF_EXTRACTION_FAILED,
        errorMessage,
      });
    }
  }

  /** Reads a scanned PDF; when it cannot, the document stays marked as needing OCR. */
  private async readScannedPages(
    result: RawPdfExtractionResult,
    pdf: Buffer,
    documentId: string,
  ): Promise<RawPdfExtractionResult> {
    if (!result.ocrRequired || !this.ocrClient?.canRead(pdf)) {
      return result;
    }
    try {
      return applyOcrPages(
        result,
        await this.ocrClient.readPages(pdf),
        documentId,
      );
    } catch (error) {
      const detail =
        error instanceof Error ? error.message : UNKNOWN_ERROR_MESSAGE;
      this.logger.warn(`Scanned PDF could not be read: ${detail}`);
      return result;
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
        buffer: toBuffer(input.content),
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
        buffer: toBuffer(loaded.content),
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
      await this.extractionRepository.markVersionFailed(versionId);
      await this.extractionRepository.markOperationFailed(
        operationId,
        errorCode,
        errorMessage,
      );
    } catch (persistError) {
      const detail =
        persistError instanceof Error
          ? persistError.message
          : UNKNOWN_ERROR_MESSAGE;
      this.logger.error(
        `Failed to persist FAILED PDF extraction state for operation ${operationId}: ${detail}`,
      );
    }
  }
}
