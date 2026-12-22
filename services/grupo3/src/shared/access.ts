import { createHash, randomUUID } from 'node:crypto';
import type { IncomingHttpHeaders } from 'node:http';
import { isDeepStrictEqual } from 'node:util';
import { Inject, Injectable } from '@nestjs/common';
import { Fault } from './http.js';

export type Delegation = { ownerId: string; expiresAt: number; scopes: string[]; revoked?: boolean };
export type Confirmation = {
  ownerId: string;
  operation: string;
  target: string;
  body: unknown;
  academicStamp?: string;
  expiresAt: number;
};
const permission = {
  chronostudy_create: 'chronostudy:create',
  chronostudy_revise: 'chronostudy:revise',
  veritas_audit: 'veritas:audit',
} as const;

// The platform adapter must authenticate the caller, issuer, audience and delegation.
// No header or local fallback can grant access while A-01 is pending.
@Injectable()
export class Platform {
  onRevocation?(purge: (ownerId: string) => Promise<void>): () => void;
  async verify(_credential: string): Promise<Delegation | null> {
    return null;
  }
  async confirmation(_id: string): Promise<Confirmation | null> {
    return null;
  }
}

function digest(input: unknown) {
  const canonical = JSON.stringify(input, (_key, value) => {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return value;
    return Object.fromEntries(
      Object.keys(value)
        .sort()
        .map((key) => [key, value[key]]),
    );
  });
  return createHash('sha256').update(canonical).digest('hex');
}

@Injectable()
export class Access {
  private readonly revocationHandlers = new Set<(ownerId: string) => void>();
  private readonly active = new Map<AbortController, string>();
  private readonly requests = new Map<string, number[]>();

  constructor(@Inject(Platform) private readonly platform: Platform) {}

  track(ownerId: string, task: AbortController) {
    this.active.set(task, ownerId);
    return () => this.active.delete(task);
  }

  onRevocation(handler: (ownerId: string) => void) {
    this.revocationHandlers.add(handler);
    return () => this.revocationHandlers.delete(handler);
  }

  revoke(ownerId: string) {
    for (const [task, owner] of this.active) {
      if (owner === ownerId) task.abort(new Fault(403, 'ACCESS_REVOKED'));
    }
    for (const clear of this.revocationHandlers) clear(ownerId);
  }

  private async session(headers: IncomingHttpHeaders, scope: string) {
    const session = headers.authorization ? await this.platform.verify(headers.authorization) : null;
    const now = Date.now();
    if (!session?.ownerId || !(session.expiresAt > now)) throw new Fault(401, 'INVALID_DELEGATION');
    if (session.revoked || !session.scopes.includes(scope)) throw new Fault(403, 'INSUFFICIENT_PERMISSION');
    const bucket = JSON.stringify([session.ownerId, scope.split(':')[0]]);
    for (const [key, times] of this.requests) {
      if (times.at(-1)! <= now - 60_000) this.requests.delete(key);
    }
    const recent = (this.requests.get(bucket) ?? []).filter((t) => t > now - 60_000);
    if (recent.length >= 30) throw new Fault(429, 'TOO_MANY_REQUESTS');
    this.requests.set(bucket, [...recent, now]);
    return session;
  }

  async read(headers: IncomingHttpHeaders, scope: string) {
    return (await this.session(headers, scope)).ownerId;
  }

  async write(headers: IncomingHttpHeaders, operation: keyof typeof permission, body: unknown, target = '') {
    const session = await this.session(headers, permission[operation]);
    const { ownerId } = session;
    const key = headers['idempotency-key'],
      id = headers['x-confirmation-id'];
    if (
      typeof key !== 'string' ||
      !key.trim() ||
      key.length > 128 ||
      typeof id !== 'string' ||
      !id.trim() ||
      id.length > 128
    )
      throw new Fault(400, 'MISSING_WRITE_HEADERS');
    const grant = await this.platform.confirmation(id);
    if (
      !grant ||
      !(grant.expiresAt > Date.now()) ||
      grant.ownerId !== ownerId ||
      grant.operation !== operation ||
      grant.target !== target ||
      !isDeepStrictEqual(grant.body, body)
    ) {
      throw new Fault(403, 'INVALID_CONFIRMATION');
    }
    const { academicStamp } = grant;
    return {
      ownerId,
      operation,
      key,
      requestId: randomUUID(),
      digest: digest({ id, target, body, academicStamp }),
      academicStamp,
      scopes: session.scopes,
      expiresAt: Math.min(session.expiresAt, grant.expiresAt),
    };
  }
}
