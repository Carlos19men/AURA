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

it('uses the operation to select the AURA audience even if a client supplies another service ID', async () => {
  const seen: string[] = [];
  const guard = new Access({
    async verify(token, audience) {
      expect(token).toBe(headers.authorization);
      seen.push(audience);
      return { ...session, scopes: [...session.scopes, 'veritas:read', 'veritas:audit'] };
    },
    async confirmation() {
      return confirmation;
    },
  });
  const request = { ...headers, 'x-service-id': 'g1.syncacademia' };
  await guard.read(request, 'chronostudy:read');
  await guard.read(request, 'veritas:read');
  await guard.write(request, 'chronostudy_create', confirmation.body);
  await expect(guard.write(request, 'veritas_audit', confirmation.body)).rejects.toMatchObject({
    code: 'INVALID_CONFIRMATION',
  });
  expect(seen).toEqual(['g3.chronostudy', 'g3.veritas', 'g3.chronostudy', 'g3.veritas']);
});

it.each([
  [{ expiresAt: 0 }, 'INVALID_DELEGATION'],
  [{ revoked: true }, 'INSUFFICIENT_PERMISSION'],
] as const)('denies a session changed during confirmation (%s)', async (change, code) => {
  const identity = { ...session };
  const guard = new Access({
    verify: async () => identity,
    async confirmation() {
      Object.assign(identity, change);
      return confirmation;
    },
  });
  await expect(guard.write(headers, 'chronostudy_create', confirmation.body)).rejects.toMatchObject({
    code,
  });
});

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
      { expiresAt: Infinity },
      { operation: 'wrong' },
    ]) {
      await expect(check({ ...grant, ...changed })).rejects.toMatchObject({ status: 403 });
    }
    await expect(
      setup(owner, grant).write({ authorization: 'synthetic' }, operation, grant.body),
    ).rejects.toMatchObject({ status: 400 });
  },
);

it('binds the Boomerang preview to the exact plan and requires delegated tutoring access', async () => {
  const tutoringStamp = 'a'.repeat(64);
  const approval = { ...confirmation, tutoringStamp };
  const write = (identity: Delegation, grant = approval) =>
    setup(identity, grant).write(headers, 'chronostudy_create', confirmation.body);
  await expect(write(session)).rejects.toMatchObject({ code: 'INVALID_CONFIRMATION' });
  const linked = { ...session, scopes: [...session.scopes, 'boomerang:read', 'veritas:audit'] };
  const { digest } = await write(linked);
  expect((await write(linked, { ...approval, tutoringStamp: 'b'.repeat(64) })).digest).not.toBe(digest);
  expect((await setup(linked).write(headers, 'chronostudy_create', confirmation.body)).digest).not.toBe(
    digest,
  );
  for (const invalid of ['', 'session-id', 'x'.repeat(64), 'a'.repeat(65)]) {
    await expect(write(linked, { ...approval, tutoringStamp: invalid })).rejects.toMatchObject({
      status: 403,
    });
  }
  await expect(
    setup(linked, { ...approval, operation: 'veritas_audit' }).write(headers, 'veritas_audit', approval.body),
  ).rejects.toMatchObject({ status: 403 });
});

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

it('passes the authenticated write context to the platform for confirmation verification', async () => {
  const calls: unknown[][] = [];
  const grant = { ...confirmation, operation: 'chronostudy_revise', target: 'original-plan' };
  const guard = new Access({
    verify: async () => ({ ...session, scopes: ['chronostudy:revise'] }),
    async confirmation(...args) {
      calls.push(args);
      return grant;
    },
  });
  await guard.write(
    { ...headers, 'x-student-id': 'another' },
    'chronostudy_revise',
    grant.body,
    grant.target,
  );
  expect(calls).toEqual([['action', { ...grant, key: 'attempt' }]]);
});
