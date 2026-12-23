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
  LEGACY_XLS_MEDIA_TYPES,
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
import { XLSX_MEDIA_TYPE } from '../domain/import-validation.js';
import { calculateOperationRetentionUntil } from '../infrastructure/import-worker.service.js';
import { extractXlsxContent } from '../domain/xlsx-parser.js';
import {
  SYNCNOTES_XLSX_DOCUMENT_READER,
  XLSX_FORMULA_POLICY,
} from '../domain/xlsx-extraction.types.js';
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
  ExtractedXlsxSheet,
  ExtractMaterialXlsxInput,
  PersistedXlsxBlock,
  RawXlsxExtractionResult,
  XlsxDocumentReader,
  XlsxExtractionErrorCode,
  XlsxExtractionOptions,
  XlsxMaterialExtractionResult,
  XlsxSourceLocator,
} from '../domain/xlsx-extraction.types.js';

@Injectable()
export class XlsxExtractionService {
  private readonly logger = new Logger(XlsxExtractionService.name);
  private readonly clock: SyncnotesClock;
  private readonly eventPublisher: SyncnotesDomainEventPublisher;

  constructor(
    private readonly prisma: PrismaService,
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
      const errorCode: XlsxExtractionErrorCode =
        SyncnotesErrorCode.XLSX_DOCUMENT_UNAVAILABLE;
      const errorMessage = sanitizeErrorMessage(
        resolvedBinary.unavailableReason ??
          SyncnotesErrorMessage.XLSX_BINARY_UNAVAILABLE,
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
        subjectId,
        periodId,
        versionId: version.id,
        versionNumber: version.versionNumber,
        versionStatus: MaterialVersionStatus.FAILED,
        operationId: operation.id,
        operationStatus: OperationStatus.FAILED,
        documentId: validatedSource.documentId,
        checksum: null,
        title: material.title,
        formulaPolicy: XLSX_FORMULA_POLICY,
        sheetCount: 0,
        sheets: [],
        emptySheets: [],
        totalRows: 0,
        totalCells: 0,
        totalFormulas: 0,
        blocks: [],
        requiresReview: false,
        warnings: [],
        error: {
          code: errorCode,
          message: errorMessage,
        },
      };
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
        const errorMessage = sanitizeErrorMessage(
          rawResult.error?.message ??
            SyncnotesErrorMessage.XLSX_EXTRACTION_FAILED,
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
          subjectId,
          periodId,
          versionId: version.id,
          versionNumber: version.versionNumber,
          versionStatus: MaterialVersionStatus.FAILED,
          operationId: operation.id,
          operationStatus: OperationStatus.FAILED,
          documentId: validatedSource.documentId,
          checksum,
          title: rawResult.title,
          formulaPolicy: rawResult.formulaPolicy,
          sheetCount: rawResult.sheetCount,
          sheets: rawResult.sheets,
          emptySheets: rawResult.emptySheets,
          totalRows: rawResult.totalRows,
          totalCells: rawResult.totalCells,
          totalFormulas: rawResult.totalFormulas,
          blocks: [],
          requiresReview: rawResult.requiresReview,
          warnings: rawResult.warnings,
          error: {
            code: errorCode,
            message: errorMessage,
          },
        };
      }

      const enrichedSheets: ExtractedXlsxSheet[] = rawResult.sheets.map(
        (sheet) => ({
          ...sheet,
          blocks: sheet.blocks.map((block) => ({
            ...block,
            sourceLocator: {
              ...block.sourceLocator,
              materialId: material.id,
              versionNumber: version.versionNumber,
              subjectId,
              periodId,
            },
          })),
        }),
      );

      const blocksToPersist = rawResult.blocks.map((block, ordinal) => {
        const sourceLocator: XlsxSourceLocator = {
          ...block.sourceLocator,
          materialId: material.id,
          versionNumber: version.versionNumber,
          subjectId,
          periodId,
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
        `XLSX extraction completion for material ${material.id} v${updatedVersion.versionNumber}`,
      );

      const persistedBlocks: PersistedXlsxBlock[] = updatedVersion.blocks.map(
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
        subjectId,
        periodId,
        versionId: updatedVersion.id,
        versionNumber: updatedVersion.versionNumber,
        versionStatus: MaterialVersionStatus.READY,
        operationId: operation.id,
        operationStatus: OperationStatus.SUCCEEDED,
        documentId: validatedSource.documentId,
        checksum,
        title: rawResult.title,
        formulaPolicy: rawResult.formulaPolicy,
        sheetCount: rawResult.sheetCount,
        sheets: enrichedSheets,
        emptySheets: rawResult.emptySheets,
        totalRows: rawResult.totalRows,
        totalCells: rawResult.totalCells,
        totalFormulas: rawResult.totalFormulas,
        blocks: persistedBlocks,
        requiresReview: rawResult.requiresReview,
        warnings: rawResult.warnings,
        error: null,
      };
    } catch (error) {
      const errorMessage = sanitizeErrorMessage(
        error instanceof Error && error.message.trim().length > 0
          ? error.message
          : SyncnotesErrorMessage.XLSX_PERSIST_FAILED,
      );
      await this.markExtractionFailed(
        version.id,
        operation.id,
        SyncnotesErrorCode.XLSX_EXTRACTION_FAILED,
        errorMessage,
      );

      return {
        status: SyncnotesPipelineStatus.FAILED,
        materialId: material.id,
        subjectId,
        periodId,
        versionId: version.id,
        versionNumber: version.versionNumber,
        versionStatus: MaterialVersionStatus.FAILED,
        operationId: operation.id,
        operationStatus: OperationStatus.FAILED,
        documentId: validatedSource.documentId,
        checksum,
        title: material.title,
        formulaPolicy: XLSX_FORMULA_POLICY,
        sheetCount: 0,
        sheets: [],
        emptySheets: [],
        totalRows: 0,
        totalCells: 0,
        totalFormulas: 0,
        blocks: [],
        requiresReview: false,
        warnings: [],
        error: {
          code: SyncnotesErrorCode.XLSX_EXTRACTION_FAILED,
          message: errorMessage,
        },
      };
    }
  }

  private async resolveXlsxBinary(
    input: ExtractMaterialXlsxInput,
    materialId: string,
    ownerId: string,
    documentId: string,
  ): Promise<{
    buffer: Buffer | null;
    unavailableReason?: string;
  }> {
    if (input.content !== undefined) {
      return {
        buffer: Buffer.isBuffer(input.content)
          ? input.content
          : Buffer.from(input.content),
      };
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
      return {
        buffer: Buffer.isBuffer(loaded.content)
          ? loaded.content
          : Buffer.from(loaded.content),
      };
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
        `Failed to persist FAILED XLSX extraction state for operation ${operationId}: ${
          persistError instanceof Error ? persistError.message : 'unknown error'
        }`,
      );
    }
  }
}

interface ValidatedPersistedXlsxSource {
  documentId: string;
  declaredMetadata: Record<string, unknown> | null;
}

function validatePersistedXlsxSource(
  source:
    | {
        reference: string | null;
        label: string | null;
        metadata: Prisma.JsonValue | null;
      }
    | undefined,
): ValidatedPersistedXlsxSource {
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

  const { format, mediaType, extension, fileName, declaredMetadata } =
    source.metadata;
  const normalizedFormat =
    typeof format === 'string' ? format.trim().toLowerCase() : undefined;
  const normalizedMediaType =
    typeof mediaType === 'string' ? mediaType.trim().toLowerCase() : undefined;
  const normalizedExtension =
    typeof extension === 'string' ? extension.trim().toLowerCase() : undefined;
  const normalizedFileName =
    typeof fileName === 'string' ? fileName.trim().toLowerCase() : undefined;
  const normalizedLabel =
    typeof source.label === 'string'
      ? source.label.trim().toLowerCase()
      : undefined;

  if (
    normalizedFormat === SyncnotesFormat.XLS ||
    normalizedExtension === SyncnotesExtension.XLS ||
    normalizedExtension === SyncnotesFormat.XLS ||
    normalizedLabel === SyncnotesFormat.XLS ||
    (normalizedMediaType !== undefined &&
      LEGACY_XLS_MEDIA_TYPES.has(normalizedMediaType)) ||
    (normalizedFileName !== undefined &&
      normalizedFileName.endsWith(SyncnotesExtension.XLS))
  ) {
    throw new UnprocessableEntityException({
      code: SyncnotesErrorCode.LEGACY_XLS_NOT_SUPPORTED,
      message: SyncnotesErrorMessage.LEGACY_XLS_NOT_SUPPORTED,
    });
  }

  if (
    normalizedExtension === SyncnotesExtension.XLSM ||
    normalizedExtension === SyncnotesFormat.XLSM ||
    (normalizedMediaType !== undefined &&
      normalizedMediaType.includes('macroenabled')) ||
    (normalizedFileName !== undefined &&
      normalizedFileName.endsWith(SyncnotesExtension.XLSM))
  ) {
    throw new UnprocessableEntityException({
      code: SyncnotesErrorCode.MACROS_NOT_ALLOWED,
      message: SyncnotesErrorMessage.MACROS_NOT_ALLOWED,
    });
  }

  const formatIsXlsx = normalizedFormat === SyncnotesFormat.XLSX;
  const mediaTypeMatches =
    mediaType === undefined || normalizedMediaType === XLSX_MEDIA_TYPE;
  const extensionMatches =
    extension === undefined || normalizedExtension === SyncnotesExtension.XLSX;
  const labelMatches =
    source.label === null || normalizedLabel === SyncnotesFormat.XLSX;

  if (
    !formatIsXlsx ||
    !mediaTypeMatches ||
    !extensionMatches ||
    !labelMatches
  ) {
    throw new UnprocessableEntityException({
      code: SyncnotesErrorCode.MATERIAL_NOT_XLSX,
      message: SyncnotesErrorMessage.MATERIAL_NOT_XLSX,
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

  if (normalizedDeclared?.hasMacros === true) {
    throw new UnprocessableEntityException({
      code: SyncnotesErrorCode.MACROS_NOT_ALLOWED,
      message: SyncnotesErrorMessage.WORKBOOK_MACROS_NOT_ALLOWED,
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
    return SyncnotesErrorMessage.XLSX_EXTRACTION_FAILED;
  }
  return normalized.slice(0, MAX_ERROR_MESSAGE_LENGTH);
}

function toInputJson(value: XlsxSourceLocator): Prisma.InputJsonValue {
  return JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
}
