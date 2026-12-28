import { createHmac } from 'node:crypto';
import {
  DelegatedAuthDefaults,
  DelegatedAudience,
  DelegatedScope,
  DelegatedTokenRejectReason,
  DelegatedUserRole,
} from './delegated-auth.constants.js';
import { verifyDelegatedJwt } from './delegated-token.verifier.js';

const SECRET = 'aura-chat-09-delegated-signing-secret-2026-test';
const ISSUER = DelegatedAuthDefaults.ISSUER;
const FIXED_NOW = new Date('2026-12-27T20:00:00.000Z');
const FIXED_NOW_SEC = Math.floor(
  FIXED_NOW.getTime() / DelegatedAuthDefaults.MILLISECONDS_PER_SECOND,
);
const SUBJECT_ID = '550e8400-e29b-41d4-a716-446655440000';
const JTI_ID = '11111111-1111-4111-8111-111111111111';
const TEST_KEY_ID = 'aura-delegated-v1';
const DEFAULT_TTL_SECONDS = 120;

function mintToken(
  payloadOverrides: Record<string, unknown> = {},
  options: {
    secret?: string;
    headerOverrides?: Record<string, unknown>;
  } = {},
): string {
  const header = {
    alg: DelegatedAuthDefaults.EXPECTED_ALG,
    typ: DelegatedAuthDefaults.EXPECTED_TYP,
    kid: TEST_KEY_ID,
    ...options.headerOverrides,
  };
  const payload = {
    iss: ISSUER,
    sub: SUBJECT_ID,
    aud: DelegatedAudience.SYNCNOTES,
    azp: ISSUER,
    role: DelegatedUserRole.USER,
    scope: `${DelegatedScope.SYNCNOTES_READ} ${DelegatedScope.SYNCNOTES_WRITE}`,
    iat: FIXED_NOW_SEC,
    nbf: FIXED_NOW_SEC,
    exp: FIXED_NOW_SEC + DEFAULT_TTL_SECONDS,
    jti: JTI_ID,
    ...payloadOverrides,
  };

  const encodedHeader = Buffer.from(JSON.stringify(header), 'utf8').toString(
    'base64url',
  );
  const encodedPayload = Buffer.from(JSON.stringify(payload), 'utf8').toString(
    'base64url',
  );
  const signingInput = `${encodedHeader}.${encodedPayload}`;
  const signature = createHmac(
    DelegatedAuthDefaults.HMAC_ALGORITHM,
    options.secret ?? SECRET,
  )
    .update(signingInput)
    .digest('base64url');
  return `${signingInput}.${signature}`;
}

describe('verifyDelegatedJwt', () => {
  it('should accept a validly signed token when issuer and audience match', () => {
    const token = mintToken();

    const result = verifyDelegatedJwt(token, {
      secret: SECRET,
      expectedIssuer: ISSUER,
      expectedAudience: DelegatedAudience.SYNCNOTES,
      now: FIXED_NOW,
    });

    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.identity.subject).toBe(SUBJECT_ID);
      expect(result.identity.audience).toBe(DelegatedAudience.SYNCNOTES);
      expect(result.identity.scopes).toEqual([
        DelegatedScope.SYNCNOTES_READ,
        DelegatedScope.SYNCNOTES_WRITE,
      ]);
      expect(result.identity.role).toBe(DelegatedUserRole.USER);
      expect(result.identity.jti).toBe(JTI_ID);
      expect(result.identity.keyId).toBe(TEST_KEY_ID);
    }
  });

  it('should reject verification when secret is missing or below minimum length', () => {
    const token = mintToken();

    const result = verifyDelegatedJwt(token, {
      secret: 'too-short-secret',
      expectedIssuer: ISSUER,
      expectedAudience: DelegatedAudience.SYNCNOTES,
      now: FIXED_NOW,
    });

    expect(result).toEqual({
      ok: false,
      reason: DelegatedTokenRejectReason.VERIFIER_NOT_CONFIGURED,
    });
  });

  it('should reject missing, malformed, and unsupported-alg tokens when verifying', () => {
    const missingResult = verifyDelegatedJwt('', {
      secret: SECRET,
      expectedIssuer: ISSUER,
      expectedAudience: DelegatedAudience.SYNCNOTES,
      now: FIXED_NOW,
    });
    const malformedResult = verifyDelegatedJwt('local-student-001', {
      secret: SECRET,
      expectedIssuer: ISSUER,
      expectedAudience: DelegatedAudience.SYNCNOTES,
      now: FIXED_NOW,
    });
    const algNoneToken = mintToken({}, { headerOverrides: { alg: 'none' } });
    const algNoneResult = verifyDelegatedJwt(algNoneToken, {
      secret: SECRET,
      expectedIssuer: ISSUER,
      expectedAudience: DelegatedAudience.SYNCNOTES,
      now: FIXED_NOW,
    });

    expect(missingResult).toEqual({
      ok: false,
      reason: DelegatedTokenRejectReason.MISSING_TOKEN,
    });
    expect(malformedResult).toEqual({
      ok: false,
      reason: DelegatedTokenRejectReason.MALFORMED_TOKEN,
    });
    expect(algNoneResult).toEqual({
      ok: false,
      reason: DelegatedTokenRejectReason.UNSUPPORTED_ALG,
    });
  });

  it('should reject tokens when signed with wrong secret or payload is tampered', () => {
    const wrongSecretToken = mintToken(
      {},
      { secret: 'different-signing-secret-that-must-fail-verification' },
    );
    const validToken = mintToken();
    const [encodedHeader, , encodedSignature] = validToken.split('.');
    const tamperedPayload = Buffer.from(
      JSON.stringify({
        iss: ISSUER,
        sub: '99999999-9999-4999-8999-999999999999',
        aud: DelegatedAudience.SYNCNOTES,
        azp: ISSUER,
        role: DelegatedUserRole.ADMIN,
        scope: DelegatedScope.SYNCNOTES_ADMIN,
        iat: FIXED_NOW_SEC,
        nbf: FIXED_NOW_SEC,
        exp: FIXED_NOW_SEC + DEFAULT_TTL_SECONDS,
        jti: JTI_ID,
      }),
      'utf8',
    ).toString('base64url');

    const wrongSecretResult = verifyDelegatedJwt(wrongSecretToken, {
      secret: SECRET,
      expectedIssuer: ISSUER,
      expectedAudience: DelegatedAudience.SYNCNOTES,
      now: FIXED_NOW,
    });
    const tamperedResult = verifyDelegatedJwt(
      `${encodedHeader}.${tamperedPayload}.${encodedSignature}`,
      {
        secret: SECRET,
        expectedIssuer: ISSUER,
        expectedAudience: DelegatedAudience.SYNCNOTES,
        now: FIXED_NOW,
      },
    );

    expect(wrongSecretResult).toEqual({
      ok: false,
      reason: DelegatedTokenRejectReason.INVALID_SIGNATURE,
    });
    expect(tamperedResult).toEqual({
      ok: false,
      reason: DelegatedTokenRejectReason.INVALID_SIGNATURE,
    });
  });

  it('should reject expired, not-yet-valid, wrong-issuer, and wrong-audience tokens when claims fail', () => {
    const expiredToken = mintToken({
      iat: FIXED_NOW_SEC - 300,
      nbf: FIXED_NOW_SEC - 300,
      exp: FIXED_NOW_SEC - 60,
    });
    const futureToken = mintToken({
      nbf: FIXED_NOW_SEC + 60,
      exp: FIXED_NOW_SEC + 180,
    });
    const wrongIssuerToken = mintToken({ iss: 'rogue.issuer' });
    const wrongAudienceToken = mintToken({
      aud: DelegatedAudience.SYNCACADEMIA,
    });

    expect(
      verifyDelegatedJwt(expiredToken, {
        secret: SECRET,
        expectedIssuer: ISSUER,
        expectedAudience: DelegatedAudience.SYNCNOTES,
        now: FIXED_NOW,
      }),
    ).toEqual({
      ok: false,
      reason: DelegatedTokenRejectReason.TOKEN_EXPIRED,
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

    expect(
      verifyDelegatedJwt(wrongIssuerToken, {
        secret: SECRET,
        expectedIssuer: ISSUER,
        expectedAudience: DelegatedAudience.SYNCNOTES,
        now: FIXED_NOW,
      }),
    ).toEqual({
      ok: false,
      reason: DelegatedTokenRejectReason.INVALID_ISSUER,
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
