import { test } from 'node:test';
import assert from 'node:assert/strict';
import { LocalAnalyzer } from '../../dist/refcheck/analysis/analysis.js';
import { parse } from '../../dist/refcheck/analysis/parse.js';
import { crossCheck } from '../../dist/refcheck/citations/check.js';
import { segment } from '../../dist/refcheck/intake/segment.js';

async function diagnose(rawText, provider) {
  const analyzer = new LocalAnalyzer(() => new Date('2026-12-20T00:00:00Z'), provider);
  const { results } = await analyzer.analyze([{ id: 'ref', position: 1, rawText }], 'auto', () => Promise.resolve());
  return results[0];
}

test('an unrelated DOI stays wrong even if the title yields several plausible works', async () => {
  const result = await diagnose('Ríos, P. (2019). Datos en redes. doi:10.9999/red');
  assert.equal(result.status, 'wrong_doi');
  assert.equal(result.matchedRecord, null);
  assert.equal(result.candidates.length, 2);
  assert.equal(result.discrepancies[0].field, 'doi');
  assert.equal(result.discrepancies[0].officialValue, null);
});

test('duplicate source hits cannot hide a tied distinct work beyond the candidate limit', async () => {
  const text = 'Paz, B. (2020). Mapas de Caracas.';
  const records = Array.from({ length: 6 }, (_, i) => ({
    id: String(i), record: { ...parse(text), doi: i < 5 ? '10.9999/a' : '10.9999/b' },
  }));
  const result = await diagnose(text, {
    crossref: { find: () => records }, openalex: { find: () => [] }, sib_local: null,
  });
  assert.equal(result.status, 'doubtful');
  assert.equal(result.matchedRecord, null);
  assert.deepEqual(result.candidates.map(c => c.record.doi), ['10.9999/a', '10.9999/b']);
});

test('the parser never splits a supplementary character at the parsing limit', () => {
  const start = 'Paz, A. (2020). ';
  const prefix = start + 'x'.repeat(4095 - start.length);
  assert.equal(parse(prefix + '😀').title, parse(prefix).title);
  assert.ok(parse(prefix.slice(0, -1) + '😀').title.endsWith('😀'));
});

test('a list containing only a labelled ISBN can be analyzed without a year', async () => {
  const text = 'ISBN 978-0-306-40615-7';
  assert.deepEqual(segment(text), [text]);
  assert.equal((await diagnose(text)).parsed.isbn, '9780306406157');
  assert.deepEqual(segment('ISBN-10: 0 306 40615 2'), ['ISBN-10: 0 306 40615 2']);
  assert.throws(() => segment('ISBN 12345'), /NO_PARSEABLE_REFERENCES/);
});

test('APA and IEEE preserve double surnames and multiple initials per author', () => {
  const authors = ['Valencia Martínez, N. A.', 'Paz Ríos, P.'];
  assert.deepEqual(parse('Valencia Martínez, N. A., & Paz Ríos, P. (2019). Datos.').authors, authors);
  assert.deepEqual(parse('[1] N. A. Valencia Martínez, P. Paz Ríos, “Datos”, 2019.').authors, authors);
});

test('compound surnames match both APA markers without saving surrounding prose', () => {
  const refs = ['Valencia Martínez, N. A. (2019). Datos.', 'Autor de Ejemplo, A. (2018). Otra obra.']
    .map((text, i) => ({ referenceId: String(i), position: i + 1, parsed: parse(text) }));
  for (const body of ['(Valencia Martinez, 2019) y (Autor de Ejemplo, 2018).',
    'PRIVADO Valencia Martínez (2019) y Autor de Ejemplo (2018).']) {
    const result = crossCheck(body, 'apa', refs);
    assert.deepEqual(result.uncitedReferences, []);
    assert.deepEqual(result.citationsWithoutReference, []);
  }
  const orphans = crossCheck('PRIVADO (Paz Ríos, 2020) y PRIVADO Vega (2022).', 'apa', refs);
  assert.deepEqual(orphans.citationsWithoutReference, [
    { marker: '(Paz Ríos, 2020)', occurrences: 1 }, { marker: 'Vega (2022)', occurrences: 1 },
  ]);
});
