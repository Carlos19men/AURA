import { describe, expect, it } from 'vitest';
import { contractError } from '../http/harness.js';
import { accepted, outcome, policies, type Kind } from '../../src/operations/model.js';

describe('API-04 · contract examples', () => {
  for (const kind of Object.keys(policies) as Kind[]) {
    it(kind, () => {
      const start = accepted(kind, 'job-1');
      const meta = { requestId: 'req', generatedAt: '2026-12-28T10:00:00Z', completeness: 'complete', warnings: [], missingFields: [] };
      expect(contractError(kind, 202, { data: start, meta })).toBeNull();
      const policy = policies[kind];
      const read = policy.service === 'g2.refcheck' ? 'refcheck_consultar_operacion' : 'boomerang_consultar_operacion';
      const base = { operationId: start.operationId, kind, createdAt: meta.generatedAt, updatedAt: meta.generatedAt,
        expiresAt: '2027-01-04T10:00:00Z', progress: { unit: policy.unit, completed: 1, total: 1 } };
      for (const state of [{status: 'processing', resultRefs: [], error: null},
        outcome(kind, 'job-1', policy.resource ? 'result' : null), outcome(kind, 'job-1', null, 'INTERNAL_ERROR')]) {
        expect(contractError(read, 200, { data: { ...base, ...state }, meta })).toBeNull();
      }
    });
  }
});
