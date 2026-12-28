import assert from 'node:assert/strict';
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { ASYNCAPI, currentFingerprints, verifyPackage } from './verify.mjs';

const packageDirectory = join(dirname(fileURLToPath(import.meta.url)), '..');
const REFCHECK = 'refcheck.openapi.json';
const AUDITS = '/api/v1/refcheck/auditorias';

async function findingsAfter(t, file, mutate) {
  const copy = mkdtempSync(join(tmpdir(), 'grupo2-contracts-'));
  t.after(() => rmSync(copy, { recursive: true }));
  cpSync(packageDirectory, copy, { recursive: true, filter: (source) => !source.includes('verificacion') });
  const recorded = currentFingerprints(copy);
  if (mutate) {
    const path = join(copy, file);
    const source = readFileSync(path, 'utf8');
    if (file.endsWith('.json')) {
      const document = JSON.parse(source);
      mutate(document);
      writeFileSync(path, JSON.stringify(document));
    } else {
      writeFileSync(path, mutate(source));
    }
  }
  const { findings } = await verifyPackage(copy, recorded);
  return findings.filter((finding) => finding.file === file || finding.file === REFCHECK);
}

const has = (findings, file, operation, rule) =>
  findings.some((f) => f.file === file && f.operation === operation && f.rule === rule);

test('the committed package has no defects and matches its recorded fingerprints', async () => {
  const recorded = JSON.parse(readFileSync(new URL('./fingerprints.json', import.meta.url), 'utf8'));
  assert.deepEqual((await verifyPackage(packageDirectory, recorded)).findings, []);
});

test('a broken reference and a missing required header are both located by file and operation', async (t) => {
  const findings = await findingsAfter(t, REFCHECK, (document) => {
    document.paths[AUDITS].get.responses['200'].content['application/json'].schema.properties.meta.$ref = '#/components/schemas/Nope';
    const start = document.paths[AUDITS].post;
    start.parameters = start.parameters.filter((parameter) => parameter.name !== 'Idempotency-Key');
  });
  assert.ok(has(findings, REFCHECK, 'refcheck_listar_auditorias', 'unresolved-ref'));
  assert.ok(has(findings, REFCHECK, 'refcheck_iniciar_auditoria', 'idempotency-key'));
});

test('reports a contract that is absent from the package', async (t) => {
  const copy = mkdtempSync(join(tmpdir(), 'grupo2-contracts-'));
  t.after(() => rmSync(copy, { recursive: true }));
  cpSync(packageDirectory, copy, { recursive: true, filter: (source) => !/verificacion|boomerang\.openapi/.test(source) });
  assert.ok(has((await verifyPackage(copy)).findings, 'boomerang.openapi.json', null, 'missing-file'));
});

const mutations = [
  ['missing confirmation header', 'confirmation-header', 'refcheck_eliminar_datos', (d) => {
    const operation = d.paths[AUDITS].delete;
    operation.parameters = operation.parameters.filter((p) => p.name !== 'X-Confirmation-Id');
  }],
  ['undeclared path parameter', 'path-parameters', 'refcheck_consultar_auditoria', (d) => {
    d.paths[`${AUDITS}/{auditId}`].get.parameters = [];
  }],
  ['request example that breaks its schema', 'example', 'refcheck_iniciar_auditoria', (d) => {
    d.paths[AUDITS].post.requestBody.content['application/json'].example.styleHint = 'mla';
  }],
  ['problem example with the wrong status', 'example', 'refcheck_iniciar_auditoria', (d) => {
    const examples = d.paths[AUDITS].post.responses['401'].content['application/problem+json'].examples;
    Object.values(examples)[0].value.status = 403;
  }],
  ['permission that differs from the sheet', 'sheet', 'refcheck_iniciar_auditoria', (d) => {
    d.paths[AUDITS].post['x-permissions'] = ['refcheck:admin'];
  }],
  ['error that the sheet documents but OpenAPI drops', 'sheet', 'refcheck_iniciar_auditoria', (d) => {
    delete d.paths[AUDITS].post.responses['413'];
  }],
  ['document that is not valid OpenAPI', 'openapi-schema', null, (d) => {
    delete d.info.title;
  }],
  ['document that is no longer a draft', 'draft', null, (d) => {
    d['x-integration-state'] = 'integrated';
  }],
];
for (const [name, rule, operation, mutate] of mutations) {
  test(`detects: ${name}`, async (t) => {
    assert.ok(has(await findingsAfter(t, REFCHECK, mutate), REFCHECK, operation, rule));
  });
}

test('detects a sheet that disagrees with OpenAPI and a changed fingerprint', async (t) => {
  const findings = await findingsAfter(t, 'REFCHECK.md', (source) => source.replace('GET /fuentes |', 'GET /origenes |'));
  assert.ok(has(findings, REFCHECK, 'refcheck_consultar_fuentes', 'sheet'));
  assert.ok(has(findings, 'REFCHECK.md', null, 'fingerprint'));
});

test('detects an invalid message example and an invalid AsyncAPI document', async (t) => {
  const findings = await findingsAfter(t, ASYNCAPI, (document) => {
    document.components.messages.refcheck_auditoria_finalizada.examples[0].payload.schemaVersion = 'one';
    delete document.info.title;
  });
  assert.ok(has(findings, ASYNCAPI, 'refcheck_auditoria_finalizada', 'example'));
  assert.ok(has(findings, ASYNCAPI, null, 'asyncapi-schema'));
});
