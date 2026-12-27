import type { ChatUserRole } from '../../conversations/conversations.constants.js';

/** Canonical target service audiences supported for delegated credentials. */
export const DelegatedAudience = {
  SYNCACADEMIA: 'g1.syncacademia',
  SYNCNOTES: 'g1.syncnotes',
} as const;

export type DelegatedAudience = (typeof DelegatedAudience)[keyof typeof DelegatedAudience];

/** Canonical delegated permission scopes recognized by Grupo 1 services. */
export const DelegatedScope = {
  SYNCACADEMIA_READ: 'syncacademia:read',
  SYNCACADEMIA_WRITE: 'syncacademia:write',
  SYNCACADEMIA_ADMIN: 'syncacademia:admin',
  SYNCNOTES_READ: 'syncnotes:read',
  SYNCNOTES_WRITE: 'syncnotes:write',
  SYNCNOTES_ADMIN: 'syncnotes:admin',
} as const;

export type DelegatedScope = (typeof DelegatedScope)[keyof typeof DelegatedScope];

/** JWS header emitted for delegated HS256 JWT credentials. */
export interface DelegatedTokenHeader {
  alg: 'HS256';
  typ: 'JWT';
  kid?: string;
}

/** Verifiable JWT claims emitted by chat-api for downstream services. */
export interface DelegatedTokenClaims {
  iss: string;
  sub: string;
  aud: DelegatedAudience;
  azp: string;
  role: ChatUserRole;
  scope: string;
  iat: number;
  nbf: number;
  exp: number;
  jti: string;
}

/** Input options when issuing a delegated credential for an authenticated user. */
export interface IssueDelegatedTokenOptions {
  audience: DelegatedAudience;
  scopes: readonly DelegatedScope[];
  ttlSeconds?: number;
  now?: Date;
}

/** Result returned after minting a delegated Bearer JWT. */
export interface IssuedDelegatedToken {
  token: string;
  tokenType: 'Bearer';
  subject: string;
  audience: DelegatedAudience;
  scopes: readonly DelegatedScope[];
  expiresAt: Date;
  expiresInSeconds: number;
  jti: string;
}

/** Options for building authorized server-to-server HTTP headers for G1 calls. */
export interface BuildAuthorizedHeadersOptions extends IssueDelegatedTokenOptions {
  requestId?: string;
  correlationId?: string;
}
