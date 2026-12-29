import { expect, it, vi } from 'vitest';
import { VeritasReview } from '../src/veritas/review.js';
import { textExport } from '../src/veritas/export.js';
import { contract } from '../src/contracts.js';

const valid = contract('veritas', 'TextExport');
const base = {
  claims: ['Comparación de métodos.'],
  citations: ['Pérez', 'Ausente', 'Díaz'],
  warnings: [],
  partial: false,
};
const refs = [{ doi: '10.5555/first' }, { doi: '10.5555/unresolved' }, { doi: '10.5555/last' }];
const review = new VeritasReview();
const send = vi.fn(async (url: URL) => {
  if (url.href.includes('unresolved')) return new Response(null, { status: 404 });
  const first = url.href.includes('first');
  return Response.json({
    message: {
      DOI: first ? '10.5555/first' : '10.5555/last',
      type: 'book',
      title: [first ? 'Memoria' : 'Métodos'],
      author: [{ given: first ? 'Ana' : 'Luis', family: first ? 'Pérez' : 'Díaz' }],
      publisher: 'Universidad',
      published: { 'date-parts': [[2025]] },
    },
  });
});

it('preserves source order, accents and omissions in both plain-text bibliographies without new lookups', async () => {
  const result = await review.analyze(base, refs, send);
  const calls = send.mock.calls.length;
  const apa = textExport(result, 'apa7'),
    ieee = textExport(result, 'ieee'),
    report = textExport(result, 'report');
  for (const file of [apa, ieee, report]) {
    expect(valid(file.data), JSON.stringify(valid.errors)).toBe(true);
    expect(file.data.filename).toMatch(/\.txt$/);
    expect(Buffer.from(file.data.content).toString('utf8')).toBe(file.data.content);
  }
  expect(apa.data.content).toMatch(/^Pérez, A\. \(2025\)\. Memoria\./);
  expect(ieee.data.content).toMatch(/^\[1\] A\. Pérez/);
  expect(ieee.data.content).toContain('[2] L. Díaz');
  expect(apa.data.content.indexOf('Pérez')).toBeLessThan(apa.data.content.indexOf('Díaz'));
  expect(apa.data.content).not.toContain('Ausente');
  expect(apa.meta.warnings.join(' ')).toContain('1');
  expect(report.data.content).toContain('Comparación de métodos');
  expect(report.data.content).toContain('Sin resultados');
  expect(send.mock.calls).toHaveLength(calls);
});

it('exports empty text with an explanation if no records can be resolved', async () => {
  const unresolved = await review.analyze(base, refs, async () => new Response(null, { status: 404 }));
  const empty = await review.analyze({ ...base, citations: [], warnings: ['NO_CITATIONS'] }, [], send);
  for (const result of [unresolved, empty]) {
    const output = textExport(result, 'apa7');
    expect(output.data.content).toBe('');
    expect(output.meta.warnings.length).toBeGreaterThan(0);
  }
  expect(textExport(empty, 'report').data.content).toContain('No se detectaron citas');
});

it('does not invent missing authors, titles or dates', async () => {
  const partial = await review.analyze({ ...base, citations: ['Pérez'] }, [refs[0]!], async () =>
    Response.json({ message: { DOI: refs[0]!.doi, type: 'journal-article' } }),
  );
  expect(textExport(partial, 'ieee').data.content).toBe('');
  expect(textExport(partial, 'apa7').meta.completeness).toBe('partial');
});

it('keeps support undetermined in download metadata even for a matched paper', async () => {
  const result = await review.analyze(base, refs, send);
  const report = textExport(result, 'report');
  expect(report.meta.warnings.join(' ')).toContain('Respaldo sin determinar');
  expect(report.data.content.match(/Respaldo sin determinar/g)).toHaveLength(1);
  const noClaims = textExport({ ...result, claims: [] }, 'report');
  expect(noClaims.meta.warnings.join(' ')).not.toContain('Respaldo sin determinar');
  expect(noClaims.data.content).not.toContain('Respaldo sin determinar');
});
