// Run separately against the trusted, compiled chat-api signer. No platform credentials or network.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { verifyDelegatedToken } from '../../dist/shared/identity.js';
import { OPERATIONS } from '../../dist/shared/operations.js';

const [path, mode] = process.argv.slice(2);
if (!path || (mode && mode !== '--require-ready')) {
  throw new Error('Usage: node chat.mjs <delegated-token.signer.js> [--require-ready]');
}
const chat = await import(pathToFileURL(path).href);
const issuer = 'aura.chat-api';
const secret = randomUUID();
const now = new Date();
const subject = randomUUID();
const rows = [];
const services = ['g2.refcheck', 'g2.boomerang'];

function issue(audience, role, permission) {
  const { ok, scopes } = chat.validateDelegatedScopes(audience, role, [permission]);
  if (!ok) return null;
  assert.deepEqual(scopes, [permission]);
  return chat.signDelegatedJwt({ issuer, secret, subject, audience, role, scopes, now, ttlSeconds: 120 }).token;
}

function check(audience, role, permission) {
  if (!chat.isSupportedDelegatedAudience(audience)) return 'audience_pending';
  if (role === 'ADMIN') {
    assert.equal(chat.validateDelegatedScopes(audience, 'USER', [permission]).ok, false,
      'The chat signer must not delegate an elevated permission to a student');
  }
  const token = issue(audience, role, permission);
  if (!token) return 'permission_pending';
  const actor = verifyDelegatedToken(token, audience, { issuer, secret }, now);
  assert(actor?.subject === subject && actor.role === role && actor.permissions.has(permission),
    'The service did not accept the delegated identity');
  for (const other of services) {
    if (other !== audience) assert.equal(verifyDelegatedToken(token, other, { issuer, secret }, now), null);
  }
  return 'compatible';
}

// A credential the current chat actually supports must never be accepted as either G2 identity.
const foreign = issue('g1.syncnotes', 'USER', 'syncnotes:read');
assert(foreign, 'Expected a working SyncNotes control credential');
for (const audience of services) {
  assert.equal(verifyDelegatedToken(foreign, audience, { issuer, secret }, now), null);
  const contract = new URL('../../../../contracts/grupo2/' + audience.slice(3) + '.openapi.json', import.meta.url);
  const { paths, info } = JSON.parse(readFileSync(contract, 'utf8'));
  for (const [operationId, policy] of Object.entries(OPERATIONS)) {
    if (policy.service !== audience) continue;
    const { permission, confirmation } = policy;
    const spec = paths[policy.path][policy.method.toLowerCase()];
    assert.equal(spec.operationId, operationId);
    const role = /:(admin|coordination)$/.test(permission) ? 'ADMIN' : 'USER';
    rows.push({ operationId, version: info.version, audience, permission, role, confirmation,
      candidate: spec['x-agent'].exposed, result: check(audience, role, permission) });
  }
}
assert.equal(rows.length, Object.keys(OPERATIONS).length);
const pending = rows.filter(row => row.result !== 'compatible').length;
console.log(JSON.stringify({ date: now.toISOString(), environment: 'local', issuer,
  check: 'delegated_identity', foreignRejected: true, pending, rows }, null, 2));
if (mode === '--require-ready' && pending) process.exitCode = 1;
