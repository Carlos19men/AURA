import { vi } from 'vitest';
import { MaterialStatus } from '@prisma/client';
import { SyncnotesImportPipelineExecutor } from './import-pipeline-executor.service.js';
import {
  SyncnotesImportJobContext,
  SyncnotesProcessingError,
} from './infrastructure/import-worker.service.js';
import type { PdfExtractionService } from './application/pdf-extraction.service.js';
import type { XlsxExtractionService } from './application/xlsx-extraction.service.js';
import type { ContentNormalizationService } from './application/content-normalization.service.js';
import type { PrismaService } from './infrastructure/prisma.service.js';
import type { PdfDocumentReader } from './domain/pdf-extraction.types.js';
import type { XlsxDocumentReader } from './domain/xlsx-extraction.types.js';

function buildContext(
  format: 'pdf' | 'xlsx',
  overrides?: Partial<SyncnotesImportJobContext>,
): SyncnotesImportJobContext {
  return {
    operationId: '00000000-0000-4000-8000-000000000901',
    materialId: '00000000-0000-4000-8000-000000000001',
    ownerId: '00000000-0000-4000-8000-000000000101',
    subjectId: 'subject-calculo-1',
    periodId: 'period-2026-2',
    materialStatus: MaterialStatus.ACTIVE,
    source: {
      id: '00000000-0000-4000-8000-000000000201',
      reference: `doc-${format}-001`,
      label: format,
      metadata: {
        format,
        fileName: `apuntes.${format}`,
        fileSize: 4096,
        purpose: 'study',
      },
    },
    ...overrides,
  };
}

function createMocks() {
  const pdfExtraction = {
    extractMaterialPdf: vi.fn(),
  } as unknown as PdfExtractionService & {
    extractMaterialPdf: ReturnType<typeof vi.fn>;
  };
  const xlsxExtraction = {
    extractMaterialXlsx: vi.fn(),
  } as unknown as XlsxExtractionService & {
    extractMaterialXlsx: ReturnType<typeof vi.fn>;
  };
  const contentNormalization = {
    normalizeMaterialVersion: vi.fn(),
  } as unknown as ContentNormalizationService & {
    normalizeMaterialVersion: ReturnType<typeof vi.fn>;
  };
  const pdfReader: PdfDocumentReader = {
    readPdf: vi.fn(),
  };
  const xlsxReader: XlsxDocumentReader = {
    readXlsx: vi.fn(),
  };

  return {
    pdfExtraction,
    xlsxExtraction,
    contentNormalization,
    pdfReader,
    xlsxReader,
  };
}

describe('SyncnotesImportPipelineExecutor (SN-19)', () => {
  it('should fail import when no document readers are configured', async () => {
    const mocks = createMocks();
    const executor = new SyncnotesImportPipelineExecutor(
      mocks.pdfExtraction,
      mocks.xlsxExtraction,
      mocks.contentNormalization,
    );

    await expect(executor.execute(buildContext('pdf'))).rejects.toMatchObject({
      code: 'PDF_DOCUMENT_UNAVAILABLE',
    });
    await expect(
      executor.execute(buildContext('xlsx')),
    ).rejects.toMatchObject({ code: 'XLSX_DOCUMENT_UNAVAILABLE' });

    expect(mocks.pdfExtraction.extractMaterialPdf).not.toHaveBeenCalled();
    expect(mocks.xlsxExtraction.extractMaterialXlsx).not.toHaveBeenCalled();
    expect(
      mocks.contentNormalization.normalizeMaterialVersion,
    ).not.toHaveBeenCalled();
  });

  it('chains PDF extraction and normalization when PDF reader is configured', async () => {
    const mocks = createMocks();
    mocks.pdfExtraction.extractMaterialPdf.mockResolvedValue({
      status: 'extracted',
      versionId: 'version-pdf-1',
    });
    mocks.contentNormalization.normalizeMaterialVersion.mockResolvedValue({
      status: 'normalized',
      versionId: 'version-pdf-2',
    });

    const executor = new SyncnotesImportPipelineExecutor(
      mocks.pdfExtraction,
      mocks.xlsxExtraction,
      mocks.contentNormalization,
      mocks.pdfReader,
      undefined,
    );

    const ctx = buildContext('pdf');
    await executor.execute(ctx);

    expect(mocks.pdfExtraction.extractMaterialPdf).toHaveBeenCalledWith({
      materialId: ctx.materialId,
      ownerId: ctx.ownerId,
    });
    expect(
      mocks.contentNormalization.normalizeMaterialVersion,
    ).toHaveBeenCalledWith({
      materialId: ctx.materialId,
      ownerId: ctx.ownerId,
      sourceVersionId: 'version-pdf-1',
    });
  });

  it('propagates PDF extraction and normalization errors as SyncnotesProcessingError', async () => {
    const mocks = createMocks();
    const executor = new SyncnotesImportPipelineExecutor(
      mocks.pdfExtraction,
      mocks.xlsxExtraction,
      mocks.contentNormalization,
      mocks.pdfReader,
      undefined,
    );

    mocks.pdfExtraction.extractMaterialPdf.mockResolvedValueOnce({
      status: 'failed',
      error: { code: 'PDF_CORRUPT', message: 'PDF header is invalid' },
    });

    await expect(executor.execute(buildContext('pdf'))).rejects.toSatisfy(
      (err: unknown) =>
        err instanceof SyncnotesProcessingError &&
        err.code === 'PDF_CORRUPT' &&
        err.message === 'PDF header is invalid',
    );
    expect(
      mocks.contentNormalization.normalizeMaterialVersion,
    ).not.toHaveBeenCalled();

    mocks.pdfExtraction.extractMaterialPdf.mockResolvedValueOnce({
      status: 'extracted',
      versionId: 'version-pdf-1',
    });
    mocks.contentNormalization.normalizeMaterialVersion.mockResolvedValueOnce({
      status: 'insufficient_content',
      error: {
        code: 'NORMALIZATION_INSUFFICIENT_CONTENT',
        message: 'Not enough text',
      },
    });

    await expect(executor.execute(buildContext('pdf'))).rejects.toSatisfy(
      (err: unknown) =>
        err instanceof SyncnotesProcessingError &&
        err.code === 'NORMALIZATION_INSUFFICIENT_CONTENT',
    );
  });

  it('chains XLSX extraction and normalization when XLSX reader is configured', async () => {
    const mocks = createMocks();
    mocks.xlsxExtraction.extractMaterialXlsx.mockResolvedValue({
      status: 'extracted',
      versionId: 'version-xlsx-1',
    });
    mocks.contentNormalization.normalizeMaterialVersion.mockResolvedValue({
      status: 'normalized',
      versionId: 'version-xlsx-2',
    });

    const executor = new SyncnotesImportPipelineExecutor(
      mocks.pdfExtraction,
      mocks.xlsxExtraction,
      mocks.contentNormalization,
      undefined,
      mocks.xlsxReader,
    );

    const ctx = buildContext('xlsx');
    await executor.execute(ctx);

    expect(mocks.xlsxExtraction.extractMaterialXlsx).toHaveBeenCalledWith({
      materialId: ctx.materialId,
      ownerId: ctx.ownerId,
    });
    expect(
      mocks.contentNormalization.normalizeMaterialVersion,
    ).toHaveBeenCalledWith({
      materialId: ctx.materialId,
      ownerId: ctx.ownerId,
      sourceVersionId: 'version-xlsx-1',
    });
  });

  it('propagates XLSX extraction and normalization errors as SyncnotesProcessingError', async () => {
    const mocks = createMocks();
    const executor = new SyncnotesImportPipelineExecutor(
      mocks.pdfExtraction,
      mocks.xlsxExtraction,
      mocks.contentNormalization,
      undefined,
      mocks.xlsxReader,
    );

    mocks.xlsxExtraction.extractMaterialXlsx.mockResolvedValueOnce({
      status: 'failed',
      error: {
        code: 'XLSX_MACROS_NOT_ALLOWED',
        message: 'Workbook contains VBA macros',
      },
    });

    await expect(executor.execute(buildContext('xlsx'))).rejects.toSatisfy(
      (err: unknown) =>
        err instanceof SyncnotesProcessingError &&
        err.code === 'XLSX_MACROS_NOT_ALLOWED',
    );
    expect(
      mocks.contentNormalization.normalizeMaterialVersion,
    ).not.toHaveBeenCalled();

    mocks.xlsxExtraction.extractMaterialXlsx.mockResolvedValueOnce({
      status: 'extracted',
      versionId: 'version-xlsx-1',
    });
    mocks.contentNormalization.normalizeMaterialVersion.mockResolvedValueOnce({
      status: 'failed',
      error: {
        code: 'NORMALIZATION_FAILED',
        message: 'Normalization crashed',
      },
    });

    await expect(executor.execute(buildContext('xlsx'))).rejects.toSatisfy(
      (err: unknown) =>
        err instanceof SyncnotesProcessingError &&
        err.code === 'NORMALIZATION_FAILED',
    );
  });

  it('still rejects invalid context via defaultExecuteImportJob before extraction', async () => {
    const mocks = createMocks();
    const executor = new SyncnotesImportPipelineExecutor(
      mocks.pdfExtraction,
      mocks.xlsxExtraction,
      mocks.contentNormalization,
      mocks.pdfReader,
      mocks.xlsxReader,
    );

    await expect(
      executor.execute(
        buildContext('pdf', { materialStatus: MaterialStatus.REVOKED }),
      ),
    ).rejects.toSatisfy(
      (err: unknown) =>
        err instanceof SyncnotesProcessingError &&
        err.code === 'MATERIAL_NOT_ACTIVE',
    );
    expect(mocks.pdfExtraction.extractMaterialPdf).not.toHaveBeenCalled();
  });

  it('skips extraction and normalization when a READY normalized version already exists (SA-21)', async () => {
    const mocks = createMocks();
    const prismaMock = {
      materialVersion: {
        findFirst: vi.fn().mockResolvedValueOnce({ id: 'version-norm-1' }),
      },
    } as unknown as PrismaService;

    const executor = new SyncnotesImportPipelineExecutor(
      mocks.pdfExtraction,
      mocks.xlsxExtraction,
      mocks.contentNormalization,
      mocks.pdfReader,
      mocks.xlsxReader,
      prismaMock,
    );

    await executor.execute(buildContext('pdf'));

    expect(mocks.pdfExtraction.extractMaterialPdf).not.toHaveBeenCalled();
    expect(mocks.xlsxExtraction.extractMaterialXlsx).not.toHaveBeenCalled();
    expect(
      mocks.contentNormalization.normalizeMaterialVersion,
    ).not.toHaveBeenCalled();
  });

  it('skips extraction and reuses existing READY extracted version when resuming (SA-21)', async () => {
    const mocks = createMocks();
    const prismaMock = {
      materialVersion: {
        findFirst: vi
          .fn()
          .mockResolvedValueOnce(null)
          .mockResolvedValueOnce({ id: 'version-extract-1' }),
      },
    } as unknown as PrismaService;

    mocks.contentNormalization.normalizeMaterialVersion.mockResolvedValue({
      status: 'normalized',
      versionId: 'version-norm-1',
    });

    const executor = new SyncnotesImportPipelineExecutor(
      mocks.pdfExtraction,
      mocks.xlsxExtraction,
      mocks.contentNormalization,
      mocks.pdfReader,
      mocks.xlsxReader,
      prismaMock,
    );

    const ctx = buildContext('pdf');
    await executor.execute(ctx);

    expect(mocks.pdfExtraction.extractMaterialPdf).not.toHaveBeenCalled();
    expect(
      mocks.contentNormalization.normalizeMaterialVersion,
    ).toHaveBeenCalledWith({
      materialId: ctx.materialId,
      ownerId: ctx.ownerId,
      sourceVersionId: 'version-extract-1',
    });
  });
});
