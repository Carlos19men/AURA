import {
  extractDigitalPdfLines,
  isIllegibleTextLine,
} from './digital-pdf-text-reader.js';

function buildMultiPageDigitalPdf(): Buffer {
  const content = [
    '%PDF-1.4',
    '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj',
    '2 0 obj\n<< /Type /Pages /Count 2 >>\nendobj',
    '3 0 obj\n<< /Type /Page /Contents 5 0 R >>\nendobj',
    '4 0 obj\n<< /Type /Page /Contents 6 0 R >>\nendobj',
    '5 0 obj\n<< /Length 80 >>\nstream',
    'BT (PERIODO: 2026-1) Tj ET',
    'BT [(Materia: Calculo \\(I\\)) ( | Dia: Lunes)] TJ ET',
    'endstream\nendobj',
    '6 0 obj\n<< /Length 40 >>\nstream',
    'BT (Materia: Fisica | Dia: Martes) Tj ET',
    'endstream\nendobj',
    '%%EOF',
  ].join('\n');

  return Buffer.from(content, 'latin1');
}

describe('digital-pdf-text-reader', () => {
  it('should extract Tj and TJ text lines with page and line locators', () => {
    const buffer = buildMultiPageDigitalPdf();

    const lines = extractDigitalPdfLines(buffer);

    expect(lines).toHaveLength(3);
    expect(lines[0]).toMatchObject({
      page: 1,
      line: 1,
      text: 'PERIODO: 2026-1',
      isIllegible: false,
    });
    expect(lines[1]).toMatchObject({
      page: 1,
      line: 2,
      text: 'Materia: Calculo (I) | Dia: Lunes',
      isIllegible: false,
    });
    expect(lines[2]).toMatchObject({
      page: 2,
      line: 1,
      text: 'Materia: Fisica | Dia: Martes',
      isIllegible: false,
    });
    expect(lines[0]?.offset).toBeGreaterThan(0);
    expect(lines[0]?.length).toBe('PERIODO: 2026-1'.length);
  });

  it('should flag lines with high ratio of non-printable characters as illegible', () => {
    expect(isIllegibleTextLine('###\u0001\u0002\u0003\u0004')).toBe(true);
    expect(isIllegibleTextLine('Materia: Algoritmos | Dia: Lunes')).toBe(false);
    expect(isIllegibleTextLine('')).toBe(false);
  });

  it('should return an empty array for empty or image-only PDF buffers', () => {
    const imageOnly = Buffer.from(
      [
        '%PDF-1.4',
        '1 0 obj\n<< /Type /Page >>\nendobj',
        '2 0 obj\n<< /Type /XObject /Subtype /Image >>\nendobj',
        '%%EOF',
      ].join('\n'),
      'latin1',
    );

    expect(extractDigitalPdfLines(Buffer.alloc(0))).toEqual([]);
    expect(extractDigitalPdfLines(imageOnly)).toEqual([]);
  });

  it('should preserve interleaved TJ and Tj order across Contents array', () => {
    const buffer = Buffer.from(
      [
        '%PDF-1.4',
        '1 0 obj\n<< /Type /Page /Contents [2 0 R 3 0 R] >>\nendobj',
        '2 0 obj\nstream\nBT [(First)] TJ (Second) Tj [(Third)] TJ ET\nendstream\nendobj',
        '3 0 obj\nstream\nBT (Fourth) Tj ET\nendstream\nendobj',
        '%%EOF',
      ].join('\n'),
      'latin1',
    );

    const lines = extractDigitalPdfLines(buffer);

    expect(lines.map((line) => line.text)).toEqual([
      'First',
      'Second',
      'Third',
      'Fourth',
    ]);
  });
});
