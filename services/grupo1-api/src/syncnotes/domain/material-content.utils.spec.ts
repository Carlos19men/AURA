import { UnprocessableEntityException } from '@nestjs/common';
import {
  ContentBlockType,
  MaterialVersionStatus,
  SourceType,
} from '@prisma/client';
import {
  buildMaterialContentBlock,
  buildMaterialContentUrl,
  buildMaterialSourceDetail,
  buildMaterialVersionSummary,
  deriveCanonicalLocator,
  parseMaterialContentVersionQuery,
  selectCurrentVersion,
} from './material-content.utils.js';

const MATERIAL_ID = '00000000-0000-4000-8000-000000000001';
const VERSION_ID = '00000000-0000-4000-8000-000000000101';
const SOURCE_ID = '00000000-0000-4000-8000-000000000201';
const BLOCK_ID = '00000000-0000-4000-8000-000000000301';

describe('material-content.utils (SN-12)', () => {
  describe('parseMaterialContentVersionQuery', () => {
    it('should return empty selector when no version parameters are sent', () => {
      expect(parseMaterialContentVersionQuery(undefined)).toEqual({
        versionId: undefined,
        versionNumber: undefined,
      });
      expect(parseMaterialContentVersionQuery({})).toEqual({
        versionId: undefined,
        versionNumber: undefined,
      });
    });

    it('should parse selector when versionId or positive integer versionNumber is valid', () => {
      expect(
        parseMaterialContentVersionQuery({ versionId: `  ${VERSION_ID}  ` }),
      ).toEqual({
        versionId: VERSION_ID,
        versionNumber: undefined,
      });

      expect(parseMaterialContentVersionQuery({ versionNumber: '2' })).toEqual({
        versionId: undefined,
        versionNumber: 2,
      });

      expect(parseMaterialContentVersionQuery({ versionNumber: 3 })).toEqual({
        versionId: undefined,
        versionNumber: 3,
      });
    });

    it('should reject with UnprocessableEntityException when versionNumber, versionId, or combination is invalid', () => {
      for (const bad of ['0', '-1', '1.5', 'abc', '', '   ']) {
        expect(() =>
          parseMaterialContentVersionQuery({ versionNumber: bad }),
        ).toThrow(UnprocessableEntityException);
      }

      expect(() =>
        parseMaterialContentVersionQuery({ versionId: '   ' }),
      ).toThrow(UnprocessableEntityException);

      expect(() =>
        parseMaterialContentVersionQuery({
          versionId: VERSION_ID,
          versionNumber: 1,
        }),
      ).toThrow(UnprocessableEntityException);

      expect(() =>
        parseMaterialContentVersionQuery({
          versionNumber: ['1', '2'] as unknown as string,
        }),
      ).toThrow(UnprocessableEntityException);
    });
  });

  describe('selectCurrentVersion', () => {
    it('should prefer highest READY version when newer PROCESSING or FAILED versions exist', () => {
      const now = new Date('2026-12-12T10:00:00.000Z');
      const v1 = buildMaterialVersionSummary({
        id: '00000000-0000-4000-8000-000000000101',
        materialId: MATERIAL_ID,
        versionNumber: 1,
        status: MaterialVersionStatus.READY,
        checksum: 'chk-1',
        createdAt: now,
        _count: { blocks: 3 },
      });
      const v2 = buildMaterialVersionSummary({
        id: '00000000-0000-4000-8000-000000000102',
        materialId: MATERIAL_ID,
        versionNumber: 2,
        status: MaterialVersionStatus.READY,
        checksum: 'chk-2',
        createdAt: now,
        _count: { blocks: 5 },
      });
      const v3 = buildMaterialVersionSummary({
        id: '00000000-0000-4000-8000-000000000103',
        materialId: MATERIAL_ID,
        versionNumber: 3,
        status: MaterialVersionStatus.FAILED,
        checksum: 'chk-3',
        createdAt: now,
        _count: { blocks: 0 },
      });

      expect(selectCurrentVersion([v1, v3, v2])).toEqual(v2);
      expect(v2.contentUrl).toBe(buildMaterialContentUrl(MATERIAL_ID, 2));
      expect(v2.blockCount).toBe(5);
    });

    it('should fall back to latest non-READY version or null when no READY version exists', () => {
      const now = new Date('2026-12-12T10:00:00.000Z');
      const v1 = buildMaterialVersionSummary({
        id: VERSION_ID,
        materialId: MATERIAL_ID,
        versionNumber: 1,
        status: MaterialVersionStatus.PROCESSING,
        checksum: null,
        createdAt: now,
      });

      expect(selectCurrentVersion([v1])).toEqual(v1);
      expect(selectCurrentVersion([])).toBeNull();
    });
  });

  describe('buildMaterialSourceDetail & buildMaterialContentBlock', () => {
    it('should preserve source metadata and PDF/XLSX/code/formula locators when building details and blocks', () => {
      const createdAt = new Date('2026-12-12T10:00:00.000Z');
      const source = buildMaterialSourceDetail({
        id: SOURCE_ID,
        sourceType: SourceType.EXTERNAL_REFERENCE,
        reference: 'doc-xlsx-001',
        label: 'xlsx',
        metadata: {
          format: 'xlsx',
          fileName: 'notas-calculo.xlsx',
          fileSize: 16384,
          purpose: 'study',
          mediaType:
            'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          extension: '.xlsx',
          declaredMetadata: { sheetCount: 2, sheetNames: ['Notas', 'Resumen'] },
        },
        createdAt,
      });

      expect(source).toEqual({
        sourceId: SOURCE_ID,
        sourceType: 'EXTERNAL_REFERENCE',
        documentId: 'doc-xlsx-001',
        format: 'xlsx',
        fileName: 'notas-calculo.xlsx',
        fileSize: 16384,
        purpose: 'study',
        mediaType:
          'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        extension: '.xlsx',
        declaredMetadata: { sheetCount: 2, sheetNames: ['Notas', 'Resumen'] },
        createdAt: createdAt.toISOString(),
      });

      const xlsxLocator = {
        normalized: true,
        schemaVersion: 1,
        format: 'xlsx',
        sheetName: 'Notas',
        sheetIndex: 0,
        sheetCount: 2,
        row: 2,
        rowStart: 2,
        rowEnd: 2,
        columnStart: 'A',
        columnEnd: 'C',
        cell: 'C2',
        cells: ['A2', 'B2', 'C2'],
        range: 'A2:C2',
        sheetRange: 'Notas!A2:C2',
        localizer: 'sheet:Notas!A2:C2',
        locator: 'sheet "Notas", row 2 (A2:C2)',
        kind: 'math',
        language: null,
        level: null,
        formulaPolicy: 'stored_value_no_recalculation',
        hasCachedValue: true,
        recalculated: false,
        documentId: 'doc-xlsx-001',
      };

      const codeText = 'def derivar(f, x):\n    return (f(x + 1e-6) - f(x)) / 1e-6';
      const codeBlock = buildMaterialContentBlock(
        {
          id: BLOCK_ID,
          versionId: VERSION_ID,
          ordinal: 1,
          blockType: ContentBlockType.CODE,
          text: codeText,
          sourceLocator: {
            format: 'pdf',
            page: 3,
            blockIndexOnPage: 2,
            kind: 'code',
            language: 'python',
            localizer: 'page:3#block:2',
            locator: 'page 3, block 2',
          },
          createdAt,
        },
        {
          materialId: MATERIAL_ID,
          versionId: VERSION_ID,
          versionNumber: 2,
          primarySource: source,
        },
      );

      expect(codeBlock.text).toBe(codeText);
      expect(codeBlock.kind).toBe('code');
      expect(codeBlock.language).toBe('python');
      expect(codeBlock.locator).toBe('page:3#block:2');
      expect(codeBlock.documentId).toBe('doc-xlsx-001');
      expect(codeBlock.sourceId).toBe(SOURCE_ID);

      const xlsxBlock = buildMaterialContentBlock(
        {
          id: BLOCK_ID,
          versionId: VERSION_ID,
          ordinal: 2,
          blockType: ContentBlockType.FORMULA,
          text: '=AVERAGE(A2:B2) [cached=18.5]',
          sourceLocator: xlsxLocator,
          createdAt,
        },
        {
          materialId: MATERIAL_ID,
          versionId: VERSION_ID,
          versionNumber: 2,
          primarySource: source,
        },
      );

      expect(xlsxBlock.sourceLocator).toEqual(xlsxLocator);
      expect(xlsxBlock.locator).toBe('sheet:Notas!A2:C2');
      expect(xlsxBlock.materialId).toBe(MATERIAL_ID);
      expect(xlsxBlock.versionId).toBe(VERSION_ID);
      expect(xlsxBlock.versionNumber).toBe(2);
    });

    it('should derive canonical locators from page or sheet metadata when localizer keys are absent', () => {
      expect(deriveCanonicalLocator({ page: 4, blockIndexOnPage: 3 })).toBe(
        'page:4#block:3',
      );
      expect(deriveCanonicalLocator({ page: 7 })).toBe('page:7');
      expect(deriveCanonicalLocator({ sheetName: 'Hoja1', range: 'B2:D5' })).toBe(
        'sheet:Hoja1!B2:D5',
      );
      expect(deriveCanonicalLocator({ sheetName: 'Hoja1', cell: 'C4' })).toBe(
        'sheet:Hoja1!C4',
      );
      expect(deriveCanonicalLocator('página 1')).toBe('página 1');
      expect(deriveCanonicalLocator(null)).toBeNull();
    });
  });
});
