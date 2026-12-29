import { expect, it } from 'vitest';
import { Access, Platform, type Delegation, type Confirmation } from '../src/shared/access.js';

const headers = { authorization: 'synthetic', 'idempotency-key': 'attempt', 'x-confirmation-id': 'action' };
const session: Delegation = {
  ownerId: 'test-student',
  expiresAt: Date.now() + 60000,
  scopes: ['chronostudy:create', 'chronostudy:read'],
};
const confirmation: Confirmation = {
  ownerId: session.ownerId,
  operation: 'chronostudy_create',
  target: '',
  body: { topic: 'Graph theory' },
  expiresAt: session.expiresAt,
};
function setup(identity = session, approval = confirmation) {
  return new Access({ verify: async () => identity, confirmation: async () => approval });
}

it('denies access with no platform adapter, even with a plausible id or headers', async () => {
  const guard = new Access(new Platform());
  await expect(
    guard.read({ ...headers, 'x-student-id': 'test-student' }, 'chronostudy:read'),
  ).rejects.toMatchObject({ status: 401 });
});

it('requires fresh delegated access with the correct scope on every read', async () => {
  await expect(setup().read({ authorization: 'synthetic' }, 'chronostudy:read')).resolves.toBe(
    session.ownerId,
  );
  await expect(setup().read({}, 'chronostudy:read')).rejects.toMatchObject({ status: 401 });
  await expect(setup({ ...session, expiresAt: 0 }).read(headers, 'chronostudy:read')).rejects.toMatchObject({
    status: 401,
  });
  await expect(setup().read(headers, 'veritas:read')).rejects.toMatchObject({ status: 403 });
  await expect(setup({ ...session, revoked: true }).read(headers, 'chronostudy:read')).rejects.toMatchObject({
    status: 403,
  });
});

it.each(['chronostudy_create', 'chronostudy_revise', 'veritas_audit'] as const)(
  'binds %s to owner, operation, input and expiry',
  async (operation) => {
    const owner = { ...session, scopes: ['chronostudy:create', 'chronostudy:revise', 'veritas:audit'] };
    const grant = { ...confirmation, operation };
    const check = (value: Confirmation) => setup(owner, value).write(headers, operation, grant.body);
    await expect(check(grant)).resolves.toMatchObject({ ownerId: owner.ownerId, operation, key: 'attempt' });
    for (const changed of [
      { body: {} },
      { target: 'other' },
      { ownerId: 'not-me' },
      { expiresAt: 0 },
      { operation: 'wrong' },
    ]) {
      await expect(check({ ...grant, ...changed })).rejects.toMatchObject({ status: 403 });
    }
    await expect(
      setup(owner, grant).write({ authorization: 'synthetic' }, operation, grant.body),
    ).rejects.toMatchObject({ status: 400 });
  },
);

it('binds the confirmed RefCheck selection to the write and requires delegated read access', async () => {
  const grant = {
    ...confirmation,
    operation: 'veritas_audit',
    refCheck: { auditId: 'review-1', version: 2 },
  };
  const owner = { ...session, scopes: ['veritas:audit'] };
  const write = (approval: Confirmation) =>
    setup(owner, approval).write(headers, 'veritas_audit', grant.body);
  await expect(write(grant)).rejects.toMatchObject({ status: 403 });
  owner.scopes.push('refcheck:read');
  const linked = await write(grant);
  for (const refCheck of [
    undefined,
    { auditId: 'review-2', version: 2 },
    { auditId: 'review-1', version: 3 },
  ]) {
    const changed = await write({ ...grant, refCheck });
    expect(changed.digest).not.toBe(linked.digest);
  }
  for (const refCheck of [
    { auditId: '..', version: 1 },
    { auditId: 'review-1', version: 0 },
  ]) {
    await expect(write({ ...grant, refCheck })).rejects.toMatchObject({ status: 403 });
  }
});

it('scopes rate limits to the student and service', async () => {
  const guard = setup({ ...session, scopes: ['chronostudy:read', 'veritas:read'] });
  for (let i = 0; i < 30; i++) await guard.read(headers, 'chronostudy:read');
  await expect(guard.read(headers, 'chronostudy:read')).rejects.toMatchObject({ status: 429 });
  await expect(guard.read(headers, 'veritas:read')).resolves.toBe(session.ownerId);
});
