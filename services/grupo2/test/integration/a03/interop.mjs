// Run separately after building both workspaces. Never load a real platform identity.
import 'reflect-metadata';
import assert from 'node:assert/strict';
import { createHmac, randomUUID } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { NestFactory } from '@nestjs/core';
import { AppModule } from '../../../dist/app.module.js';
import { Jobs } from '../../../dist/operations/jobs.js';
import { IntakeWorker } from '../../../dist/refcheck/intake/worker.js';
import { LOCAL_TOKEN, loadConfig } from '../../../dist/shared/config.js';
import { configureHttp, HTTP_OPTIONS } from '../../../dist/shared/shared.module.js';
import { simulateReuse } from './simulator.mjs';

const database = process.env.G2_TEST_DATABASE_URL;
assert.ok(database && new URL(database).pathname.endsWith('_test') &&
  new URL(database).searchParams.get('schema') === 'grupo2', 'Use a disposable _test database with schema=grupo2');
assert.ok(process.argv[2], 'Pass the local path to the compiled G3 veritas/refcheck.js');
const { refCheckLinks, refCheckReader } = await import(pathToFileURL(process.argv[2]).href);
const ownerId = 'int01-' + randomUUID();
const draftId = 'draft-01';
const scope = 'refcheck:read';
const api = '/api/v1/refcheck';
const config = loadConfig({ GRUPO2_MODE: 'local', DATABASE_URL: database });
const app = await NestFactory.create(AppModule.register(config), { ...HTTP_OPTIONS, logger: false, abortOnError: false });

function bearer(permission) {
  const iat = Math.floor(Date.now() / 1000);
  const claims = { iss: LOCAL_TOKEN.issuer, azp: LOCAL_TOKEN.issuer, sub: ownerId, aud: 'g2.refcheck',
    role: 'USER', scope: permission, iat, exp: iat + 90, jti: randomUUID() };
  const input = [{ alg: 'HS256', typ: 'JWT' }, claims].map(x => Buffer.from(JSON.stringify(x)).toString('base64url')).join('.');
  return 'Bearer ' + input + '.' + createHmac('sha256', LOCAL_TOKEN.secret).update(input).digest('base64url');
}

const jobs = app.get(Jobs);
try {
  configureHttp(app);
  await app.listen(0, '127.0.0.1');
  const pending = await jobs.transaction(db => db.$queryRaw`SELECT id FROM grupo2.jobs
    WHERE status IN ('queued', 'processing') LIMIT 1`);
  assert.equal(pending.length, 0, 'Use an isolated database without pending jobs or competing workers');
  const origin = await app.getUrl();
  const get = (path, { signal } = {}) => {
    assert.ok(path.startsWith(api + '/'));
    return fetch(origin + path, { signal, redirect: 'error', cache: 'no-store', headers: { authorization: bearer(scope) } });
  };
  const text = ['Vega, A. (2022). Redes del Orinoco. Datos, 4, 10-18. https://doi.org/10.9999/red',
    ...Array.from({ length: 49 }, (_, i) => 'Autor, A. (2020). Obra sin identificar ' + i + '.'),
    'Paz, B. (2021). Mapas de Caracas. doi:10.9999/map'].join('\n');
  const response = await fetch(origin + api + '/auditorias', {
    method: 'POST', redirect: 'error', headers: { authorization: bearer('refcheck:write'),
      'idempotency-key': randomUUID(), 'content-type': 'application/json' },
    body: JSON.stringify({ label: null, styleHint: 'auto', source: { kind: 'pasted_references', text } }),
  });
  assert.equal(response.status, 202);
  const { operationId, statusUrl } = (await response.json()).data;
  await app.get(IntakeWorker).tick();
  const { data: job } = await (await get(statusUrl)).json();
  assert.equal(job.operationId, operationId);
  assert.equal(job.status, 'succeeded');
  const auditId = job.resultRefs.find(ref => ref.kind === 'audit').resourceId;
  const consent = new AbortController();
  const grant = { ownerId, draftId, auditId, operationId, version: 1, scope, purpose: 'veritas',
    expiresAt: Date.now() + 60_000, signal: consent.signal };
  const authorize = async (owner, draft, permission) => {
    assert.deepEqual([owner, draft, permission], [ownerId, draftId, scope]);
    return grant;
  };
  const platform = { grant, now: Date.now, get: async (path, init) => (await get(path, init)).json(), analyze() {} };
  const pages = [];
  const reader = refCheckReader(authorize, async (path, init) => {
    const result = await get(path, init);
    if (path.includes('/referencias?')) pages.push((await result.clone().json()).data.items.length);
    return result;
  });
  const read = citations => refCheckLinks(ownerId, draftId, citations, reader);
  const simulate = citations => simulateReuse({ ownerId, draftId, auditId, version: 1, citations }, platform);
  const citations = ['Vega, A. https://doi.org/10.9999/red.', '10.9999/map'];
  const actual = await read(citations);
  assert.deepEqual(pages, [50, 1]);
  const links = actual.links.filter(Boolean);
  assert.deepEqual(links.map(link => link.doi), ['10.9999/red']);
  assert.deepEqual(Object.keys(links[0]).sort((a, b) => a.localeCompare(b)),
    ['doi', 'referenceId', 'retrievedAt', 'source', 'version']);
  assert.deepEqual(await simulate(citations), { auditId, version: 1, links });
  console.log('A-03 · 50 + 1 referencias, un DOI verificado, sin la discrepancia de año');
  async function rejected(input) {
    await assert.rejects(read(input), { code: 'CONFIRM_INDEPENDENT_REVIEW' });
    assert.deepEqual(await simulate(input), { decision: 'confirm_independent_review' });
  }
  await rejected(['10.9999/red', '10.9999/RED']);
  await rejected(['10.9999/red', 'Vega 10.9999/red y 10.5555/other']);
  grant.version++;
  await rejected(citations);
  grant.version--;
  consent.abort();
  await rejected(citations);
  console.log('A-03 · ambos lectores interrumpen ante duplicado, ambigüedad, versión distinta y revocación');
} finally {
  try {
    await jobs.transaction(async db => {
      await db.$executeRaw`DELETE FROM grupo2.audits WHERE owner=${ownerId}`;
      await db.$executeRaw`DELETE FROM grupo2.receipts WHERE subject=${ownerId}`;
      await db.$executeRaw`DELETE FROM grupo2.jobs WHERE owner=${ownerId}`;
      await db.$executeRaw`DELETE FROM grupo2.outbox WHERE recipient=${ownerId}`;
    });
  } finally {
    await app.close();
  }
}
