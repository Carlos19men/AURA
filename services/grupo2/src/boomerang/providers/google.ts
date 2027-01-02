import { setTimeout as sleep } from 'node:timers/promises';
import { ProblemException } from '../../shared/problem.js';
import { Refused } from '../scheduling/meetings.js';

/** What the platform lends for one Google account. Only its transport holds the credentials (D04). */
export interface Access {
  scope: string;
  expiresAt: number;
  signal: AbortSignal;
  send(url: string, init: RequestInit): Promise<Response>;
}

interface Request {
  method: 'GET' | 'POST' | 'PATCH' | 'DELETE';
  path: string;
  query?: Record<string, string>;
  body?: unknown;
  /** False when the caller must look again, and check that the change is still allowed, before repeating it. */
  repeatable?: boolean;
}

const API = 'https://www.googleapis.com/calendar/v3';
const requestMs = 5000;
const retries = 2;
// The caller holds a connection or a claim, so a longer pause is left to its next attempt.
const longestPauseMs = 5000;

const denied = () => new ProblemException('EXTERNAL_AUTHORIZATION_REQUIRED');
export const unavailable = () => new ProblemException('DEPENDENCY_UNAVAILABLE');

export function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw unavailable();
  return value as Record<string, unknown>;
}

const revoked = ({ signal, expiresAt }: Access) => signal.aborted || !Number.isFinite(expiresAt) || expiresAt <= Date.now();

/** Each account lends one permission. A student's never writes and the organizer's never reads a student's calendar. */
export function authorized<T extends Access>(access: T | null, scope: string): T {
  if (access?.scope !== scope || revoked(access)) throw denied();
  return access;
}

// Ends the wait even when the injected code ignores the signal.
export async function untilAbort<T>(signal: AbortSignal, run: () => Promise<T>): Promise<T> {
  signal.throwIfAborted();
  const ended = new AbortController();
  const stopped = new Promise<never>((_, reject) => {
    signal.addEventListener('abort', () => reject(unavailable()), { once: true, signal: ended.signal });
  });
  try {
    return await Promise.race([run(), stopped]);
  } finally {
    ended.abort();
  }
}

async function once(access: Access, { method, path, query, body }: Request, caller: AbortSignal) {
  const signal = AbortSignal.any([caller, access.signal, AbortSignal.timeout(requestMs)]);
  const url = API + path + (query ? '?' + new URLSearchParams(query).toString() : '');
  return untilAbort(signal, async () => {
    const response = await access.send(url, {
      method, redirect: 'error', credentials: 'omit', cache: 'no-store', signal,
      ...(body === undefined ? {} : { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }),
    });
    const payload: unknown = await response.json().catch(() => null);
    return { status: response.status, pauseMs: Number(response.headers.get('retry-after')) * 1000, body: payload };
  });
}

function rateLimited(status: number, body: unknown) {
  if (status === 429) return true;
  // Google also reports its limits as 403. The daily quota is not one of these, because a retry cannot help.
  return status === 403 && /"reason":"(?:userRateLimitExceeded|rateLimitExceeded)"/.test(JSON.stringify(body));
}

/** Answers with 200, 204, 404, 409 or 410. Anything else is a missing permission or a provider that is down. */
export async function call(access: Access, request: Request, signal: AbortSignal) {
  for (let attempt = 0; ; attempt++) {
    if (revoked(access)) throw denied();
    const reply = await once(access, request, signal).catch(() => null);
    if (revoked(access)) throw denied();
    if (signal.aborted) throw unavailable();
    if (reply && !rateLimited(reply.status, reply.body)) {
      const { status, body } = reply;
      if ([200, 204, 404, 409, 410].includes(status)) return { status, body };
      if (status === 401 || (status === 403 && !JSON.stringify(body).includes('"quotaExceeded"'))) throw new Refused('EXTERNAL_AUTHORIZATION_REQUIRED');
      if (status < 500) throw new Refused('DEPENDENCY_UNAVAILABLE');
    }
    const pause = Math.max(reply?.pauseMs || 0, 250 * 2 ** attempt * (1 + Math.random()));
    if (attempt === retries || pause > longestPauseMs || request.repeatable === false) {
      throw reply && reply.status < 500 ? new Refused('DEPENDENCY_UNAVAILABLE') : unavailable();
    }
    await sleep(pause, undefined, { signal }).catch(() => { throw unavailable(); });
  }
}
