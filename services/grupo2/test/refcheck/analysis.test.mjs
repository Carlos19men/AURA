import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Ajv2020 } from 'ajv/dist/2020.js';
import addFormats from 'ajv-formats';
import { LocalAnalyzer, scoring } from '../../dist/refcheck/analysis/analysis.js';
import { parse } from '../../dist/refcheck/analysis/parse.js';
import { catalog } from '../../dist/refcheck/analysis/catalog.js';

const document = JSON.parse(readFileSync(new URL('../../../../contracts/grupo2/refcheck.openapi.json', import.meta.url), 'utf8'));
const ajv = addFormats(new Ajv2020({ strict: false }));
ajv.addSchema(document, 'refcheck', undefined, false);
const validate = (key, value) => assert.ok(ajv.validate('refcheck#/components/schemas/' + key, value), JSON.stringify(ajv.errors));
const expected = {
  version: 'synthetic-v1',
  cases: [
    ['Vega, A. (2022). Redes del Orinoco. Datos, 4, 10-18. https://doi.org/10.9999/RED', 'verified'],
    ['Paz, B. (2021). Mapas de Caracas. doi:10.9999/map', 'with_discrepancies'],
    ['Díaz, M. (2023). Bosques del sur. doi:10.9999/red', 'wrong_doi'],
    ['Ríos, P. (2019). Datos en redes.', 'doubtful'],
    ['Ávila, J. (2018). Colecciones emergentes.', 'not_found'],
    ['Entrevista personal sin datos editoriales', 'unverifiable'],
    ['[7] A. Vega, “Redes del Orinoco”, Datos, vol. 4, pp. 10–18, 2022. doi:10.9999/red.', 'duplicate'],
  ],
};
const run = (rows, provider = catalog, progress = []) => new LocalAnalyzer(() => new Date('2026-12-20T00:00:00Z'), provider)
  .analyze(rows.map((rawText, i) => ({ id: 'ref-' + (i + 1), position: i + 1, rawText })), 'auto',
    n => { progress.push(n); return Promise.resolve(); });

test('RC-02 · seven ordered results, one per status and consistent review count', async () => {
  const progress = [];
  const { results, summary, sourceCoverage } = await run(expected.cases.map(([text]) => text), catalog, progress);
  assert.equal(scoring.calibrationVersion, expected.version);
  assert.deepEqual(results.map(r => [r.rawText, r.status]), expected.cases);
  assert.deepEqual(Object.values(summary.byStatus), Array(7).fill(1));
  assert.equal(summary.needsManualReview, results.filter(r => r.needsManualReview).length);
  assert.equal(summary.total, 7);
  assert.equal(progress.at(-1), 7);
  validate('StatusCounts', summary.byStatus);
  for (const r of results) validate('ReferenceResult', r);
  for (const coverage of sourceCoverage) validate('SourceCoverage', coverage);
  assert.equal(results[1].matchProbability, 0.97);
  assert.deepEqual(results[1].discrepancies, [{ field: 'year', writtenValue: '2021', officialValue: '2020', source: 'openalex' }]);
  assert.equal(results[2].duplicateOf, null);
  assert.equal(results[2].discrepancies[0].officialValue, '10.9999/bosques');
  assert.equal(results[3].candidates.length, 2);
  assert.equal(results[6].duplicateOf, 'ref-1');
});

test('preserves distinct titles and recognizes a local ISBN', async () => {
  assert.equal(parse(expected.cases[6][0]).pages, '10-18');
  const { results } = await run(['Paz, B. (2020). Mapas de Caracas.', 'Paz, B. (2020). Another subject.',
    'León, L. (2017). Catálogo de suelos. ISBN 978-0-306-40615-7']);
  assert.equal(results[1].duplicateOf, null);
  assert.equal(results[2].parsed.isbn, '9780306406157');
  assert.equal(results[2].matchedRecord.source, 'sib_local');
});

test('caps tied candidates and never merges two different works by author and year', async () => {
  const record = parse('Paz, B. (2020). Mapas de Caracas.');
  const records = Array.from({ length: 8 }, (_, i) => ({ id: 'id-' + i, record: { ...record, doi: '10.9999/a' + i } }));
  const { results } = await run(['Paz, B. (2020). Mapas de Caracas.'], {
    crossref: { find: () => records }, openalex: { find: () => [] }, sib_local: { find: () => [] },
  });
  assert.equal(results[0].status, 'doubtful');
  assert.equal(results[0].candidates.length, 5);
  assert.equal(results[0].matchedRecord, null);
});

test('long lists renew the lease and preserve unrecognized entries', async () => {
  const progress = [];
  const { results } = await run(Array(300).fill('Paz, B. (2020). Mapas de Caracas.'), catalog, progress);
  assert.equal(results.length, 300);
  assert.equal(progress[0], 10);
  assert.equal(progress.at(-1), 300);
  assert.equal(results[299].duplicateOf, 'ref-1');
  const raw = 'x'.repeat(200000);
  const other = await run([raw]);
  assert.equal(other.results[0].rawText.length, 200000);
  assert.equal(other.results[0].status, 'unverifiable');
});

test('mandatory outages fail the audit, optional outages remain visible', async () => {
  await assert.rejects(run(['Paz, B. (2020). Mapas de Caracas.'], { ...catalog, openalex: null }), /DEPENDENCY_UNAVAILABLE/);
  const { results } = await run(['Paz, B. (2020). Nada relacionado.'], { ...catalog, sib_local: null });
  assert.equal(results[0].checkedSources.at(-1).outcome, 'unavailable');
  assert.equal(results[0].needsManualReview, true);
});
