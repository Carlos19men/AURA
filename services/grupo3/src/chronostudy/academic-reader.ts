import { Injectable } from '@nestjs/common';
import { Fault } from '../shared/http.js';
import { readJson, validPathId, type ScopedGet } from '../shared/provider-read.js';
import type { Reader } from './syncacademia.js';

export type AcademicGet = ScopedGet;

// A-01/A-02 are pending. Only tests provide a destination and a scoped credential.
@Injectable()
export class SyncAcademia {
  forStudent?(ownerId: string, periodId: string, scope: 'syncacademia:read'): AcademicGet | null;
}

export const validEvaluationId = validPathId;

function failure(status: number) {
  return [401, 403, 404, 409, 429].includes(status)
    ? new Fault(status, 'ACADEMIC_READ_FAILED')
    : new Fault(503, 'MANUAL_ENTRY_AVAILABLE');
}

// One reader per snapshot. Reserve two seconds of the ten-second write budget for G3.
export function academicReader(get: AcademicGet, revoked?: AbortSignal): Reader {
  const deadline = Date.now() + 8000;
  const batch = new AbortController();
  const lifetime = revoked ? AbortSignal.any([revoked, batch.signal]) : batch.signal;

  function read(path: string) {
    return readJson(get, '/api/v1/syncacademia/' + path, lifetime, failure, deadline - Date.now());
  }

  return {
    cancel: () => batch.abort(failure(503)),
    agenda({ periodId, from, to }) {
      return read('agenda?' + new URLSearchParams({ periodId, from, to }));
    },
    async evaluation(id) {
      if (!validEvaluationId(id)) throw new Fault(422, 'INVALID_EVALUATION_ID');
      return read('evaluaciones/' + encodeURIComponent(id));
    },
  };
}
