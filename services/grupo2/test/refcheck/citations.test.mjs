import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Ajv2020 } from 'ajv/dist/2020.js';
import formats from 'ajv-formats';
import { splitDocument, LocalDocuments } from '../../dist/refcheck/documents/reader.js';
import { crossCheck, inspectCitations } from '../../dist/refcheck/citations/check.js';
import { parse } from '../../dist/refcheck/analysis/parse.js';

const spec = JSON.parse(readFileSync(new URL('../../../../contracts/grupo2/refcheck.openapi.json', import.meta.url), 'utf8'));
const validate = formats(new Ajv2020({ strict: false })).compile({ ...spec.components.schemas.CitationCheck, components: spec.components });
const refs = ['Vega, A. (2022). Redes del Orinoco.', 'Paz, B. (2021). Mapas de Caracas.']
  .map((rawText, i) => ({ referenceId: 'r' + i, position: i + 1, parsed: parse(rawText) }));

test('IEEE counts repeated orphans and excludes surrounding text', () => {
  const check = crossCheck('PRIVADO [1], [3], [3]', 'ieee', refs);
  assert.ok(validate(check));
  assert.deepEqual(check.citationsWithoutReference, [{ marker: '[3]', occurrences: 2 }]);
  assert.deepEqual(check.uncitedReferences, [{ referenceId: 'r1', position: 2 }]);
  assert.ok(!JSON.stringify(check).includes('PRIVADO'));
  assert.equal(crossCheck(null, 'ieee', refs).applicable, false);
  assert.equal(crossCheck('[1] [2]', 'ieee', refs).applicable, true);
});

test('APA matches narrative and parenthetical markers, flags ambiguous surnames', () => {
  const body = 'Vega (2022) y (Paz, 2021) más (Díaz, 2024).';
  const check = crossCheck(body, 'apa', refs);
  assert.deepEqual(check.uncitedReferences, []);
  assert.deepEqual(check.citationsWithoutReference, [{ marker: '(Díaz, 2024)', occurrences: 1 }]);
  const both = crossCheck('(Paz, 2021)', 'apa', [...refs, { ...refs[1], referenceId: 'r3', position: 3 }]);
  assert.equal(both.citationsWithoutReference.length, 1);
  assert.equal(both.uncitedReferences.length, 3);
});

test('document and marker limits, missing section, unsupported file', () => {
  assert.throws(() => splitDocument('x'.repeat(1000001)), /DOCUMENT_TOO_LARGE/);
  assert.throws(() => splitDocument('no section'), /REFERENCES_SECTION_NOT_FOUND/);
  assert.throws(() => splitDocument('\0References'), /INVALID_OR_INSUFFICIENT_INPUT/);
  const check = crossCheck('[3] '.repeat(5001), 'ieee', refs);
  assert.equal(check.truncated, true);
  assert.equal(check.citationsWithoutReference[0].occurrences, 5000);
});

test('document authorization binds owner, connection and selected file', () => {
  const reader = new LocalDocuments();
  const selection = { kind: 'google_docs', connectionId: 'demo-local', externalDocumentId: 'demo-ieee' };
  assert.ok(reader.read('student-a', selection).includes('[3]'));
  assert.throws(() => reader.read('other', selection), /EXTERNAL_AUTHORIZATION_REQUIRED/);
  assert.throws(() => reader.read('student-a', { ...selection, externalDocumentId: 'https://example.org' }), /EXTERNAL_AUTHORIZATION_REQUIRED/);
  reader.revoke();
  assert.throws(() => reader.read('student-a', selection), /EXTERNAL_AUTHORIZATION_REQUIRED/);
});

const examples = ['Vega, A. (2020). Uno.', 'Paz, B. (2021). Dos.', 'Ríos, C. (2022). Tres.']
  .map((raw, i) => ({ referenceId: 'example-' + i, position: i + 1, parsed: parse(raw) }));

test('RC-05 recognizes grouped IEEE positions, inclusive ranges and locators', () => {
  for (const body of ['[1, 2] y [1-3]', '[1, 2–3]', '[1]–[3]', '[1, p. 4] y [2, 3]']) {
    const result = crossCheck(body, 'ieee', examples);
    assert.ok(validate(result));
    assert.deepEqual(result.uncitedReferences, [], body);
    assert.deepEqual(result.citationsWithoutReference, [], body);
  }
  const result = crossCheck('PRIVADO [1, 4] [1, 4] [2–3]', 'ieee', examples);
  assert.deepEqual(result.citationsWithoutReference, [{ marker: '[1, 4]', occurrences: 2 }]);
  assert.deepEqual(result.uncitedReferences, []);
  assert.equal(JSON.stringify(result).includes('PRIVADO'), false);
});

test('RC-05 checks each APA work and disambiguates coauthors without counting pages as years', () => {
  for (const [body, uncited] of [
    ['(Vega, 2020; Paz, 2021)', [3]], ['(Vega & Paz, 2020)', [2, 3]],
    ['(Vega, 2020, p. 4)', [2, 3]], ['(Vega, 2020, pp. 4–6; Paz, 2021; Rios, 2022)', []],
    ['Vega y Paz (2020) y Ríos (2022, p. 9)', [2]], ['(Vega et al., 2020)', [2, 3]],
  ]) {
    const result = crossCheck(body, 'apa', examples);
    assert.ok(validate(result));
    assert.deepEqual(result.uncitedReferences.map(x => x.position), uncited, body);
    assert.deepEqual(result.citationsWithoutReference, [], body);
  }
  const both = ['Vega, A. & Paz, B. (2020). Uno.', 'Vega, A. & Ríos, C. (2020). Dos.']
    .map((raw, i) => ({ referenceId: 'both-' + i, position: i + 1, parsed: parse(raw) }));
  assert.deepEqual(crossCheck('(Vega & Ríos, 2020)', 'apa', both).uncitedReferences, [{ referenceId: 'both-0', position: 1 }]);
  const missing = crossCheck('PRIVADO (Vega, 2020; Sol, 2024, p. 6)', 'apa', examples);
  assert.deepEqual(missing.citationsWithoutReference, [{ marker: 'Sol, 2024, p. 6', occurrences: 1 }]);
});

test('RC-05 bounds oversized ranges and grouped markers and never emits oversized excerpts', () => {
  const huge = crossCheck('[1-99999]', 'ieee', examples);
  assert.ok(validate(huge));
  assert.equal(huge.truncated, true);
  const exact = crossCheck('[1,2]'.repeat(2500), 'ieee', examples);
  assert.equal(exact.truncated, true);
  assert.ok(validate(crossCheck('[' + '1,'.repeat(350) + '9]', 'unknown', examples)));
});

test('RC-05 flags partial coverage for unsupported, ambiguous or truncated markers only', () => {
  assert.equal(inspectCitations('[1, 2] [1–3]', 'ieee', examples).incomplete, false);
  assert.equal(inspectCitations('(Vega, 2020; Paz, 2021, p. 5)', 'apa', examples).incomplete, false);
  assert.equal(inspectCitations('(Vega & Paz, 2020)', 'apa', examples).incomplete, true);
  assert.equal(inspectCitations('[3–1]', 'ieee', examples).incomplete, true);
  assert.equal(inspectCitations('[1-99999]', 'ieee', examples).incomplete, true);
  const unknown = inspectCitations('[1, 2] (Vega, 2020; Ríos, 2022)', 'unknown', examples);
  assert.deepEqual(unknown.report.uncitedReferences, []);
  assert.equal(unknown.incomplete, false);
});
