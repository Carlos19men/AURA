import { createHmac } from 'node:crypto';
import {
  DelegatedAudience,
  DelegatedTokenRejectReason,
  DelegatedUserRole,
} from './delegated-auth.constants.js';
import { verifyDelegatedJwt } from './delegated-token.verifier.js';

const SECRET = 'aura-chat-09-delegated-signing-secret-2026-test';
const ISSUER = 'aura.chat-api';
const FIXED_NOW = new Date('2026-12-27T20:00:00.000Z');
const FIXED_NOW_SEC = Math.floor(FIXED_NOW.getTime() / 1000);

function mintToken(
  payloadOverrides: Record<string, unknown> = {},
  options: {
    secret?: string;
    headerOverrides?: Record<string, unknown>;
  } = {},
): string {
  const header = {
    alg: 'HS256',
    typ: 'JWT',
    kid: 'aura-delegated-v1',
    ...options.headerOverrides,
  };
  const payload = {
    iss: ISSUER,
    sub: '550e8400-e29b-41d4-a716-446655440000',
    aud: DelegatedAudience.SYNCNOTES,
    azp: ISSUER,
    role: DelegatedUserRole.USER,
    scope: 'syncnotes:read syncnotes:write',
    iat: FIXED_NOW_SEC,
    nbf: FIXED_NOW_SEC,
    exp: FIXED_NOW_SEC + 120,
    jti: '11111111-1111-4111-8111-111111111111',
    ...payloadOverrides,
  };

  const encodedHeader = Buffer.from(JSON.stringify(header), 'utf8').toString(
    'base64url',
  );
  const encodedPayload = Buffer.from(JSON.stringify(payload), 'utf8').toString(
    'base64url',
  );
  const signingInput = `${encodedHeader}.${encodedPayload}`;
  const signature = createHmac('sha256', options.secret ?? SECRET)
    .update(signingInput)
    .digest('base64url');
  return `${signingInput}.${signature}`;
}

describe('verifyDelegatedJwt', () => {
  it('accepts a validly signed token for the expected issuer and audience', () => {
    const token = mintToken();
    const result = verifyDelegatedJwt(token, {
      secret: SECRET,
      expectedIssuer: ISSUER,
      expectedAudience: DelegatedAudience.SYNCNOTES,
      now: FIXED_NOW,
    });

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.identity.subject).toBe(
        '550e8400-e29b-41d4-a716-446655440000',
      );
      expect(result.identity.audience).toBe(DelegatedAudience.SYNCNOTES);
      expect(result.identity.scopes).toEqual([
        'syncnotes:read',
        'syncnotes:write',
      ]);
      expect(result.identity.role).toBe(DelegatedUserRole.USER);
    }
  });

  it('rejects missing, malformed, and unsupported-alg tokens', () => {
    expect(
      verifyDelegatedJwt('', {
        secret: SECRET,
        expectedIssuer: ISSUER,
        expectedAudience: DelegatedAudience.SYNCNOTES,
        now: FIXED_NOW,
      }),
    ).toEqual({ ok: false, reason: DelegatedTokenRejectReason.MISSING_TOKEN });

    expect(
      verifyDelegatedJwt('local-student-001', {
        secret: SECRET,
        expectedIssuer: ISSUER,
        expectedAudience: DelegatedAudience.SYNCNOTES,
        now: FIXED_NOW,
      }),
    ).toEqual({ ok: false, reason: DelegatedTokenRejectReason.MALFORMED_TOKEN });

    const algNoneToken = mintToken({}, { headerOverrides: { alg: 'none' } });
    expect(
      verifyDelegatedJwt(algNoneToken, {
        secret: SECRET,
        expectedIssuer: ISSUER,
        expectedAudience: DelegatedAudience.SYNCNOTES,
        now: FIXED_NOW,
      }),
    ).toEqual({ ok: false, reason: DelegatedTokenRejectReason.UNSUPPORTED_ALG });
  });

  it('rejects tokens signed with a wrong secret or tampered payload', () => {
    const wrongSecretToken = mintToken(
      {},
      { secret: 'different-signing-secret-that-must-fail-verification' },
    );
    expect(
      verifyDelegatedJwt(wrongSecretToken, {
        secret: SECRET,
        expectedIssuer: ISSUER,
        expectedAudience: DelegatedAudience.SYNCNOTES,
        now: FIXED_NOW,
      }),
    ).toEqual({
      ok: false,
      reason: DelegatedTokenRejectReason.INVALID_SIGNATURE,
    });

    const validToken = mintToken();
    const [h, , s] = validToken.split('.');
    const tamperedPayload = Buffer.from(
      JSON.stringify({
        iss: ISSUER,
        sub: '99999999-9999-4999-8999-999999999999',
        aud: DelegatedAudience.SYNCNOTES,
        azp: ISSUER,
        role: DelegatedUserRole.ADMIN,
        scope: 'syncnotes:admin',
        iat: FIXED_NOW_SEC,
        nbf: FIXED_NOW_SEC,
        exp: FIXED_NOW_SEC + 120,
        jti: '11111111-1111-4111-8111-111111111111',
      }),
      'utf8',
    ).toString('base64url');

    expect(
      verifyDelegatedJwt(`${h}.${tamperedPayload}.${s}`, {
        secret: SECRET,
        expectedIssuer: ISSUER,
        expectedAudience: DelegatedAudience.SYNCNOTES,
        now: FIXED_NOW,
      }),
    ).toEqual({
      ok: false,
      reason: DelegatedTokenRejectReason.INVALID_SIGNATURE,
    });
  });

  it('rejects expired, not-yet-valid, wrong-issuer, and wrong-audience tokens', () => {
    const expiredToken = mintToken({
      iat: FIXED_NOW_SEC - 300,
      nbf: FIXED_NOW_SEC - 300,
      exp: FIXED_NOW_SEC - 60,
    });
    expect(
      verifyDelegatedJwt(expiredToken, {
        secret: SECRET,
        expectedIssuer: ISSUER,
        expectedAudience: DelegatedAudience.SYNCNOTES,
        now: FIXED_NOW,
      }),
    ).toEqual({ ok: false, reason: DelegatedTokenRejectReason.TOKEN_EXPIRED });

    const futureToken = mintToken({
      nbf: FIXED_NOW_SEC + 60,
      exp: FIXED_NOW_SEC + 180,
    });
    expect(
      verifyDelegatedJwt(futureToken, {
        secret: SECRET,
        expectedIssuer: ISSUER,
        expectedAudience: DelegatedAudience.SYNCNOTES,
        now: FIXED_NOW,
      }),
    ).toEqual({
      ok: false,
      reason: DelegatedTokenRejectReason.TOKEN_NOT_YET_VALID,
    });

    const wrongIssuerToken = mintToken({ iss: 'rogue.issuer' });
    expect(
      verifyDelegatedJwt(wrongIssuerToken, {
        secret: SECRET,
        expectedIssuer: ISSUER,
        expectedAudience: DelegatedAudience.SYNCNOTES,
        now: FIXED_NOW,
      }),
    ).toEqual({ ok: false, reason: DelegatedTokenRejectReason.INVALID_ISSUER });

    const wrongAudienceToken = mintToken({
      aud: DelegatedAudience.SYNCACADEMIA,
    });
    expect(
      verifyDelegatedJwt(wrongAudienceToken, {
        secret: SECRET,
        expectedIssuer: ISSUER,
        expectedAudience: DelegatedAudience.SYNCNOTES,
        now: FIXED_NOW,
      }),
    ).toEqual({
      ok: false,
      reason: DelegatedTokenRejectReason.INVALID_AUDIENCE,
    });
  });
});
