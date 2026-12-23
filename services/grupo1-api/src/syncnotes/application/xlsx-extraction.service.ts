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
import { extractXlsxContent } from '../domain/xlsx-parser.js';
import { SYNCNOTES_XLSX_DOCUMENT_READER } from '../domain/xlsx-extraction.types.js';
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
  ExtractMaterialXlsxInput,
  RawXlsxExtractionResult,
  XlsxDocumentReader,
  XlsxExtractionErrorCode,
  XlsxExtractionOptions,
  XlsxMaterialExtractionResult,
} from '../domain/xlsx-extraction.types.js';
import {
  assertMaterialOwnership,
  assertValidMaterialId,
  computeSha256Checksum,
  sanitizeExtractionErrorMessage,
  toBuffer,
} from './extraction/extraction-common.helpers.js';
import {
  buildXlsxBlocksToPersist,
  buildXlsxFailureResult,
  buildXlsxSuccessResult,
  enrichXlsxSheets,
  mapPersistedXlsxBlocks,
  validatePersistedXlsxSource,
} from './extraction/xlsx-extraction.helpers.js';

@Injectable()
export class XlsxExtractionService {
  private readonly logger = new Logger(XlsxExtractionService.name);
  private readonly clock: SyncnotesClock;
  private readonly eventPublisher: SyncnotesDomainEventPublisher;

  constructor(
    private readonly extractionRepository: ExtractionRepository,
    @Optional()
    @Inject(SYNCNOTES_XLSX_DOCUMENT_READER)
    private readonly documentReader?: XlsxDocumentReader,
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
   * Pure, decoupled XLSX extraction without persistence side effects.
   */
  extractFromBuffer(
    content: Buffer | Uint8Array,
    options?: XlsxExtractionOptions,
  ): RawXlsxExtractionResult {
    return extractXlsxContent(content, options);
  }

  /**
   * Extracts structured XLSX content for an already-validated SyncNotes material,
   * persisting a new `MaterialVersion`, `ContentBlock` records with `sourceLocator`
   * (sheet, row, cell, range, material, version, subject, and period traceability),
   * and an `EXTRACT` `ProcessingOperation`.
   */
  async extractMaterialXlsx(
    input: ExtractMaterialXlsxInput,
  ): Promise<XlsxMaterialExtractionResult> {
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
        message: SyncnotesErrorMessage.MATERIAL_NOT_ACTIVE_XLSX,
      });
    }

    const subjectId = material.subjectId?.trim();
    const periodId = material.periodId?.trim();
    if (!subjectId || !periodId) {
      throw new UnprocessableEntityException({
        code: SyncnotesErrorCode.MISSING_ACADEMIC_ASSOCIATION,
        message: SyncnotesErrorMessage.MISSING_ACADEMIC_ASSOCIATION,
      });
    }

    const validatedSource = validatePersistedXlsxSource(material.sources[0]);
    const nextVersionNumber = (material.versions[0]?.versionNumber ?? 0) + 1;
    const resolvedBinary = await this.resolveXlsxBinary(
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
      const errorCode: XlsxExtractionErrorCode =
        SyncnotesErrorCode.XLSX_DOCUMENT_UNAVAILABLE;
      const errorMessage = sanitizeExtractionErrorMessage(
        resolvedBinary.unavailableReason ??
          SyncnotesErrorMessage.XLSX_BINARY_UNAVAILABLE,
        SyncnotesErrorMessage.XLSX_EXTRACTION_FAILED,
      );
      await this.markExtractionFailed(
        version.id,
        operation.id,
        errorCode,
        errorMessage,
      );

      return buildXlsxFailureResult({
        status: SyncnotesPipelineStatus.FAILED,
        materialId: material.id,
        subjectId,
        periodId,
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
      const rawResult = extractXlsxContent(resolvedBinary.buffer, {
        documentId: validatedSource.documentId,
        fallbackTitle: material.title,
        subjectId,
        periodId,
        maxSheets: input.maxSheets,
        maxUncompressedBytes: input.maxUncompressedBytes,
        declaredMetadata: validatedSource.declaredMetadata,
      });

      if (rawResult.status !== SyncnotesPipelineStatus.EXTRACTED) {
        const errorCode: XlsxExtractionErrorCode =
          rawResult.error?.code ?? SyncnotesErrorCode.XLSX_EXTRACTION_FAILED;
        const errorMessage = sanitizeExtractionErrorMessage(
          rawResult.error?.message ??
            SyncnotesErrorMessage.XLSX_EXTRACTION_FAILED,
          SyncnotesErrorMessage.XLSX_EXTRACTION_FAILED,
        );
        await this.markExtractionFailed(
          version.id,
          operation.id,
          errorCode,
          errorMessage,
        );

        return buildXlsxFailureResult({
          status: rawResult.status,
          materialId: material.id,
          subjectId,
          periodId,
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

      const traceability = {
        materialId: material.id,
        versionNumber: version.versionNumber,
        subjectId,
        periodId,
      };
      const enrichedSheets = enrichXlsxSheets(rawResult.sheets, traceability);
      const blocksToPersist = buildXlsxBlocksToPersist(
        rawResult.blocks,
        traceability,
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
        `XLSX extraction completion for material ${material.id} v${updatedVersion.versionNumber}`,
      );

      return buildXlsxSuccessResult({
        materialId: material.id,
        subjectId,
        periodId,
        versionId: updatedVersion.id,
        versionNumber: updatedVersion.versionNumber,
        operationId: operation.id,
        documentId: validatedSource.documentId,
        checksum,
        rawResult,
        sheets: enrichedSheets,
        blocks: mapPersistedXlsxBlocks(updatedVersion.blocks, blocksToPersist),
      });
    } catch (error) {
      const errorMessage = sanitizeExtractionErrorMessage(
        error instanceof Error && error.message.trim().length > 0
          ? error.message
          : SyncnotesErrorMessage.XLSX_PERSIST_FAILED,
        SyncnotesErrorMessage.XLSX_EXTRACTION_FAILED,
      );
      await this.markExtractionFailed(
        version.id,
        operation.id,
        SyncnotesErrorCode.XLSX_EXTRACTION_FAILED,
        errorMessage,
      );

      return buildXlsxFailureResult({
        status: SyncnotesPipelineStatus.FAILED,
        materialId: material.id,
        subjectId,
        periodId,
        versionId: version.id,
        versionNumber: version.versionNumber,
        operationId: operation.id,
        documentId: validatedSource.documentId,
        checksum,
        title: material.title,
        errorCode: SyncnotesErrorCode.XLSX_EXTRACTION_FAILED,
        errorMessage,
      });
    }
  }

  private async resolveXlsxBinary(
    input: ExtractMaterialXlsxInput,
    materialId: string,
    ownerId: string,
    documentId: string,
  ): Promise<{ buffer: Buffer | null; unavailableReason?: string }> {
    if (input.content !== undefined) {
      return { buffer: toBuffer(input.content) };
    }

    if (!this.documentReader) {
      return {
        buffer: null,
        unavailableReason: SyncnotesErrorMessage.XLSX_BINARY_UNAVAILABLE,
      };
    }

    try {
      const loaded = await this.documentReader.readXlsx({
        documentId,
        ownerId,
        materialId,
      });
      return { buffer: toBuffer(loaded.content) };
    } catch (error) {
      return {
        buffer: null,
        unavailableReason:
          error instanceof Error && error.message.trim().length > 0
            ? error.message
            : SyncnotesErrorMessage.XLSX_READ_FAILED,
      };
    }
  }

  private async markExtractionFailed(
    versionId: string,
    operationId: string,
    errorCode: XlsxExtractionErrorCode,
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
        `Failed to persist FAILED XLSX extraction state for operation ${operationId}: ${detail}`,
      );
    }
  }
}
