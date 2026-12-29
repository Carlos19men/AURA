import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { Ajv2020 } from 'ajv/dist/2020.js';
import formats from 'ajv-formats';
import { LocalAnalyzer } from '../../dist/refcheck/analysis/analysis.js';
import { resolveReference } from '../../dist/refcheck/resolution/resolve.js';
import { bibliography } from '../../dist/refcheck/export/bibliography.js';

const spec = JSON.parse(readFileSync(new URL('../../../../contracts/grupo2/refcheck.openapi.json', import.meta.url), 'utf8'));
const ajv = formats(new Ajv2020({ strict: false }));
ajv.addSchema(spec, 'refcheck', undefined, false);
const validate = (key, value) => assert.ok(ajv.validate('refcheck#/components/schemas/' + key, value), JSON.stringify(ajv.errors));
const analyzer = new LocalAnalyzer(() => new Date('2026-12-29T12:00:00Z'));
const analyze = lines => analyzer.analyze(lines.map((rawText, i) => ({
  id: 'ref-' + (i + 1), position: i + 1, rawText,
})), 'auto', () => Promise.resolve());
const decision = (expectedVersion, candidateId) => ({ expectedVersion, decision: candidateId
  ? { kind: 'select_candidate', candidateId } : { kind: 'no_candidate_matches' } });

test('RC-04 · choose a stored candidate, reject stale edits and allow a second decision', async () => {
  const { results: [ref] } = await analyze(['Ríos, P. (2019). Datos en redes.']);
  assert.equal(ref.status, 'doubtful');
  assert.throws(() => resolveReference(ref, decision(1, 'foreign')), /INVALID_OR_INSUFFICIENT_INPUT/);
  const selected = resolveReference(ref, decision(1, ref.candidates[1].candidateId));
  validate('ReferenceResult', selected);
  assert.equal(selected.version, 2);
  assert.equal(selected.statusBasis, 'student_resolution');
  assert.equal(selected.status, 'with_discrepancies');
  assert.equal(selected.matchedRecord, ref.candidates[1]);
  assert.equal(selected.discrepancies[0].field, 'title');
  assert.throws(() => resolveReference(selected, decision(1)), /VERSION_OR_IDEMPOTENCY_CONFLICT/);
  const rejected = resolveReference(selected, decision(2));
  validate('ReferenceResult', rejected);
  assert.equal(rejected.status, 'not_found');
  assert.equal(rejected.needsManualReview, true);
  assert.equal(rejected.matchedRecord, null);
  assert.equal(rejected.version, 3);
  assert.equal(rejected.candidates.length, 2);
  assert.equal(ref.version, 1);
  assert.equal(bibliography('a', 2, 'apa', [selected]).entries[0].basis, 'official_record');
  assert.equal(bibliography('a', 3, 'apa', [rejected]).entries[0].basis, 'as_written');
});

test('RC-04 · exact candidate, ineligible reference, required style', async () => {
  const { results: [ref] } = await analyze(['Vega, A. (2022). Redes del Orinoco. doi:10.9999/red']);
  const input = decision(1, ref.candidates[0].candidateId);
  assert.throws(() => resolveReference(ref, input), /STATE_CONFLICT/);
  const chosen = resolveReference({ ...ref, status: 'doubtful' }, input);
  assert.equal(chosen.status, 'verified');
  assert.equal(chosen.needsManualReview, false);
  assert.throws(() => bibliography('a', 2, 'auto', [chosen]), /INVALID_OR_INSUFFICIENT_INPUT/);
});

test('RC-04 · Pérez, unresolved, Díaz and duplicate have stable exports', async () => {
  const { results } = await analyze([
    'Pérez, J. (2010). El río.', 'Notas inéditas', 'Díaz, M. (2023). Bosques del sur. doi:10.9999/bosques',
    'Díaz, M. (2023). Bosques del sur. doi:10.9999/bosques',
  ]);
  const apa = bibliography('a', 4, 'apa', results);
  const ieee = bibliography('a', 4, 'ieee', results);
  for (const output of [apa, ieee]) {
    validate('Bibliography', output);
    assert.equal(output.auditVersion, 4);
    assert.deepEqual(output.omittedDuplicates, ['ref-4']);
    assert.equal(output.text, output.entries.map(entry => entry.formatted).join('\n'));
    assert.deepEqual(output, bibliography('a', 4, output.style, [...results].reverse()));
    assert.deepEqual(output.entries.map(entry => entry.order), [1, 2, 3]);
  }
  assert.equal(apa.text, 'Díaz, M. (2023). Bosques del sur. https://doi.org/10.9999/bosques\nNotas inéditas\nPérez, J. (2010). El río.');
  assert.equal(ieee.text, '[1] J. Pérez, “El río”, 2010.\n[2] Notas inéditas\n[3] M. Díaz, “Bosques del sur”, 2023. doi: 10.9999/bosques');
  assert.deepEqual(ieee.entries.map(entry => entry.basis), ['as_written', 'as_written', 'official_record']);
});
