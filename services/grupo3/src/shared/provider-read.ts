import { Fault } from './http.js';

// The caller binds the origin and delegated identity. Paths are built locally from approved fields.
export type ScopedGet = (path: string, init: RequestInit) => Promise<Response>;

export function validPathId(id: string) {
  return !!id.trim() && id !== '.' && id !== '..' && id.isWellFormed();
}

export async function timedRead<T>(
  read: (signal: AbortSignal) => Promise<T>,
  lifetime: AbortSignal | undefined,
  milliseconds: number,
  expired: () => Fault,
) {
  lifetime?.throwIfAborted();
  if (milliseconds <= 0) throw expired();
  const timeout = new AbortController();
  const signal = lifetime ? AbortSignal.any([lifetime, timeout.signal]) : timeout.signal;
  const timer = setTimeout(() => timeout.abort(expired()), milliseconds);
  // Stop waiting even if an injected provider does not implement cancellation.
  const stopped = new Promise<never>((_, reject) => {
    signal.addEventListener('abort', () => reject(signal.reason), { once: true });
  });
  try {
    const result = await Promise.race([read(signal), stopped]);
    signal.throwIfAborted();
    return result;
  } finally {
    clearTimeout(timer);
  }
}

// Include response decoding in the three-second limit for SyncAcademia and RefCheck.
export async function readJson(
  get: ScopedGet,
  path: string,
  lifetime: AbortSignal,
  failure: (status: number) => Fault,
  remaining = 3000,
) {
  async function load(signal: AbortSignal) {
    const response = await get(path, { method: 'GET', signal, redirect: 'error', cache: 'no-store' });
    if (response.status !== 200) {
      void response.body?.cancel().catch(() => {});
      throw failure(response.status);
    }
    return response.json() as Promise<unknown>;
  }
  try {
    return await timedRead(load, lifetime, Math.min(3000, remaining), () => failure(503));
  } catch (error) {
    if (error instanceof Fault) throw error;
    throw failure(503);
  }
}
