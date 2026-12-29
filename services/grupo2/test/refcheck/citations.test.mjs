import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Ajv2020 } from 'ajv/dist/2020.js';
import formats from 'ajv-formats';
import { splitDocument, LocalDocuments } from '../../dist/refcheck/documents/reader.js';
import { crossCheck } from '../../dist/refcheck/citations/check.js';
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
