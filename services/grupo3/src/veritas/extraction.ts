import { fileURLToPath } from 'node:url';
import mammoth from 'mammoth';

export type Extraction = {
  claims: string[];
  citations: string[];
  citationNumbers?: number[];
  warnings: string[];
  partial: boolean;
};

async function readPdf(bytes: Buffer) {
  const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const fonts = new URL('./standard_fonts/', import.meta.resolve('pdfjs-dist/package.json'));
  const task = getDocument({
    data: new Uint8Array(bytes),
    standardFontDataUrl: fileURLToPath(fonts),
    useSystemFonts: false,
    useWorkerFetch: false,
    stopAtErrors: true,
    verbosity: 0,
  });
  try {
    const pdf = await task.promise;
    const pages: string[] = [];
    for (let i = 1; i <= pdf.numPages; i++) {
      const page = await pdf.getPage(i);
      const { items } = await page.getTextContent();
      pages.push(
        items
          .map((item) => ('str' in item ? item.str + (item.hasEOL ? '\n' : '') : ''))
          .join('')
          .trim(),
      );
      page.cleanup();
    }
    return { text: pages.join('\n'), uncertain: pages.includes('') };
  } finally {
    await task.destroy();
  }
}

async function readDraft(format: string, bytes: Buffer) {
  if (!bytes.length || bytes.length > 10 * 1024 * 1024)
    throw new RangeError('Expected a nonempty file up to 10 MiB');
  switch (format) {
    case 'pdf':
      try {
        if (bytes.subarray(0, 5).toString() !== '%PDF-') throw new Error();
        const pdf = await readPdf(bytes);
        if (pdf.text.trim()) return pdf;
      } catch {
        // Do not expose parser messages or private document contents.
      }
      throw new Error('Provide a readable PDF with selectable text, DOCX or TXT');
    case 'docx':
      try {
        const doc = await mammoth.extractRawText({ buffer: bytes });
        return { text: doc.value, uncertain: doc.messages.length > 0 };
      } catch {
        throw new Error('Provide a readable DOCX file');
      }
    case 'txt':
      try {
        const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
        if (text.includes('\0')) throw new Error();
        return { text, uncertain: false };
      } catch {
        throw new Error('Provide plain UTF-8 text');
      }
    default:
      throw new Error('Unsupported file format');
  }
}

const heading = /^(?:referencias(?: bibliográficas)?|bibliografía|references|bibliography)\s*:?$/iu;
const numbered = /^(?:\[(\d+)\]|(\d+)[.)])\s+/;
const inline = /\(([^()\n]{1,160},\s*(?:19|20)\d{2}[a-z]?)\)|\[\d+(?:\s*[,–-]\s*\d+)*\]/giu;
const segmenter = new Intl.Segmenter('es', { granularity: 'sentence' });

// Candidates preserve the author's wording. This stage makes no claim about factual support.
export async function extractDraft(format: string, bytes: Buffer): Promise<Extraction> {
  const draft = await readDraft(format, bytes);
  const lines = draft.text
    .normalize('NFC')
    .split(/\r\n?|\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  if (!lines.length) throw new Error('The document has no readable text');
  const marker = lines.findIndex((line) => heading.test(line));
  const body = lines.slice(0, marker < 0 ? lines.length : marker).join(' ');
  const references = marker < 0 ? [] : lines.slice(marker + 1);
  const warnings: string[] = [];
  let uncertain = draft.uncertain;

  const citations: string[] = [];
  const citationNumbers: number[] = [];
  if (references.length && numbered.test(references[0]!)) {
    for (const line of references) {
      const label = numbered.exec(line);
      if (label) {
        citationNumbers.push(Number(label[1] ?? label[2]));
        citations.push(line.slice(label[0].length));
      } else citations[citations.length - 1] += ' ' + line;
    }
  } else if (references.length) {
    // Unnumbered entries may wrap across lines. Require a manual check.
    citations.push(...references);
    uncertain = true;
  } else {
    const tokens = Array.from(body.matchAll(inline), (m) => m[1]?.split(/;\s*/) ?? [m[0]]).flat();
    citations.push(...new Set(tokens));
    uncertain ||= citations.length > 0;
  }
  if (citations.length > 100) throw new RangeError('The review supports up to 100 citations');
  if (!citations.length) warnings.push('NO_CITATIONS');

  const claims: string[] = [];
  for (const { segment } of segmenter.segment(body)) {
    const sentence = segment.trim();
    if (!/\p{L}/u.test(sentence) || /[?？]$/.test(sentence)) continue;
    if (claims.length === 200) {
      warnings.push('CLAIM_LIMIT');
      break;
    }
    claims.push(sentence);
  }
  if (uncertain) warnings.push('CHECK_EXTRACTION');
  return {
    claims,
    citations,
    citationNumbers,
    warnings,
    partial: uncertain || warnings.includes('CLAIM_LIMIT'),
  };
}
