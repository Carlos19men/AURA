import { deflateSync } from 'node:zlib';
import { extractPdfContent } from './pdf-parser.js';

interface SyntheticPageSpec {
  contentStream?: string;
  compress?: boolean;
  hasImageXObject?: boolean;
  paintImage?: boolean;
  omitContents?: boolean;
  corruptFlate?: boolean;
}

interface SyntheticPdfOptions {
  title?: string;
  encrypted?: boolean;
  pages: SyntheticPageSpec[];
}

function escapePdfLiteral(value: string): string {
  return value
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)');
}

function encodeUtf16BeHex(value: string): string {
  const bytes: number[] = [0xfe, 0xff];
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    bytes.push((code >> 8) & 0xff, code & 0xff);
  }
  return `<${Buffer.from(bytes).toString('hex').toUpperCase()}>`;
}

function buildSyntheticPdf(options: SyntheticPdfOptions): Buffer {
  const objects: Array<{ id: number; body: Buffer }> = [];
  let nextId = 1;
  const alloc = () => nextId++;

  const catalogId = alloc();
  const pagesId = alloc();
  const regularFontId = alloc();
  const boldFontId = alloc();
  const infoId = options.title ? alloc() : null;
  const encryptId = options.encrypted ? alloc() : null;

  objects.push({
    id: regularFontId,
    body: Buffer.from(
      '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
      'latin1',
    ),
  });
  objects.push({
    id: boldFontId,
    body: Buffer.from(
      '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>',
      'latin1',
    ),
  });

  const pageIds: number[] = [];

  for (const page of options.pages) {
    const pageId = alloc();
    pageIds.push(pageId);

    let imageId: number | null = null;
    if (page.hasImageXObject) {
      imageId = alloc();
      const imageBytes = Buffer.from([0xff, 0xd8, 0xff, 0xd9]);
      objects.push({
        id: imageId,
        body: Buffer.concat([
          Buffer.from(
            `<< /Type /XObject /Subtype /Image /Width 10 /Height 10 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Length ${imageBytes.length} >>\nstream\n`,
            'latin1',
          ),
          imageBytes,
          Buffer.from('\nendstream', 'latin1'),
        ]),
      });
    }

    let contentId: number | null = null;
    if (!page.omitContents) {
      contentId = alloc();
      let streamText = page.contentStream ?? '';
      if (page.paintImage && imageId !== null) {
        streamText = `${streamText}\nq 500 0 0 700 50 50 cm /Im1 Do Q`.trim();
      }
      let streamBytes: Buffer;
      let filterPart = '';
      if (page.corruptFlate) {
        streamBytes = Buffer.from('not-valid-zlib-compressed-bytes', 'latin1');
        filterPart = ' /Filter /FlateDecode';
      } else if (page.compress) {
        streamBytes = deflateSync(Buffer.from(streamText, 'latin1'));
        filterPart = ' /Filter /FlateDecode';
      } else {
        streamBytes = Buffer.from(streamText, 'latin1');
      }

      objects.push({
        id: contentId,
        body: Buffer.concat([
          Buffer.from(
            `<< /Length ${streamBytes.length}${filterPart} >>\nstream\n`,
            'latin1',
          ),
          streamBytes,
          Buffer.from('\nendstream', 'latin1'),
        ]),
      });
    }

    const xObjectPart =
      imageId !== null ? ` /XObject << /Im1 ${imageId} 0 R >>` : '';
    const contentsPart =
      contentId !== null ? ` /Contents ${contentId} 0 R` : '';

    objects.push({
      id: pageId,
      body: Buffer.from(
        `<< /Type /Page /Parent ${pagesId} 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 ${regularFontId} 0 R /F2 ${boldFontId} 0 R >>${xObjectPart} >>${contentsPart} >>`,
        'latin1',
      ),
    });
  }

  objects.push({
    id: pagesId,
    body: Buffer.from(
      `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(' ')}] /Count ${pageIds.length} >>`,
      'latin1',
    ),
  });
  objects.push({
    id: catalogId,
    body: Buffer.from(
      `<< /Type /Catalog /Pages ${pagesId} 0 R >>`,
      'latin1',
    ),
  });

  if (infoId !== null && options.title) {
    objects.push({
      id: infoId,
      body: Buffer.from(
        `<< /Title (${escapePdfLiteral(options.title)}) >>`,
        'latin1',
      ),
    });
  }

  if (encryptId !== null) {
    objects.push({
      id: encryptId,
      body: Buffer.from(
        '<< /Filter /Standard /V 2 /R 3 /Length 128 >>',
        'latin1',
      ),
    });
  }

  objects.sort((a, b) => a.id - b.id);

  const chunks: Buffer[] = [Buffer.from('%PDF-1.4\n', 'latin1')];
  const offsets: number[] = [0];
  let currentOffset = chunks[0]!.length;

  for (const obj of objects) {
    offsets[obj.id] = currentOffset;
    const header = Buffer.from(`${obj.id} 0 obj\n`, 'latin1');
    const footer = Buffer.from('\nendobj\n', 'latin1');
    chunks.push(header, obj.body, footer);
    currentOffset += header.length + obj.body.length + footer.length;
  }

  const xrefOffset = currentOffset;
  const xrefLines = [`xref`, `0 ${nextId}`, `0000000000 65535 f `];
  for (let id = 1; id < nextId; id += 1) {
    const off = offsets[id] ?? 0;
    xrefLines.push(`${String(off).padStart(10, '0')} 00000 n `);
  }
  const infoTrailer = infoId !== null ? ` /Info ${infoId} 0 R` : '';
  const encryptTrailer =
    encryptId !== null ? ` /Encrypt ${encryptId} 0 R` : '';
  const trailer = `${xrefLines.join('\n')}\ntrailer\n<< /Size ${nextId} /Root ${catalogId} 0 R${infoTrailer}${encryptTrailer} >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  chunks.push(Buffer.from(trailer, 'latin1'));

  return Buffer.concat(chunks);
}

describe('extractPdfContent (SN-07)', () => {
  it('should extract structured headings, paragraphs, title, and sourceLocators when PDF is multi-page textual', () => {
    const pdf = buildSyntheticPdf({
      title: 'Apuntes de Calculo I',
      pages: [
        {
          contentStream: [
            'BT',
            '/F2 18 Tf',
            '72 720 Td',
            '(Unidad 1: Limites y Continuidad) Tj',
            '/F1 12 Tf',
            '0 -28 Td',
            '(El limite de una funcion describe su comportamiento cerca de un punto.) Tj',
            '0 -14 Td',
            '(Se analiza mediante entornos delta-epsilon.) Tj',
            'ET',
          ].join('\n'),
        },
        {
          compress: true,
          contentStream: [
            'BT',
            '/F2 16 Tf',
            '72 720 Td',
            `${encodeUtf16BeHex('Teorema de Bolzano y Derivación')} Tj`,
            '/F1 12 Tf',
            '0 -26 Td',
            '[(Si f es continua en [a, b]) -180 (y cambia de signo, existe una raiz.)] TJ',
            'ET',
          ].join('\n'),
        },
      ],
    });

    const result = extractPdfContent(pdf, { documentId: 'doc-calc-01' });

    expect(result.status).toBe('extracted');
    expect(result.error).toBeNull();
    expect(result.requiresReview).toBe(false);
    expect(result.ocrMarked).toBe(false);
    expect(result.ocrRequired).toBe(false);
    expect(result.title).toBe('Apuntes de Calculo I');
    expect(result.pageCount).toBe(2);
    expect(result.pagesWithoutText).toEqual([]);
    expect(result.warnings).toEqual([]);
    expect(result.blocks).toHaveLength(4);

    expect(result.blocks[0]).toMatchObject({
      ordinal: 0,
      blockType: 'TEXT',
      kind: 'heading',
      page: 1,
      text: 'Unidad 1: Limites y Continuidad',
      sourceLocator: {
        format: 'pdf',
        page: 1,
        pageCount: 2,
        blockIndexOnPage: 1,
        localizer: 'page:1#block:1',
        locator: 'page 1, block 1',
        kind: 'heading',
        heading: 'Unidad 1: Limites y Continuidad',
        documentId: 'doc-calc-01',
      },
    });

    expect(result.blocks[1]).toMatchObject({
      ordinal: 1,
      blockType: 'TEXT',
      kind: 'paragraph',
      page: 1,
      text: 'El limite de una funcion describe su comportamiento cerca de un punto. Se analiza mediante entornos delta-epsilon.',
      sourceLocator: {
        page: 1,
        localizer: 'page:1#block:2',
        heading: 'Unidad 1: Limites y Continuidad',
      },
    });

    expect(result.blocks[2]).toMatchObject({
      ordinal: 2,
      kind: 'heading',
      page: 2,
      text: 'Teorema de Bolzano y Derivación',
      sourceLocator: {
        page: 2,
        localizer: 'page:2#block:1',
        heading: 'Teorema de Bolzano y Derivación',
      },
    });

    expect(result.blocks[3]).toMatchObject({
      ordinal: 3,
      kind: 'paragraph',
      page: 2,
      text: 'Si f es continua en [a, b] y cambia de signo, existe una raiz.',
      sourceLocator: {
        page: 2,
        localizer: 'page:2#block:2',
        heading: 'Teorema de Bolzano y Derivación',
      },
    });
  });

  it('should skip pages without text without inventing content and mark requiresReview when PDF is mixed', () => {
    const pdf = buildSyntheticPdf({
      pages: [
        {
          contentStream:
            'BT /F1 12 Tf 72 720 Td (Pagina uno con definiciones de algebra lineal.) Tj ET',
        },
        {
          omitContents: true,
        },
        {
          contentStream:
            'BT /F1 12 Tf 72 720 Td (Pagina tres con ejemplos de espacios vectoriales.) Tj ET',
        },
      ],
    });

    const result = extractPdfContent(pdf, { documentId: 'doc-mixed-01' });

    expect(result.status).toBe('extracted');
    expect(result.error).toBeNull();
    expect(result.pageCount).toBe(3);
    expect(result.pagesWithoutText).toEqual([2]);
    expect(result.requiresReview).toBe(true);
    expect(result.warnings).toEqual([
      expect.objectContaining({
        code: 'PDF_PAGES_WITHOUT_TEXT',
        pages: [2],
      }),
    ]);

    expect(result.pages[1]).toMatchObject({
      pageNumber: 2,
      hasText: false,
      text: '',
      blocks: [],
      warning: 'PAGE_WITHOUT_TEXT',
    });

    expect(result.blocks).toHaveLength(2);
    expect(result.blocks[0]?.sourceLocator.page).toBe(1);
    expect(result.blocks[0]?.sourceLocator.localizer).toBe('page:1#block:1');
    expect(result.blocks[1]?.sourceLocator.page).toBe(3);
    expect(result.blocks[1]?.sourceLocator.localizer).toBe('page:3#block:1');
  });

  it('should return PDF_NO_TEXT_CONTENT error when all pages have no text', () => {
    const blankPdf = buildSyntheticPdf({
      pages: [{ omitContents: true }, { contentStream: '   ' }],
    });

    const result = extractPdfContent(blankPdf);

    expect(result.status).toBe('insufficient_content');
    expect(result.requiresReview).toBe(true);
    expect(result.ocrRequired).toBe(false);
    expect(result.pageCount).toBe(2);
    expect(result.pagesWithoutText).toEqual([1, 2]);
    expect(result.blocks).toEqual([]);
    expect(result.error).toMatchObject({
      code: 'PDF_NO_TEXT_CONTENT',
    });
  });

  it('should return PDF_INSUFFICIENT_CONTENT error when extracted text is below threshold', () => {
    const tinyTextPdf = buildSyntheticPdf({
      pages: [
        {
          contentStream: 'BT /F1 12 Tf 72 720 Td (Ok) Tj ET',
        },
      ],
    });

    const result = extractPdfContent(tinyTextPdf, { minExtractableChars: 10 });

    expect(result.status).toBe('insufficient_content');
    expect(result.requiresReview).toBe(true);
    expect(result.blocks).toEqual([]);
    expect(result.extractedCharCount).toBe(2);
    expect(result.error).toMatchObject({
      code: 'PDF_INSUFFICIENT_CONTENT',
    });
  });

  it('should flag PDF_OCR_REQUIRED without inventing text when PDF is declared OCR-marked', () => {
    const pdf = buildSyntheticPdf({
      title: 'Escaneo de pizarra',
      pages: [
        {
          hasImageXObject: true,
          paintImage: true,
          contentStream:
            'BT /F1 10 Tf 72 40 Td (Scanned by CamScanner) Tj ET',
        },
      ],
    });

    const result = extractPdfContent(pdf, {
      declaredMetadata: { requiresOcr: true },
    });

    expect(result.status).toBe('insufficient_content');
    expect(result.ocrMarked).toBe(true);
    expect(result.ocrRequired).toBe(true);
    expect(result.requiresReview).toBe(true);
    expect(result.blocks).toEqual([]);
    expect(result.extractedCharCount).toBe(0);
    expect(result.error).toMatchObject({
      code: 'PDF_OCR_REQUIRED',
    });
  });

  it('should detect PDF_OCR_REQUIRED without inventing text when PDF is image-only scanned', () => {
    const scannedPdf = buildSyntheticPdf({
      pages: [
        {
          hasImageXObject: true,
          paintImage: true,
        },
      ],
    });

    const result = extractPdfContent(scannedPdf);

    expect(result.status).toBe('insufficient_content');
    expect(result.ocrMarked).toBe(true);
    expect(result.ocrRequired).toBe(true);
    expect(result.requiresReview).toBe(true);
    expect(result.blocks).toEqual([]);
    expect(result.pages[0]?.hasImageContent).toBe(true);
    expect(result.pages[0]?.warning).toBe('PAGE_IMAGE_ONLY');
    expect(result.error).toMatchObject({
      code: 'PDF_OCR_REQUIRED',
    });
  });

  it.each([
    ['empty buffer', Buffer.alloc(0)],
    ['plain text disguised as PDF', Buffer.from('Not a real PDF file', 'utf8')],
    [
      'truncated PDF without EOF',
      Buffer.from('%PDF-1.4\n1 0 obj\n<< /Type /Catalog >>\nendobj\n', 'latin1'),
    ],
    [
      'header and EOF with no objects',
      Buffer.from('%PDF-1.4\n%%EOF\n', 'latin1'),
    ],
  ])('should return explicit PDF_CORRUPT error when input is %s', (_label, buffer) => {
    const result = extractPdfContent(buffer);

    expect(result.status).toBe('failed');
    expect(result.blocks).toEqual([]);
    expect(result.error).toMatchObject({
      code: 'PDF_CORRUPT',
    });
  });

  it('should return explicit PDF_CORRUPT error when FlateDecode stream is corrupt', () => {
    const corruptStreamPdf = buildSyntheticPdf({
      pages: [{ corruptFlate: true }],
    });

    const result = extractPdfContent(corruptStreamPdf);

    expect(result.status).toBe('failed');
    expect(result.blocks).toEqual([]);
    expect(result.error).toMatchObject({
      code: 'PDF_CORRUPT',
    });
  });

  it('should return explicit PDF_ENCRYPTED error when PDF is encrypted', () => {
    const encryptedPdf = buildSyntheticPdf({
      encrypted: true,
      pages: [
        {
          contentStream:
            'BT /F1 12 Tf 72 720 Td (Contenido protegido que no debe procesarse.) Tj ET',
        },
      ],
    });

    const result = extractPdfContent(encryptedPdf);

    expect(result.status).toBe('failed');
    expect(result.blocks).toEqual([]);
    expect(result.error).toMatchObject({
      code: 'PDF_ENCRYPTED',
    });
  });

  it('should return explicit PDF_PAGE_LIMIT_EXCEEDED error when page count exceeds configured limit', () => {
    const threePagePdf = buildSyntheticPdf({
      pages: [
        { contentStream: 'BT /F1 12 Tf 72 720 Td (Pagina uno con texto suficiente.) Tj ET' },
        { contentStream: 'BT /F1 12 Tf 72 720 Td (Pagina dos con texto suficiente.) Tj ET' },
        { contentStream: 'BT /F1 12 Tf 72 720 Td (Pagina tres con texto suficiente.) Tj ET' },
      ],
    });

    const result = extractPdfContent(threePagePdf, { maxPages: 2 });

    expect(result.status).toBe('failed');
    expect(result.blocks).toEqual([]);
    expect(result.error).toMatchObject({
      code: 'PDF_PAGE_LIMIT_EXCEEDED',
    });
  });
});
