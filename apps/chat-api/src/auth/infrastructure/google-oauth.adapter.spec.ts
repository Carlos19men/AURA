import { createSign, generateKeyPairSync } from 'node:crypto';
import { UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { OAuth2Client } from 'google-auth-library';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { EnvKey } from '../../common/constants/app.constants.js';
import { GOOGLE_ID_TOKEN_ISSUERS } from '../auth.constants.js';
import { GoogleOAuthAdapter } from './google-oauth.adapter.js';

const KEY_ID = 'test-rsa-key-1';
const TEST_AUDIENCE = 'test-client-id.apps.googleusercontent.com';
const TEST_CLIENT_SECRET = 'test-client-secret';
const WRONG_AUDIENCE = 'other-client-id.apps.googleusercontent.com';
const WRONG_ISSUER = 'https://evil.example.com';
const TOKEN_TTL_SECONDS = 3600;
const EXPIRED_OFFSET_SECONDS = 7200;

function base64UrlEncode(input: string | Buffer): string {
  return Buffer.from(input).toString('base64url');
}

function signTestJwt(
  payload: Record<string, unknown>,
  privateKeyPem: string,
  kid = KEY_ID,
): string {
  const header = { alg: 'RS256', typ: 'JWT', kid };
  const encodedHeader = base64UrlEncode(JSON.stringify(header));
  const encodedPayload = base64UrlEncode(JSON.stringify(payload));
  const signingInput = `${encodedHeader}.${encodedPayload}`;

  const signer = createSign('RSA-SHA256');
  signer.update(signingInput);
  signer.end();
  const signature = signer.sign(privateKeyPem);

  return `${signingInput}.${base64UrlEncode(signature)}`;
}

function createRsaKeyPair(): { publicKeyPem: string; privateKeyPem: string } {
  const { publicKey, privateKey } = generateKeyPairSync('rsa', {
    modulusLength: 2048,
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  });

  return { publicKeyPem: publicKey, privateKeyPem: privateKey };
}

function buildPayload(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  const nowSeconds = Math.floor(Date.now() / 1000);

  return {
    iss: GOOGLE_ID_TOKEN_ISSUERS[0],
    aud: TEST_AUDIENCE,
    sub: 'google-sub-rsa-test',
    email: 'student@ucab.edu.ve',
    email_verified: true,
    name: 'RSA Test User',
    hd: 'ucab.edu.ve',
    nonce: 'nonce-123',
    iat: nowSeconds,
    exp: nowSeconds + TOKEN_TTL_SECONDS,
    ...overrides,
  };
}

describe('GoogleOAuthAdapter.exchangeCodeAndVerifyIdToken', () => {
  const primaryKeys = createRsaKeyPair();
  const otherKeys = createRsaKeyPair();
  const certs = { [KEY_ID]: primaryKeys.publicKeyPem };

  function createAdapter(): GoogleOAuthAdapter {
    const configService = new ConfigService({
      [EnvKey.GOOGLE_CLIENT_ID]: TEST_AUDIENCE,
      [EnvKey.GOOGLE_CLIENT_SECRET]: TEST_CLIENT_SECRET,
    });

    return new GoogleOAuthAdapter(configService);
  }

  function mockTokenAndCerts(idToken: string): void {
    vi.spyOn(OAuth2Client.prototype, 'getToken').mockResolvedValue({
      tokens: { id_token: idToken },
    } as never);
    vi.spyOn(OAuth2Client.prototype, 'getFederatedSignonCertsAsync').mockResolvedValue({
      certs,
      format: 'PEM',
      res: null,
    } as never);
  }

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('should accept a validly signed token and map its claims', async () => {
    const adapter = createAdapter();
    const token = signTestJwt(buildPayload(), primaryKeys.privateKeyPem);
    mockTokenAndCerts(token);

    const claims = await adapter.exchangeCodeAndVerifyIdToken('valid-auth-code');

    expect(claims).toEqual({
      sub: 'google-sub-rsa-test',
      email: 'student@ucab.edu.ve',
      emailVerified: true,
      name: 'RSA Test User',
      hd: 'ucab.edu.ve',
      nonce: 'nonce-123',
    });
  });

  it('should reject an expired token with UnauthorizedException', async () => {
    const adapter = createAdapter();
    const nowSeconds = Math.floor(Date.now() / 1000);
    const expiredPayload = buildPayload({
      iat: nowSeconds - EXPIRED_OFFSET_SECONDS,
      exp: nowSeconds - TOKEN_TTL_SECONDS,
    });
    mockTokenAndCerts(signTestJwt(expiredPayload, primaryKeys.privateKeyPem));

    await expect(adapter.exchangeCodeAndVerifyIdToken('expired-auth-code')).rejects.toThrow(
      UnauthorizedException,
    );
  });

  it('should reject a token with the wrong audience with UnauthorizedException', async () => {
    const adapter = createAdapter();
    mockTokenAndCerts(
      signTestJwt(buildPayload({ aud: WRONG_AUDIENCE }), primaryKeys.privateKeyPem),
    );

    await expect(adapter.exchangeCodeAndVerifyIdToken('wrong-aud-auth-code')).rejects.toThrow(
      UnauthorizedException,
    );
  });

  it('should reject a token with the wrong issuer with UnauthorizedException', async () => {
    const adapter = createAdapter();
    mockTokenAndCerts(signTestJwt(buildPayload({ iss: WRONG_ISSUER }), primaryKeys.privateKeyPem));

    await expect(adapter.exchangeCodeAndVerifyIdToken('wrong-iss-auth-code')).rejects.toThrow(
      UnauthorizedException,
    );
  });

  it('should reject a token signed with an untrusted key with UnauthorizedException', async () => {
    const adapter = createAdapter();
    mockTokenAndCerts(signTestJwt(buildPayload(), otherKeys.privateKeyPem));

    await expect(adapter.exchangeCodeAndVerifyIdToken('untrusted-auth-code')).rejects.toThrow(
      UnauthorizedException,
    );
  });
});
