import { Inject, Injectable, Optional } from '@nestjs/common';
import {
  MaterialVersionStatus,
  OperationStatus,
  OperationType,
} from '@prisma/client';
import { ContentNormalizationService } from './application/content-normalization.service.js';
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

    if (format === 'md') {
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
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
