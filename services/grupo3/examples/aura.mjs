// Run against trusted local builds of AURA. No network, real identity or configured signing key.
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { Access } from '../dist/shared/access.js';

const [, , issuerPath, verifierPath] = process.argv;
assert.ok(issuerPath && verifierPath, 'Pass the compiled chat issuer and delegated verifier paths');
const { DelegatedIdentityService } = await import(pathToFileURL(issuerPath).href);
const { verifyDelegatedJwt, extractBearerTokenFromHeader } = await import(pathToFileURL(verifierPath).href);
const secret = randomBytes(48).toString('hex');
const config = { AURA_DELEGATED_TOKEN_SECRET: secret };
const issuer = new DelegatedIdentityService({ get: (key) => config[key] });
const user = { userId: randomUUID(), role: 'USER', email: 'test@example.invalid', displayName: null };
const issue = (audience, scope) =>
  issuer.buildAuthorizedHeaders(user, { audience, scopes: [scope] }).Authorization;
function verify(header, expectedAudience) {
  const token = extractBearerTokenFromHeader(header);
  if (!token) return null;
  const result = verifyDelegatedJwt(token, { secret, expectedIssuer: 'aura.chat-api', expectedAudience });
  if (!result.ok) return null;
  const { serviceId, keyId, subject, expiresAt, scopes } = result.identity;
  assert.equal(serviceId, 'aura.chat-api');
  assert.equal(keyId, 'aura-delegated-v1');
  return { ownerId: subject, expiresAt: expiresAt * 1000, scopes };
}

const access = new Access({ verify, confirmation: async () => null });
for (const service of ['syncacademia', 'syncnotes']) {
  const target = 'g1.' + service;
  const authorization = issue(target, service + ':read');
  assert.equal(verify(authorization, target)?.ownerId, user.userId);
  for (const scope of ['chronostudy:read', 'veritas:read']) {
    await assert.rejects(access.read({ authorization }, scope), { code: 'INVALID_DELEGATION' });
  }
}
console.log('Two G1 credentials verified for G1 and rejected by both G3 services.');

// Report an unsupported audience separately from a valid credential lacking confirmation.
function request(audience, scope) {
  try {
    return issue(audience, scope);
  } catch (error) {
    const code = error.getResponse?.().code;
    if (!['DELEGATED_AUDIENCE_INVALID', 'DELEGATED_SCOPE_FORBIDDEN'].includes(code)) throw error;
    console.log(audience, scope, code);
    return null;
  }
}

let accepted = 0;
for (const name of ['chronostudy', 'veritas']) {
  const url = new URL('../../../contracts/grupo3/' + name + '.openapi.json', import.meta.url);
  const { paths } = JSON.parse(readFileSync(url, 'utf8'));
  for (const path of Object.values(paths)) {
    for (const operation of Object.values(path)) {
      const scope = operation['x-permission'];
      const authorization = request('g3.' + name, scope);
      if (!authorization) continue;
      const headers = { authorization, 'idempotency-key': randomUUID(), 'x-confirmation-id': randomUUID() };
      if (operation['x-confirmationPolicy'] === 'explicit') {
        await assert.rejects(access.write(headers, operation.operationId, {}), {
          code: 'INVALID_CONFIRMATION',
        });
      } else {
        assert.equal(await access.read(headers, scope), user.userId);
      }
      accepted++;
    }
  }
}
console.log(accepted + '/7 G3 operations reached authorization. No writes or confirmations issued.');
for (const service of ['refcheck', 'boomerang']) {
  const target = 'g2.' + service;
  const authorization = request(target, service + ':read');
  if (authorization) {
    assert.equal(verify(authorization, target)?.ownerId, user.userId);
    console.log(target, 'separate read credential issued');
  }
}
