import { createHmac, randomUUID } from 'node:crypto';
import { ChatUserRole } from '../../conversations/conversations.constants.js';
import {
  DelegatedAudience,
  DelegatedScope,
  type DelegatedTokenClaims,
  type DelegatedTokenHeader,
} from './delegated-token.types.js';

const AUDIENCE_USER_SCOPES: Record<DelegatedAudience, ReadonlySet<DelegatedScope>> = {
  [DelegatedAudience.SYNCACADEMIA]: new Set<DelegatedScope>([
    DelegatedScope.SYNCACADEMIA_READ,
    DelegatedScope.SYNCACADEMIA_WRITE,
  ]),
  [DelegatedAudience.SYNCNOTES]: new Set<DelegatedScope>([
    DelegatedScope.SYNCNOTES_READ,
    DelegatedScope.SYNCNOTES_WRITE,
  ]),
};

const AUDIENCE_ADMIN_EXTRA_SCOPES: Record<DelegatedAudience, ReadonlySet<DelegatedScope>> = {
  [DelegatedAudience.SYNCACADEMIA]: new Set<DelegatedScope>([DelegatedScope.SYNCACADEMIA_ADMIN]),
  [DelegatedAudience.SYNCNOTES]: new Set<DelegatedScope>([DelegatedScope.SYNCNOTES_ADMIN]),
};

const SUPPORTED_AUDIENCES = new Set<string>(Object.values(DelegatedAudience));

/** Returns true when the given value is a supported delegated target audience. */
export function isSupportedDelegatedAudience(value: string): value is DelegatedAudience {
  return SUPPORTED_AUDIENCES.has(value);
}

/**
 * Validates and deduplicates requested scopes against the target audience and
 * authenticated user role. Returns `{ ok: false }` when any scope is forbidden.
 */
export function validateDelegatedScopes(
  audience: DelegatedAudience,
  role: ChatUserRole,
  requestedScopes: readonly DelegatedScope[],
): { ok: true; scopes: DelegatedScope[] } | { ok: false; invalidScopes: string[] } {
  const uniqueScopes = [...new Set(requestedScopes.map((scope) => scope.trim()))].filter(
    (scope) => scope.length > 0,
  ) as DelegatedScope[];

  if (uniqueScopes.length === 0) {
    return { ok: false, invalidScopes: [] };
  }

  const allowedForUser = AUDIENCE_USER_SCOPES[audience];
  const allowedForAdmin = AUDIENCE_ADMIN_EXTRA_SCOPES[audience];
  const invalidScopes: string[] = [];

  for (const scope of uniqueScopes) {
    const allowed =
      allowedForUser.has(scope) || (role === ChatUserRole.ADMIN && allowedForAdmin.has(scope));
    if (!allowed) {
      invalidScopes.push(scope);
    }
  }

  if (invalidScopes.length > 0) {
    return { ok: false, invalidScopes };
  }

  return { ok: true, scopes: uniqueScopes };
}

function encodeBase64UrlJson(value: object): string {
  return Buffer.from(JSON.stringify(value), 'utf8').toString('base64url');
}

export interface SignDelegatedJwtInput {
  secret: string;
  issuer: string;
  subject: string;
  audience: DelegatedAudience;
  role: ChatUserRole;
  scopes: readonly DelegatedScope[];
  ttlSeconds: number;
  keyId?: string;
  now?: Date;
  jti?: string;
}

/**
 * Signs a compact HS256 JWT carrying verifiable delegated identity claims.
 */
export function signDelegatedJwt(input: SignDelegatedJwtInput): {
  token: string;
  claims: DelegatedTokenClaims;
} {
  const nowSeconds = Math.floor((input.now ?? new Date()).getTime() / 1000);
  const jti = input.jti ?? randomUUID();

  const header: DelegatedTokenHeader = {
    alg: 'HS256',
    typ: 'JWT',
    ...(input.keyId ? { kid: input.keyId } : {}),
  };

  const claims: DelegatedTokenClaims = {
    iss: input.issuer,
    sub: input.subject,
    aud: input.audience,
    azp: input.issuer,
    role: input.role,
    scope: input.scopes.join(' '),
    iat: nowSeconds,
    nbf: nowSeconds,
    exp: nowSeconds + input.ttlSeconds,
    jti,
  };

  const encodedHeader = encodeBase64UrlJson(header);
  const encodedPayload = encodeBase64UrlJson(claims);
  const signingInput = `${encodedHeader}.${encodedPayload}`;
  const signature = createHmac('sha256', input.secret).update(signingInput).digest('base64url');

  return {
    token: `${signingInput}.${signature}`,
    claims,
  };
}
