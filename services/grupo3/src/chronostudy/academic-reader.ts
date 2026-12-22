import { Injectable } from '@nestjs/common';
import { Fault } from '../shared/http.js';
import type { Reader } from './syncacademia.js';

export type AcademicGet = (path: string, init: RequestInit) => Promise<Response>;

// A-01/A-02 are pending. Only tests provide a destination and a scoped credential.
@Injectable()
export class SyncAcademia {
  forStudent?(ownerId: string, periodId: string, scope: 'syncacademia:read'): AcademicGet | null;
}

export function validEvaluationId(id: string) {
  return !!id.trim() && id !== '.' && id !== '..' && id.isWellFormed();
}

const unavailable = () => new Fault(503, 'MANUAL_ENTRY_AVAILABLE');

// One reader per snapshot. Reserve two seconds of the ten-second write budget for G3.
export function academicReader(get: AcademicGet, revoked?: AbortSignal): Reader {
  const deadline = Date.now() + 8000;

  async function read(path: string) {
    revoked?.throwIfAborted();
    const remaining = deadline - Date.now();
    if (remaining <= 0) throw unavailable();
    const timeout = new AbortController();
    const signal = revoked ? AbortSignal.any([timeout.signal, revoked]) : timeout.signal;
    const timer = setTimeout(() => timeout.abort(unavailable()), Math.min(3000, remaining));
    const stopped = new Promise<never>((_, reject) => {
      signal.addEventListener('abort', () => reject(signal.reason), { once: true });
    });
    async function load() {
      const result = await get('/api/v1/syncacademia/' + path, {
        method: 'GET',
        signal,
        redirect: 'error',
        cache: 'no-store',
      });
      if (result.status !== 200) {
        void result.body?.cancel().catch(() => {});
        if ([401, 403, 404, 409, 429].includes(result.status))
          throw new Fault(result.status, 'ACADEMIC_READ_FAILED');
        throw unavailable();
      }
      return result.json();
    }
    try {
      return await Promise.race([load(), stopped]);
    } catch (error) {
      if (error instanceof Fault) throw error;
      throw unavailable();
    } finally {
      clearTimeout(timer);
    }
  }

  return {
    agenda({ periodId, from, to }) {
      return read('agenda?' + new URLSearchParams({ periodId, from, to }));
    },
    async evaluation(id) {
      if (!validEvaluationId(id)) throw new Fault(422, 'INVALID_EVALUATION_ID');
      return read('evaluaciones/' + encodeURIComponent(id));
    },
  };
}
