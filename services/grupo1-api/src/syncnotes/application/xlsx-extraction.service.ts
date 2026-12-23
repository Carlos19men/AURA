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

const MAX_ERROR_MESSAGE_LENGTH = 500;
const LEGACY_XLS_MEDIA_TYPES = new Set([
  'application/vnd.ms-excel',
  'application/msexcel',
  'application/x-msexcel',
]);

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
        message: 'Material is not active for XLSX extraction',
      });
    }

    const subjectId = material.subjectId?.trim();
    const periodId = material.periodId?.trim();
    if (!subjectId || !periodId) {
      throw new UnprocessableEntityException({
        code: 'MISSING_ACADEMIC_ASSOCIATION',
        message:
          'Study material must preserve subjectId and periodId association before XLSX extraction',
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
      const errorCode: XlsxExtractionErrorCode = 'XLSX_DOCUMENT_UNAVAILABLE';
      const errorMessage = sanitizeErrorMessage(
        resolvedBinary.unavailableReason ??
          'No XLSX binary content or authorized document reader was provided',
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
        subjectId,
        periodId,
        versionId: version.id,
        versionNumber: version.versionNumber,
        versionStatus: 'FAILED',
        operationId: operation.id,
        operationStatus: 'FAILED',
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

      if (rawResult.status !== 'extracted') {
        const errorCode: XlsxExtractionErrorCode =
          rawResult.error?.code ?? 'XLSX_EXTRACTION_FAILED';
        const errorMessage = sanitizeErrorMessage(
          rawResult.error?.message ?? 'XLSX content extraction failed',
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
          versionStatus: 'FAILED',
          operationId: operation.id,
          operationStatus: 'FAILED',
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
        status: 'extracted',
        materialId: material.id,
        subjectId,
        periodId,
        versionId: updatedVersion.id,
        versionNumber: updatedVersion.versionNumber,
        versionStatus: 'READY',
        operationId: operation.id,
        operationStatus: 'SUCCEEDED',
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
          : 'Unexpected error while persisting XLSX extraction',
      );
      await this.markExtractionFailed(
        version.id,
        operation.id,
        'XLSX_EXTRACTION_FAILED',
        errorMessage,
      );

      return {
        status: 'failed',
        materialId: material.id,
        subjectId,
        periodId,
        versionId: version.id,
        versionNumber: version.versionNumber,
        versionStatus: 'FAILED',
        operationId: operation.id,
        operationStatus: 'FAILED',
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
          code: 'XLSX_EXTRACTION_FAILED',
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
        unavailableReason:
          'No XLSX binary content or authorized document reader was provided',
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
            : 'Authorized XLSX content could not be read from document storage',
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
    normalizedFormat === 'xls' ||
    normalizedExtension === '.xls' ||
    normalizedExtension === 'xls' ||
    normalizedLabel === 'xls' ||
    (normalizedMediaType !== undefined &&
      LEGACY_XLS_MEDIA_TYPES.has(normalizedMediaType)) ||
    (normalizedFileName !== undefined && normalizedFileName.endsWith('.xls'))
  ) {
    throw new UnprocessableEntityException({
      code: 'LEGACY_XLS_NOT_SUPPORTED',
      message: 'Legacy .xls workbooks are not supported; only .xlsx is allowed',
    });
  }

  if (
    normalizedExtension === '.xlsm' ||
    normalizedExtension === 'xlsm' ||
    (normalizedMediaType !== undefined &&
      normalizedMediaType.includes('macroenabled')) ||
    (normalizedFileName !== undefined && normalizedFileName.endsWith('.xlsm'))
  ) {
    throw new UnprocessableEntityException({
      code: 'MACROS_NOT_ALLOWED',
      message: 'Macro-enabled workbooks are not allowed',
    });
  }

  const formatIsXlsx = normalizedFormat === 'xlsx';
  const mediaTypeMatches =
    mediaType === undefined || normalizedMediaType === XLSX_MEDIA_TYPE;
  const extensionMatches =
    extension === undefined || normalizedExtension === '.xlsx';
  const labelMatches = source.label === null || normalizedLabel === 'xlsx';

  if (
    !formatIsXlsx ||
    !mediaTypeMatches ||
    !extensionMatches ||
    !labelMatches
  ) {
    throw new UnprocessableEntityException({
      code: 'MATERIAL_NOT_XLSX',
      message: 'Material source is not a validated XLSX workbook',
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

  if (normalizedDeclared?.hasMacros === true) {
    throw new UnprocessableEntityException({
      code: 'MACROS_NOT_ALLOWED',
      message: 'Workbooks containing macros are not allowed',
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
    return 'XLSX content extraction failed';
  }
  return normalized.slice(0, MAX_ERROR_MESSAGE_LENGTH);
}

function toInputJson(value: XlsxSourceLocator): Prisma.InputJsonValue {
  return JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
}
