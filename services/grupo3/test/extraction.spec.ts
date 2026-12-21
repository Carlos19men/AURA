import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { extractDraft } from '../src/veritas/extraction.js';

const fixture = (name: string) => readFileSync(new URL('./fixtures/' + name, import.meta.url));
const plain = (text: string) => extractDraft('txt', Buffer.from(text));

it.each(['pdf', 'docx', 'txt'] as const)(
  'reads accents, a claim and both references in %s',
  async (format) => {
    const source = fixture('review.' + format);
    const original = Buffer.from(source);
    const result = await extractDraft(format, source);
    expect(result.claims).toEqual(['La práctica espaciada mejoró la retención [1, 2].']);
    expect(result.citations).toEqual([
      'Pérez, A. (2025). Memoria y práctica.',
      'Díaz, B. (2024). Métodos de estudio.',
    ]);
    expect(result.warnings).toEqual([]);
    expect(source.equals(original)).toBe(true);
  },
);

it('explains how to replace an image-only PDF', async () => {
  await expect(extractDraft('pdf', fixture('scan.pdf'))).rejects.toThrow(/PDF.*selectable text.*DOCX.*TXT/);
});

it('marks a missing bibliography without manufacturing citations', async () => {
  const result = await plain('El estudio comparó dos métodos. ¿Cómo se midió el efecto?');
  expect(result.claims).toEqual(['El estudio comparó dos métodos.']);
  expect(result.citations).toEqual([]);
  expect(result.warnings).toContain('NO_CITATIONS');
});

it('flags uncertain inline citations without inferring a full record', async () => {
  const result = await plain('La práctica tiene efectos a largo plazo (Pérez, 2025; Díaz, 2024).');
  expect(result.citations).toEqual(['Pérez, 2025', 'Díaz, 2024']);
  expect(result.warnings).toContain('CHECK_EXTRACTION');
  expect(result.partial).toBe(true);
});

it('truncates only the claims after 200 and reports the limit', async () => {
  const text = Array.from({ length: 201 }, (_, i) => 'La muestra incluyó ' + i + ' casos.').join(' ');
  const result = await plain(text + '\nReferencias\n[1] Pérez, A. (2025). Memoria.');
  expect(result.claims).toHaveLength(200);
  expect(result.claims.at(-1)).toBe('La muestra incluyó 199 casos.');
  expect(result.citations).toHaveLength(1);
  expect(result.warnings).toContain('CLAIM_LIMIT');
  expect(result.partial).toBe(true);
});

it('applies citation and byte limits to the input', async () => {
  const references = Array.from({ length: 101 }, (_, i) => '[' + (i + 1) + '] Ejemplo ' + i + '.');
  await expect(plain('Prueba.\nBibliografía\n' + references.join('\n'))).rejects.toThrow(/100/);
  await expect(extractDraft('txt', Buffer.alloc(10 * 1024 * 1024 + 1))).rejects.toThrow(/10 MiB/);
});

it('rejects empty, binary, unsupported or mislabeled input without leaking text', async () => {
  await expect(plain('   ')).rejects.toThrow();
  await expect(extractDraft('txt', Buffer.from([0xff]))).rejects.toThrow(/UTF-8/);
  await expect(extractDraft('txt', Buffer.from('a\x00b'))).rejects.toThrow(/UTF-8/);
  await expect(extractDraft('docx', Buffer.from('private'))).rejects.toThrow(/DOCX/);
  await expect(extractDraft('pdf', Buffer.from('private'))).rejects.toThrow(/PDF/);
  await expect(extractDraft('rtf', Buffer.from('private'))).rejects.toThrow(/format/);
});
