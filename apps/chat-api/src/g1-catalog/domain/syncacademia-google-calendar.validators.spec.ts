import { describe, expect, it } from 'vitest';
import { G1OperationId } from '../g1-catalog.constants.js';
import { G1_OPERATIONS_CATALOG } from './g1-operations.catalog.js';

describe('G1 catalog Canvas and Google Calendar operations', () => {
  const ids = Object.values(G1OperationId).filter((id) => /canvas|google_calendar/.test(id));

  it('should be executable when registered in the catalog', () => {
    for (const id of ids) {
      const operation = G1_OPERATIONS_CATALOG[id];
      expect(operation.enabled, id).toBe(true);
      expect(operation.validateInput, id).toBeDefined();
      expect(operation.validateOutput, id).toBeDefined();
    }
  });
});
