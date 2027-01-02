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

it('sorts APA 7 by author and keeps IEEE in first appearance order without new lookups', async () => {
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
  expect(apa.data.content).toMatch(/^Díaz, L\. \(2025\)\. Métodos\./);
  expect(ieee.data.content).toMatch(/^\[1\] A\. Pérez/);
  expect(ieee.data.content).toContain('[2] L. Díaz');
  expect(apa.data.content.indexOf('Díaz')).toBeLessThan(apa.data.content.indexOf('Pérez'));
  expect(apa.data.content).not.toContain('Ausente');
  expect(apa.meta.warnings.join(' ')).toContain('1');
  expect(report.data.content).toContain('Comparación de métodos');
  expect(report.data.content).toContain('Sin resultados');
  expect(send.mock.calls).toHaveLength(calls);
});

it('keeps an incomplete title search out of the report links, suggestions and both bibliographies', async () => {
  const title = 'Editorial';
  const item = {
    DOI: '10.5555/partial',
    title: [title],
    author: [{ family: 'García', given: 'Óscar' }],
    published: { 'date-parts': [[2021]] },
  };
  const mock = vi.fn(async (url: URL) =>
    url.hostname === 'api.crossref.org'
      ? Response.json({ message: { 'total-results': 23, items: [item] } })
      : new Response(null, { status: 503 }),
  );
  const result = await review.analyze(
    { ...base, citations: ['García (2021). Editorial.'] },
    [{ title, year: 2021 }],
    mock,
    true,
  );
  const report = textExport(result, 'report');
  expect(report.data.content).toContain('Revisión parcial');
  expect(report.data.content).toMatch(/título.*DOI/);
  expect(report.data.content).not.toContain(item.DOI);
  for (const style of ['apa7', 'ieee'] as const) {
    const file = textExport(result, style);
    expect(file.data.content).toBe('');
    expect(file.meta.warnings.join(' ')).toMatch(/omitidas.+1/);
    expect(valid(file.data), JSON.stringify(valid.errors)).toBe(true);
  }
  expect(mock).toHaveBeenCalledTimes(2);
});

it('numbers editorial notices after omissions and respects the warning bounds for a full bibliography', async () => {
  const result = await review.analyze(base, refs, send);
  const first = result.records[0]!;
  const last = result.records[2]!;
  const meta = contract('veritas', 'Meta');
  const corrected = { ...first, notice: 'corrected' as const };
  const withdrawn = { ...last, notice: 'retracted' as const };
  for (const style of ['apa7', 'ieee'] as const) {
    const partial = textExport({ ...result, records: [null, corrected, withdrawn] }, style);
    expect(partial.meta.warnings.join(' ')).toMatch(
      style === 'apa7' ? /Corrección.*2.*Retiro.*1/ : /Corrección.*1.*Retiro.*2/,
    );
    expect(partial.data.content).not.toMatch(/Corrección|Retiro/);
    const records = Array.from({ length: 100 }, (_, i) => ({
      ...withdrawn,
      doi: '10.5555/' + i,
      url: 'https://doi.org/10.5555/' + i,
    }));
    const all = textExport({ ...result, citationCount: 100, records }, style);
    expect(meta(all.meta), JSON.stringify(meta.errors)).toBe(true);
    const positions = all.meta.warnings
      .filter((w) => w.startsWith('Retiro'))
      .join(' ')
      .match(/\d+/g);
    expect(positions?.map(Number)).toEqual(Array.from({ length: 100 }, (_, i) => i + 1));
  }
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

it('uses Spanish author order, year and title without merging distinct works or sorting the review', async () => {
  const result = await review.analyze(base, refs, send);
  const template = result.records[0]!;
  const book = (id: number, family: string, year: number, title: string) => ({
    ...template,
    doi: '10.5555/' + id,
    url: 'https://doi.org/10.5555/' + id,
    authors: [{ family, given: 'Ana' }],
    year,
    title,
  });
  const records = [
    book(1, 'Ñúñez', 2020, 'Métodos'),
    book(2, 'Núñez', 2022, 'Zonas'),
    book(3, 'Núñez', 2022, 'Árboles'),
    book(4, 'Núñez', 2021, 'Tiempo'),
    book(5, 'Núñez', 2022, 'Árboles'),
  ];
  const input = { ...result, records, citationCount: records.length };
  const original = structuredClone(input);
  const ids = (style: 'apa7' | 'ieee') =>
    textExport(input, style)
      .data.content.match(/10\.5555\/\d+/g)
      ?.map((id) => Number(id.split('/')[1]));
  expect(ids('apa7')).toEqual([4, 3, 5, 2, 1]);
  expect(ids('ieee')).toEqual([1, 2, 3, 4, 5]);
  expect(input).toEqual(original);
});

it('counts unresolved citations separately and identifies the original positions of omitted duplicates', async () => {
  const input = { ...base, citations: ['Pérez', 'Unknown', 'Díaz', 'Pérez again', 'No record'] };
  const result = await review.analyze(input, [refs[0]!, null, refs[2]!, refs[0]!, refs[1]!], send);
  for (const style of ['apa7', 'ieee'] as const) {
    const file = textExport(result, style);
    expect(file.data.content.match(/Pérez/g)).toHaveLength(1);
    expect(file.data.content.match(/Díaz/g)).toHaveLength(1);
    expect(file.data.content.trim().split('\n')).toHaveLength(2);
    expect(file.meta.warnings.join(' ')).toMatch(/Referencias omitidas[^0-9]+2/);
    expect(file.meta.warnings.join(' ')).toMatch(/Duplicadas omitidas[^0-9]+4/);
    expect(file.meta.missingFields).toContain('bibliography');
  }
  expect(result.findings).toHaveLength(4);
  expect(textExport(result, 'report').data.content).toContain('Pérez again');
});

it('preserves a withdrawal on a later copy and reports all repeated positions within the metadata limits', async () => {
  const result = await review.analyze(base, refs, send);
  const first = result.records[0]!;
  const records = Array.from({ length: 100 }, (_, i) =>
    i === 99 ? { ...first, notice: 'retracted' as const } : first,
  );
  const input = { ...result, records, citationCount: 100, partial: false, missingFields: [] };
  for (const style of ['apa7', 'ieee'] as const) {
    const file = textExport(input, style);
    expect(file.data.content.match(/Pérez/g)).toHaveLength(1);
    expect(contract('veritas', 'Meta')(file.meta)).toBe(true);
    expect(file.meta.completeness).toBe('complete');
    expect(file.meta.warnings.join(' ')).toMatch(/Retiro.*1/);
    expect(file.meta.warnings.join(' ')).not.toContain('Referencias omitidas por falta');
    const repeated = file.meta.warnings.filter((w) => w.startsWith('Duplicadas omitidas'));
    expect(repeated.join(' ').match(/\d+/g)?.map(Number)).toEqual(
      Array.from({ length: 99 }, (_, i) => i + 2),
    );
  }
});
