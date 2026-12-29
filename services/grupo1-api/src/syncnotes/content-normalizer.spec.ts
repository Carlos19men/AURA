import {
  detectNaturalLanguage,
  normalizeExtractedBlocks,
  normalizeExtractionOutput,
} from './content-normalizer.js';
import type { RawPdfExtractionResult } from './pdf-extraction.types.js';
import type { RawXlsxExtractionResult } from './xlsx-extraction.types.js';
import { XLSX_FORMULA_POLICY } from './xlsx-extraction.types.js';

function createPdfExtractionFixture(
  blocks: RawPdfExtractionResult['blocks'],
): RawPdfExtractionResult {
  return {
    status: 'extracted',
    title: 'Apuntes de Algoritmos y Cálculo',
    pageCount: 2,
    pages: [],
    blocks,
    pagesWithoutText: [],
    extractedCharCount: blocks.reduce((acc, b) => acc + b.text.length, 0),
    ocrMarked: false,
    ocrRequired: false,
    requiresReview: false,
    warnings: [],
    error: null,
  };
}

function createXlsxExtractionFixture(
  blocks: RawXlsxExtractionResult['blocks'],
): RawXlsxExtractionResult {
  return {
    status: 'extracted',
    title: 'Planilla de Costos Cloud',
    formulaPolicy: XLSX_FORMULA_POLICY,
    sheetCount: 2,
    sheets: [],
    emptySheets: [],
    totalRows: 2,
    totalCells: 5,
    totalFormulas: 1,
    blocks,
    requiresReview: false,
    warnings: [],
    error: null,
  };
}

describe('content-normalizer (SN-09)', () => {
  it('normalizes PDF headings, paragraphs, code with preserved indentation, and math formulas with locators', () => {
    const rawPdf = createPdfExtractionFixture([
      {
        ordinal: 0,
        blockType: 'TEXT',
        kind: 'heading',
        text: 'Capítulo 1: Fundamentos de Cálculo',
        page: 1,
        sourceLocator: {
          format: 'pdf',
          page: 1,
          pageCount: 2,
          blockIndexOnPage: 1,
          localizer: 'page:1#block:1',
          locator: 'page 1, block 1',
          kind: 'heading',
          heading: 'Capítulo 1: Fundamentos de Cálculo',
          documentId: 'doc-pdf-01',
        },
      },
      {
        ordinal: 1,
        blockType: 'TEXT',
        kind: 'heading',
        text: '1.2   Definición   de   Límite',
        page: 1,
        sourceLocator: {
          format: 'pdf',
          page: 1,
          pageCount: 2,
          blockIndexOnPage: 2,
          localizer: 'page:1#block:2',
          locator: 'page 1, block 2',
          kind: 'heading',
          heading: '1.2 Definición de Límite',
          documentId: 'doc-pdf-01',
        },
      },
      {
        ordinal: 2,
        blockType: 'TEXT',
        kind: 'paragraph',
        text: 'El límite de una función describe el comportamiento cerca de un punto.',
        page: 1,
        sourceLocator: {
          format: 'pdf',
          page: 1,
          pageCount: 2,
          blockIndexOnPage: 3,
          localizer: 'page:1#block:3',
          locator: 'page 1, block 3',
          kind: 'paragraph',
          heading: '1.2 Definición de Límite',
          documentId: 'doc-pdf-01',
        },
      },
      {
        ordinal: 3,
        blockType: 'TEXT',
        kind: 'paragraph',
        text: 'def evaluar_limite(x):\r\n    if x > 0:\r\n        return x * 2\r\n    return 0\r\n',
        page: 2,
        sourceLocator: {
          format: 'pdf',
          page: 2,
          pageCount: 2,
          blockIndexOnPage: 1,
          localizer: 'page:2#block:1',
          locator: 'page 2, block 1',
          kind: 'paragraph',
          heading: '1.2 Definición de Límite',
          documentId: 'doc-pdf-01',
        },
      },
      {
        ordinal: 4,
        blockType: 'TEXT',
        kind: 'paragraph',
        text: '\\lim_{x \\to 0} \\frac{\\sin(x)}{x} = 1',
        page: 2,
        sourceLocator: {
          format: 'pdf',
          page: 2,
          pageCount: 2,
          blockIndexOnPage: 2,
          localizer: 'page:2#block:2',
          locator: 'page 2, block 2',
          kind: 'paragraph',
          heading: '1.2 Definición de Límite',
          documentId: 'doc-pdf-01',
        },
      },
    ]);

    const normalized = normalizeExtractionOutput(rawPdf, {
      subjectId: 'subject-calculo-1',
      periodId: 'period-2026-1',
    });

    expect(normalized.status).toBe('normalized');
    expect(normalized.format).toBe('pdf');
    expect(normalized.documentLanguage).toBe('es');
    expect(normalized.fragments).toHaveLength(5);
    expect(normalized.error).toBeNull();

    // Heading level 1
    expect(normalized.fragments[0]).toMatchObject({
      ordinal: 0,
      blockType: 'TEXT',
      kind: 'heading',
      text: 'Capítulo 1: Fundamentos de Cálculo',
      level: 1,
      language: 'es',
      locator: 'page:1#block:1',
    });

    // Heading level 2 (decimal numbering) with collapsed spaces
    expect(normalized.fragments[1]).toMatchObject({
      ordinal: 1,
      blockType: 'TEXT',
      kind: 'heading',
      text: '1.2 Definición de Límite',
      level: 2,
      language: 'es',
      locator: 'page:1#block:2',
    });

    // Paragraph (level must be null)
    expect(normalized.fragments[2]).toMatchObject({
      ordinal: 2,
      blockType: 'TEXT',
      kind: 'paragraph',
      level: null,
      language: 'es',
      locator: 'page:1#block:3',
    });

    // Code block preserves exact 4- and 8-space indentation and detects python
    expect(normalized.fragments[3]).toMatchObject({
      ordinal: 3,
      blockType: 'CODE',
      kind: 'code',
      level: null,
      language: 'python',
      text: 'def evaluar_limite(x):\n    if x > 0:\n        return x * 2\n    return 0',
      locator: 'page:2#block:1',
    });
    expect(normalized.fragments[3]?.sourceLocator).toMatchObject({
      normalized: true,
      format: 'pdf',
      page: 2,
      pageCount: 2,
      blockIndexOnPage: 1,
      kind: 'code',
      language: 'python',
      level: null,
      documentId: 'doc-pdf-01',
      subjectId: 'subject-calculo-1',
      periodId: 'period-2026-1',
    });

    // LaTeX formula preserved as FORMULA / math
    expect(normalized.fragments[4]).toMatchObject({
      ordinal: 4,
      blockType: 'FORMULA',
      kind: 'math',
      level: null,
      language: 'latex',
      text: '\\lim_{x \\to 0} \\frac{\\sin(x)}{x} = 1',
      locator: 'page:2#block:2',
    });
  });

  it('splits mixed prose, fenced code with preserved indentation, and display math while preserving unique locators', () => {
    const result = normalizeExtractedBlocks({
      format: 'pdf',
      blocks: [
        {
          ordinal: 0,
          blockType: 'TEXT',
          text: [
            'The function below computes the sum in TypeScript:',
            '```ts',
            'export function sum(values: number[]): number {',
            '  return values.reduce((acc, v) => {',
            '    return acc + v;',
            '  }, 0);',
            '}',
            '```',
            '$$',
            '\\sum_{i=1}^{n} x_i',
            '$$',
          ].join('\n'),
          sourceLocator: {
            format: 'pdf',
            page: 3,
            pageCount: 5,
            blockIndexOnPage: 4,
            localizer: 'page:3#block:4',
            locator: 'page 3, block 4',
            kind: 'paragraph',
            heading: 'Implementación',
            documentId: 'doc-mixed-01',
          },
        },
      ],
    });

    expect(result.status).toBe('normalized');
    expect(result.fragments).toHaveLength(3);
    expect(result.fragments[0]).toMatchObject({
      blockType: 'TEXT',
      kind: 'paragraph',
      language: 'en',
      level: null,
      locator: 'page:3#block:4#fragment:1',
    });
    expect(result.fragments[1]).toMatchObject({
      blockType: 'CODE',
      kind: 'code',
      language: 'typescript',
      level: null,
      locator: 'page:3#block:4#fragment:2',
      text: [
        'export function sum(values: number[]): number {',
        '  return values.reduce((acc, v) => {',
        '    return acc + v;',
        '  }, 0);',
        '}',
      ].join('\n'),
    });
    expect(result.fragments[2]).toMatchObject({
      blockType: 'FORMULA',
      kind: 'math',
      language: 'latex',
      level: null,
      text: '\\sum_{i=1}^{n} x_i',
      locator: 'page:3#block:4#fragment:3',
    });
    expect(result.fragments.every((f) => f.sourceLocator.fragmentCount === 3)).toBe(
      true,
    );
    expect(result.warnings.some((w) => w.code === 'FRAGMENT_SPLIT')).toBe(true);
  });

  it('preserves indented nested list lines in multi-line text blocks', () => {
    const result = normalizeExtractedBlocks({
      format: 'pdf',
      blocks: [
        {
          ordinal: 0,
          blockType: 'TEXT',
          text: 'Pasos del algoritmo:\n  1. Inicializar datos\n    - validar entrada\n  2. Ejecutar consulta',
          sourceLocator: {
            format: 'pdf',
            page: 1,
            pageCount: 1,
            blockIndexOnPage: 1,
            localizer: 'page:1#block:1',
            locator: 'page 1, block 1',
            kind: 'paragraph',
            heading: null,
            documentId: 'doc-list-01',
          },
        },
      ],
    });

    expect(result.status).toBe('normalized');
    expect(result.fragments[0]?.blockType).toBe('TEXT');
    expect(result.fragments[0]?.text).toBe(
      'Pasos del algoritmo:\n  1. Inicializar datos\n    - validar entrada\n  2. Ejecutar consulta',
    );
  });

  it('fragments long prose and long code deterministically without corrupting indentation or locators', () => {
    const longCodeLines = [
      'def procesar(items):',
      '    resultados = []',
      '    for item in items:',
      '        if item > 0:',
      '            resultados.append(item * 2)',
      '    return resultados',
    ];
    const result = normalizeExtractedBlocks({
      format: 'pdf',
      blocks: [
        {
          ordinal: 0,
          blockType: 'CODE',
          text: longCodeLines.join('\n'),
          sourceLocator: {
            format: 'pdf',
            page: 4,
            pageCount: 4,
            blockIndexOnPage: 2,
            localizer: 'page:4#block:2',
            locator: 'page 4, block 2',
            kind: 'code',
            heading: 'Algoritmo',
            documentId: 'doc-long-code',
          },
        },
      ],
      options: {
        maxFragmentChars: 75,
      },
    });

    expect(result.status).toBe('normalized');
    expect(result.fragments.length).toBeGreaterThan(1);
    for (const fragment of result.fragments) {
      expect(fragment.blockType).toBe('CODE');
      expect(fragment.kind).toBe('code');
      expect(fragment.language).toBe('python');
      expect(fragment.text.length).toBeLessThanOrEqual(75);
      expect(fragment.sourceLocator).toMatchObject({
        format: 'pdf',
        page: 4,
        blockIndexOnPage: 2,
        fragmentCount: result.fragments.length,
      });
    }
    expect(result.fragments.map((f) => f.text).join('\n')).toBe(
      longCodeLines.join('\n'),
    );
  });

  it('normalizes XLSX TABLE and FORMULA blocks preserving sheet, range, cell, and formula policy metadata', () => {
    const rawXlsx = createXlsxExtractionFixture([
      {
        ordinal: 0,
        blockType: 'TABLE',
        kind: 'table_row',
        text: 'A1: Servicio | B1: Costo Mensual | C1: Total Anual',
        sheetName: 'Costos Cloud',
        sheetIndex: 1,
        row: 1,
        range: 'A1:C1',
        sourceLocator: {
          format: 'xlsx',
          sheetName: 'Costos Cloud',
          sheetIndex: 1,
          sheetCount: 2,
          row: 1,
          rowStart: 1,
          rowEnd: 1,
          columnStart: 'A',
          columnEnd: 'C',
          cell: null,
          cells: ['A1', 'B1', 'C1'],
          range: 'A1:C1',
          sheetRange: "'Costos Cloud'!A1:C1",
          localizer: "sheet:'Costos Cloud'!A1:C1",
          locator: 'sheet "Costos Cloud", row 1, range A1:C1',
          kind: 'table_row',
          documentId: 'doc-xlsx-01',
          subjectId: 'subject-nube',
          periodId: 'period-2026-2',
        },
      },
      {
        ordinal: 1,
        blockType: 'FORMULA',
        kind: 'formula_cell',
        text: '=B2*12 [stored_value: 480]',
        sheetName: 'Costos Cloud',
        sheetIndex: 1,
        row: 2,
        range: 'C2',
        sourceLocator: {
          format: 'xlsx',
          sheetName: 'Costos Cloud',
          sheetIndex: 1,
          sheetCount: 2,
          row: 2,
          rowStart: 2,
          rowEnd: 2,
          columnStart: 'C',
          columnEnd: 'C',
          cell: 'C2',
          cells: ['C2'],
          range: 'C2',
          sheetRange: "'Costos Cloud'!C2",
          localizer: "sheet:'Costos Cloud'!C2",
          locator: 'sheet "Costos Cloud", row 2, cell C2',
          kind: 'formula_cell',
          formulaPolicy: XLSX_FORMULA_POLICY,
          hasCachedValue: true,
          recalculated: false,
          flaggedFormula: false,
          documentId: 'doc-xlsx-01',
          subjectId: 'subject-nube',
          periodId: 'period-2026-2',
        },
      },
    ]);

    const normalized = normalizeExtractionOutput(rawXlsx);

    expect(normalized.status).toBe('normalized');
    expect(normalized.format).toBe('xlsx');
    expect(normalized.fragments).toHaveLength(2);

    expect(normalized.fragments[0]).toMatchObject({
      ordinal: 0,
      blockType: 'TABLE',
      kind: 'table',
      level: null,
      text: 'A1: Servicio | B1: Costo Mensual | C1: Total Anual',
      locator: "sheet:'Costos Cloud'!A1:C1",
    });
    expect(normalized.fragments[0]?.sourceLocator).toMatchObject({
      normalized: true,
      format: 'xlsx',
      sheetName: 'Costos Cloud',
      range: 'A1:C1',
      sheetRange: "'Costos Cloud'!A1:C1",
      cell: null,
      cells: ['A1', 'B1', 'C1'],
      subjectId: 'subject-nube',
      periodId: 'period-2026-2',
    });

    expect(normalized.fragments[1]).toMatchObject({
      ordinal: 1,
      blockType: 'FORMULA',
      kind: 'math',
      language: 'excel',
      level: null,
      text: '=B2*12 [stored_value: 480]',
      locator: "sheet:'Costos Cloud'!C2",
    });
    expect(normalized.fragments[1]?.sourceLocator).toMatchObject({
      normalized: true,
      format: 'xlsx',
      sheetName: 'Costos Cloud',
      cell: 'C2',
      range: 'C2',
      sheetRange: "'Costos Cloud'!C2",
      formulaPolicy: XLSX_FORMULA_POLICY,
      hasCachedValue: true,
      recalculated: false,
      flaggedFormula: false,
    });
  });

  it('keeps insufficient content and failed upstream extraction results traceable without inventing fragments', () => {
    const ocrPdf: RawPdfExtractionResult = {
      status: 'insufficient_content',
      title: 'Escaneo',
      pageCount: 2,
      pages: [],
      blocks: [],
      pagesWithoutText: [1, 2],
      extractedCharCount: 0,
      ocrMarked: true,
      ocrRequired: true,
      requiresReview: true,
      warnings: [],
      error: {
        code: 'PDF_OCR_REQUIRED',
        message: 'PDF contains image-only pages without extractable text',
      },
    };

    const ocrNorm = normalizeExtractionOutput(ocrPdf);
    expect(ocrNorm.status).toBe('insufficient_content');
    expect(ocrNorm.fragments).toEqual([]);
    expect(ocrNorm.requiresReview).toBe(true);
    expect(ocrNorm.error?.code).toBe('PDF_OCR_REQUIRED');
    expect(ocrNorm.normalizationChecksum).toMatch(/^[0-9a-f]{64}$/);

    const emptyXlsx: RawXlsxExtractionResult = {
      status: 'insufficient_content',
      title: 'Libro Vacío',
      formulaPolicy: XLSX_FORMULA_POLICY,
      sheetCount: 1,
      sheets: [],
      emptySheets: ['Hoja1'],
      totalRows: 0,
      totalCells: 0,
      totalFormulas: 0,
      blocks: [],
      requiresReview: true,
      warnings: [
        {
          code: 'XLSX_EMPTY_SHEETS',
          message: 'Empty sheet skipped',
          sheets: ['Hoja1'],
        },
      ],
      error: {
        code: 'XLSX_NO_CONTENT',
        message: 'Workbook contains no populated cells',
      },
    };

    const xlsxNorm = normalizeExtractionOutput(emptyXlsx);
    expect(xlsxNorm.status).toBe('insufficient_content');
    expect(xlsxNorm.fragments).toEqual([]);
    expect(xlsxNorm.requiresReview).toBe(true);
    expect(xlsxNorm.error?.code).toBe('XLSX_NO_CONTENT');
    expect(xlsxNorm.warnings).toHaveLength(1);

    // Whitespace-only extracted blocks also produce traceable insufficient_content
    const blankBlocksNorm = normalizeExtractedBlocks({
      format: 'pdf',
      blocks: [
        {
          ordinal: 0,
          blockType: 'TEXT',
          text: '   \n\t\r\n   ',
          sourceLocator: { format: 'pdf', page: 1 },
        },
      ],
    });
    expect(blankBlocksNorm.status).toBe('insufficient_content');
    expect(blankBlocksNorm.fragments).toEqual([]);
    expect(blankBlocksNorm.error?.code).toBe(
      'NORMALIZATION_INSUFFICIENT_CONTENT',
    );
  });

  it('produces identical normalization checksums for identical inputs and distinct checksums when content changes', () => {
    const first = normalizeExtractedBlocks({
      format: 'pdf',
      blocks: [
        {
          ordinal: 0,
          blockType: 'TEXT',
          text: 'Introducción a sistemas distribuidos en la nube.',
          sourceLocator: { format: 'pdf', page: 1, blockIndexOnPage: 1 },
        },
      ],
    });
    const second = normalizeExtractedBlocks({
      format: 'pdf',
      blocks: [
        {
          ordinal: 0,
          blockType: 'TEXT',
          text: 'Introducción a sistemas distribuidos en la nube.',
          sourceLocator: { format: 'pdf', page: 1, blockIndexOnPage: 1 },
        },
      ],
    });
    const modified = normalizeExtractedBlocks({
      format: 'pdf',
      blocks: [
        {
          ordinal: 0,
          blockType: 'TEXT',
          text: 'Introducción actualizada a sistemas distribuidos en la nube.',
          sourceLocator: { format: 'pdf', page: 1, blockIndexOnPage: 1 },
        },
      ],
    });

    expect(first.normalizationChecksum).toBe(second.normalizationChecksum);
    expect(first.normalizationChecksum).not.toBe(
      modified.normalizationChecksum,
    );
  });

  it('detects Spanish and English natural language and returns null for purely numeric or ambiguous short text', () => {
    expect(
      detectNaturalLanguage('Los apuntes de cálculo para la materia actual.'),
    ).toBe('es');
    expect(
      detectNaturalLanguage('These notes explain the function and data table.'),
    ).toBe('en');
    expect(detectNaturalLanguage('12345 67890')).toBeNull();
  });
});
