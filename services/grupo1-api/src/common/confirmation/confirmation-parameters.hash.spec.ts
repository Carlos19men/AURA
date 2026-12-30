import {
  canonicalizeConfirmationParameters,
  computeConfirmationParametersHash,
} from './confirmation-parameters.hash.js';

describe('confirmation-parameters.hash (G1)', () => {
  it('should match the exact canonical JSON and SHA-256 vector from chat-api', () => {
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

  it('should ignore undefined entries and key insertion order', () => {
    const hashA = computeConfirmationParametersHash({
      materialId: 'mat-1',
      expectedVersion: 2,
      ignored: undefined,
    });
    const hashB = computeConfirmationParametersHash({
      expectedVersion: 2,
      materialId: 'mat-1',
    });

    expect(hashA).toBe(hashB);
  });
});
