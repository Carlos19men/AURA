import { Inject, Injectable, Optional } from '@nestjs/common';
import {
  ContentBlockType,
  MaterialVersionStatus,
  OperationStatus,
  OperationType,
  Prisma,
} from '@prisma/client';
import { createHash } from 'node:crypto';
import { ContentNormalizationService } from './application/content-normalization.service.js';
import {
  parseMarkdownBlocks,
  type MarkdownContentBlock,
} from './domain/markdown-parser.js';
import {
  SyncnotesErrorCode,
  SyncnotesErrorMessage,
  SyncnotesFormat,
} from './syncnotes.constants.js';
import {
  SyncnotesImportJobContext,
  SyncnotesImportJobExecutor,
  SyncnotesProcessingError,
  defaultExecuteImportJob,
} from './infrastructure/import-worker.service.js';
import { PrismaService } from './infrastructure/prisma.service.js';
import { PdfExtractionService } from './application/pdf-extraction.service.js';
import {
  SYNCNOTES_PDF_DOCUMENT_READER,
  type PdfDocumentReader,
} from './domain/pdf-extraction.types.js';
import { XlsxExtractionService } from './application/xlsx-extraction.service.js';
import {
  SYNCNOTES_XLSX_DOCUMENT_READER,
  type XlsxDocumentReader,
} from './domain/xlsx-extraction.types.js';

@Injectable()
export class SyncnotesImportPipelineExecutor
  implements SyncnotesImportJobExecutor
{
  constructor(
    private readonly pdfExtraction: PdfExtractionService,
    private readonly xlsxExtraction: XlsxExtractionService,
    private readonly contentNormalization: ContentNormalizationService,
    @Optional()
    @Inject(SYNCNOTES_PDF_DOCUMENT_READER)
    private readonly pdfReader?: PdfDocumentReader,
    @Optional()
    @Inject(SYNCNOTES_XLSX_DOCUMENT_READER)
    private readonly xlsxReader?: XlsxDocumentReader,
    @Optional()
    private readonly prisma?: PrismaService,
  ) {}

  async execute(context: SyncnotesImportJobContext): Promise<void> {
    await defaultExecuteImportJob(context);

    const metadata = isPlainObject(context.source.metadata)
      ? context.source.metadata
      : null;
    const format = metadata?.format;

    if (format !== 'pdf' && format !== 'xlsx' && format !== 'md') {
      return;
    }

    if (format === SyncnotesFormat.MD) {
      await this.executeMarkdownImport(context);
      return;
    }

    if (
      this.prisma &&
      typeof this.prisma.materialVersion?.findFirst === 'function'
    ) {
      const existingNormalized = await this.prisma.materialVersion.findFirst({
        where: {
          materialId: context.materialId,
          status: MaterialVersionStatus.READY,
          operations: {
            some: {
              operationType: OperationType.NORMALIZE,
              status: OperationStatus.SUCCEEDED,
            },
          },
        },
        select: { id: true },
      });
      if (existingNormalized) {
        return;
      }

      const existingExtracted = await this.prisma.materialVersion.findFirst({
        where: {
          materialId: context.materialId,
          status: MaterialVersionStatus.READY,
          operations: {
            some: {
              operationType: OperationType.EXTRACT,
              status: OperationStatus.SUCCEEDED,
            },
          },
        },
        orderBy: { versionNumber: 'desc' },
        select: { id: true },
      });
      if (existingExtracted) {
        const normalized =
          await this.contentNormalization.normalizeMaterialVersion({
            materialId: context.materialId,
            ownerId: context.ownerId,
            sourceVersionId: existingExtracted.id,
          });
        if (normalized.status !== 'normalized') {
          throw new SyncnotesProcessingError(
            normalized.error?.code ?? 'NORMALIZATION_FAILED',
            normalized.error?.message ??
              `${format.toUpperCase()} normalization failed`,
          );
        }
        return;
      }
    }

    if (format === 'pdf') {
      if (!this.pdfReader) {
        throw new SyncnotesProcessingError(
          'PDF_DOCUMENT_UNAVAILABLE',
          'PDF document reader is not configured',
        );
      }

      const extraction = await this.pdfExtraction.extractMaterialPdf({
        materialId: context.materialId,
        ownerId: context.ownerId,
      });
      if (extraction.status !== 'extracted') {
        throw new SyncnotesProcessingError(
          extraction.error?.code ?? 'PDF_EXTRACTION_FAILED',
          extraction.error?.message ?? 'PDF content extraction failed',
        );
      }

      const normalized =
        await this.contentNormalization.normalizeMaterialVersion({
          materialId: context.materialId,
          ownerId: context.ownerId,
          sourceVersionId: extraction.versionId,
        });
      if (normalized.status !== 'normalized') {
        throw new SyncnotesProcessingError(
          normalized.error?.code ?? 'NORMALIZATION_FAILED',
          normalized.error?.message ?? 'PDF normalization failed',
        );
      }
      return;
    }

    if (format === 'xlsx') {
      if (!this.xlsxReader) {
        throw new SyncnotesProcessingError(
          'XLSX_DOCUMENT_UNAVAILABLE',
          'XLSX document reader is not configured',
        );
      }

      const extraction = await this.xlsxExtraction.extractMaterialXlsx({
        materialId: context.materialId,
        ownerId: context.ownerId,
      });
      if (extraction.status !== 'extracted') {
        throw new SyncnotesProcessingError(
          extraction.error?.code ?? 'XLSX_EXTRACTION_FAILED',
          extraction.error?.message ?? 'XLSX content extraction failed',
        );
      }

      const normalized =
        await this.contentNormalization.normalizeMaterialVersion({
          materialId: context.materialId,
          ownerId: context.ownerId,
          sourceVersionId: extraction.versionId,
        });
      if (normalized.status !== 'normalized') {
        throw new SyncnotesProcessingError(
          normalized.error?.code ?? 'NORMALIZATION_FAILED',
          normalized.error?.message ?? 'XLSX normalization failed',
        );
      }
    }
  }

  private async executeMarkdownImport(
    context: SyncnotesImportJobContext,
  ): Promise<void> {
    const reader = this.pdfReader as
      | (PdfDocumentReader & {
          readMarkdown?: (request: {
            documentId: string;
            ownerId: string;
            materialId: string;
          }) => Promise<{ content: Buffer }>;
        })
      | undefined;

    if (!reader?.readMarkdown) {
      throw new SyncnotesProcessingError(
        SyncnotesErrorCode.MARKDOWN_DOCUMENT_UNAVAILABLE,
        SyncnotesErrorMessage.MARKDOWN_DOCUMENT_UNAVAILABLE,
      );
    }

    const documentId = context.source.reference?.trim();
    if (!documentId) {
      throw new SyncnotesProcessingError(
        SyncnotesErrorCode.INVALID_IMPORT_SOURCE,
        SyncnotesErrorMessage.INVALID_IMPORT_SOURCE_REF_MISSING,
      );
    }

    const payload = await reader.readMarkdown({
      documentId,
      ownerId: context.ownerId,
      materialId: context.materialId,
    });
    const content = Buffer.isBuffer(payload.content)
      ? payload.content
      : Buffer.from(payload.content);
    const parsed = parseMarkdownBlocks(content.toString('utf8'));
    if (parsed.length === 0) {
      throw new SyncnotesProcessingError(
        SyncnotesErrorCode.MARKDOWN_EXTRACTION_FAILED,
        SyncnotesErrorMessage.MARKDOWN_EXTRACTION_FAILED,
      );
    }

    if (!this.prisma) {
      return;
    }

    const latestVersion =
      typeof this.prisma.materialVersion?.findFirst === 'function'
        ? await this.prisma.materialVersion.findFirst({
            where: { materialId: context.materialId },
            orderBy: { versionNumber: 'desc' },
            select: { versionNumber: true },
          })
        : null;
    const versionNumber = (latestVersion?.versionNumber ?? 0) + 1;
    const checksum = createHash('sha256').update(content).digest('hex');

    await this.prisma.materialVersion.create({
      data: {
        materialId: context.materialId,
        versionNumber,
        status: MaterialVersionStatus.READY,
        checksum,
        blocks: {
          create: parsed.map((block, ordinal) =>
            mapMarkdownBlockToCreateInput(block, ordinal),
          ),
        },
      },
    });
  }
}

function mapMarkdownBlockToCreateInput(
  block: MarkdownContentBlock,
  ordinal: number,
): {
  ordinal: number;
  blockType: ContentBlockType;
  text: string;
  sourceLocator: Prisma.InputJsonValue;
} {
  const blockType =
    block.kind === 'code'
      ? ContentBlockType.CODE
      : block.kind === 'formula'
        ? ContentBlockType.FORMULA
        : ContentBlockType.TEXT;

  return {
    ordinal,
    blockType,
    text: block.text,
    sourceLocator: {
      format: SyncnotesFormat.MD,
      kind: block.kind,
      headingPath: block.headingPath,
      ...(block.headingLevel !== undefined
        ? { headingLevel: block.headingLevel }
        : {}),
      ...(block.language !== undefined ? { language: block.language } : {}),
    },
  };
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
