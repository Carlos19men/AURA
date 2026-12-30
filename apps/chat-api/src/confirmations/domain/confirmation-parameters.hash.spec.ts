import {
  canonicalizeConfirmationParameters,
  computeConfirmationParametersHash,
} from './confirmation-parameters.hash.js';

describe('confirmation-parameters.hash', () => {
  it('should produce identical hashes regardless of key insertion order', () => {
    const hashA = computeConfirmationParametersHash({
      materialId: '00000000-0000-4000-8000-000000000010',
      expectedVersion: 3,
      extra: undefined,
    });
    const hashB = computeConfirmationParametersHash({
      expectedVersion: 3,
      materialId: '00000000-0000-4000-8000-000000000010',
    });

    expect(hashA).toBe(hashB);
    expect(hashA).toMatch(/^[0-9a-f]{64}$/);
  });

  it('should produce stable canonical JSON and fixed hash vector for v1', () => {
    const params = {
      materialId: 'mat-1',
      expectedVersion: 2,
    };

    expect(canonicalizeConfirmationParameters(params)).toBe(
      '{"expectedVersion":2,"materialId":"mat-1"}',
    );
    expect(computeConfirmationParametersHash(params, 'v1')).toBe(
      '38dfc7c35b9606af39d88e7f3a29a83e15654f53b215d5c3dde30ec876ddca00',
    );
  });

  it('should produce different hashes when any parameter or version changes', () => {
    const base = computeConfirmationParametersHash(
      { materialId: 'mat-1', expectedVersion: 2 },
      'v1',
    );
    const diffVersion = computeConfirmationParametersHash(
      { materialId: 'mat-1', expectedVersion: 3 },
      'v1',
    );
    const diffSchema = computeConfirmationParametersHash(
      { materialId: 'mat-1', expectedVersion: 2 },
      'v2',
    );

    expect(base).not.toBe(diffVersion);
    expect(base).not.toBe(diffSchema);
  });

  it('should reject non-finite numbers in parameters', () => {
    expect(() =>
      computeConfirmationParametersHash({ expectedVersion: Number.NaN }),
    ).toThrow();
  });
});
