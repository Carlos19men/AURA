import { ContentBlockType, MaterialStatus, MaterialVersionStatus } from '@prisma/client';
import { describe, expect, it, vi } from 'vitest';
import type { ContentNormalizationService } from './application/content-normalization.service.js';
import type { PdfExtractionService } from './application/pdf-extraction.service.js';
import type { XlsxExtractionService } from './application/xlsx-extraction.service.js';
import { SyncnotesImportPipelineExecutor } from './import-pipeline-executor.service.js';
import type { PrismaService } from './infrastructure/prisma.service.js';

const MARKDOWN_SAMPLE = [
  '# Calculus Notes',
  '',
  '## Integrals',
  '',
  'Fundamental theorem paragraph.',
  '',
  '```python',
  'def integrate(x):',
  '    return x * x / 2',
  '```',
  '',
  '$$',
  '\\int_0^1 x\\,dx = \\frac{1}{2}',
  '$$',
].join('\n');

describe('SyncnotesImportPipelineExecutor (Markdown)', () => {
  it('should publish structured content blocks when executing a markdown import', async () => {
    const createVersion = vi.fn().mockResolvedValue({ id: 'version-1' });
    const findFirstVersion = vi.fn().mockResolvedValue(null);
    const readMarkdown = vi
      .fn()
      .mockResolvedValue({ content: Buffer.from(MARKDOWN_SAMPLE, 'utf8') });

    const executor = new SyncnotesImportPipelineExecutor(
      {} as PdfExtractionService,
      {} as XlsxExtractionService,
      {} as ContentNormalizationService,
      { readPdf: vi.fn(), readMarkdown } as never,
      undefined,
      {
        materialVersion: {
          findFirst: findFirstVersion,
          create: createVersion,
        },
      } as unknown as PrismaService,
    );

    await executor.execute({
      operationId: 'op-1',
      materialId: 'mat-1',
      ownerId: 'owner-1',
      subjectId: 'math-101',
      periodId: '2026-2',
      materialStatus: MaterialStatus.ACTIVE,
      source: {
        id: 'src-1',
        reference: '550e8400-e29b-41d4-a716-446655440010',
        label: 'notes.md',
        metadata: {
          format: 'md',
          fileName: 'notes.md',
          fileSize: Buffer.byteLength(MARKDOWN_SAMPLE, 'utf8'),
          purpose: 'study',
        },
      },
    });

    expect(readMarkdown).toHaveBeenCalledWith({
      documentId: '550e8400-e29b-41d4-a716-446655440010',
      ownerId: 'owner-1',
      materialId: 'mat-1',
    });
    expect(createVersion).toHaveBeenCalledTimes(1);

    const payload = createVersion.mock.calls[0][0].data;
    expect(payload.status).toBe(MaterialVersionStatus.READY);
    expect(payload.versionNumber).toBe(1);

    const blocks = payload.blocks.create;
    expect(blocks).toHaveLength(5);
    expect(blocks[0]).toMatchObject({
      ordinal: 0,
      blockType: ContentBlockType.TEXT,
      text: 'Calculus Notes',
      sourceLocator: {
        format: 'md',
        kind: 'heading',
        headingLevel: 1,
        headingPath: ['Calculus Notes'],
      },
    });
    expect(blocks[1]).toMatchObject({
      ordinal: 1,
      blockType: ContentBlockType.TEXT,
      text: 'Integrals',
      sourceLocator: {
        format: 'md',
        kind: 'heading',
        headingLevel: 2,
        headingPath: ['Calculus Notes', 'Integrals'],
      },
    });
    expect(blocks[2]).toMatchObject({
      ordinal: 2,
      blockType: ContentBlockType.TEXT,
      text: 'Fundamental theorem paragraph.',
    });
    expect(blocks[3]).toMatchObject({
      ordinal: 3,
      blockType: ContentBlockType.CODE,
      sourceLocator: {
        format: 'md',
        kind: 'code',
        language: 'python',
        headingPath: ['Calculus Notes', 'Integrals'],
      },
    });
    expect(blocks[4]).toMatchObject({
      ordinal: 4,
      blockType: ContentBlockType.FORMULA,
      text: '\\int_0^1 x\\,dx = \\frac{1}{2}',
      sourceLocator: {
        format: 'md',
        kind: 'formula',
        headingPath: ['Calculus Notes', 'Integrals'],
      },
    });
  });
});
