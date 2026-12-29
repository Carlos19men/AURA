import { createHmac } from 'node:crypto';
import { ChatUserRole } from '../../conversations/conversations.constants.js';
import { signDelegatedJwt, validateDelegatedScopes } from './delegated-token.signer.js';
import { DelegatedAudience, DelegatedScope } from './delegated-token.types.js';

const TEST_SECRET = 'aura-chat-09-delegated-signing-secret-2026-test';

describe('delegated-token.signer', () => {
  it('signs a compact HS256 JWT with issuer, audience, subject, role, scopes, and TTL', () => {
    const fixedNow = new Date('2026-12-27T20:00:00.000Z');
    const { token, claims } = signDelegatedJwt({
      secret: TEST_SECRET,
      issuer: 'aura.chat-api',
      subject: '550e8400-e29b-41d4-a716-446655440000',
      audience: DelegatedAudience.SYNCNOTES,
      role: ChatUserRole.USER,
      scopes: [DelegatedScope.SYNCNOTES_READ, DelegatedScope.SYNCNOTES_WRITE],
      ttlSeconds: 120,
      keyId: 'aura-delegated-v1',
      now: fixedNow,
      jti: '11111111-1111-4111-8111-111111111111',
    });

    const parts = token.split('.');
    expect(parts).toHaveLength(3);

    const header = JSON.parse(Buffer.from(parts[0]!, 'base64url').toString('utf8'));
    const payload = JSON.parse(Buffer.from(parts[1]!, 'base64url').toString('utf8'));
    const expectedSig = createHmac('sha256', TEST_SECRET)
      .update(`${parts[0]}.${parts[1]}`)
      .digest('base64url');

    expect(header).toEqual({ alg: 'HS256', typ: 'JWT', kid: 'aura-delegated-v1' });
    expect(payload).toEqual(claims);
    expect(parts[2]).toBe(expectedSig);
    expect(claims.iss).toBe('aura.chat-api');
    expect(claims.aud).toBe('g1.syncnotes');
    expect(claims.sub).toBe('550e8400-e29b-41d4-a716-446655440000');
    expect(claims.azp).toBe('aura.chat-api');
    expect(claims.exp - claims.iat).toBe(120);
  });

  it('validates delegated scopes per audience and user role', () => {
    expect(
      validateDelegatedScopes(DelegatedAudience.SYNCACADEMIA, ChatUserRole.USER, [
        DelegatedScope.SYNCACADEMIA_READ,
        DelegatedScope.SYNCACADEMIA_WRITE,
      ]),
    ).toEqual({
      ok: true,
      scopes: [DelegatedScope.SYNCACADEMIA_READ, DelegatedScope.SYNCACADEMIA_WRITE],
    });

    expect(
      validateDelegatedScopes(DelegatedAudience.SYNCACADEMIA, ChatUserRole.USER, [
        DelegatedScope.SYNCACADEMIA_ADMIN,
      ]),
    ).toEqual({
      ok: false,
      invalidScopes: [DelegatedScope.SYNCACADEMIA_ADMIN],
    });

    expect(
      validateDelegatedScopes(DelegatedAudience.SYNCACADEMIA, ChatUserRole.ADMIN, [
        DelegatedScope.SYNCACADEMIA_ADMIN,
      ]),
    ).toEqual({
      ok: true,
      scopes: [DelegatedScope.SYNCACADEMIA_ADMIN],
    });

    expect(
      validateDelegatedScopes(DelegatedAudience.SYNCNOTES, ChatUserRole.USER, [
        DelegatedScope.SYNCACADEMIA_READ,
      ]),
    ).toEqual({
      ok: false,
      invalidScopes: [DelegatedScope.SYNCACADEMIA_READ],
    });
  });
});
