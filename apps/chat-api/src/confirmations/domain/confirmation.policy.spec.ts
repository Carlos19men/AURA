import { ConfirmationStatus } from '../../../generated/client/index.js';
import { ConfirmationErrorCode } from '../confirmations.constants.js';
import {
  evaluateConfirmationForConsumption,
  evaluateConfirmationResolution,
  type ConfirmationPolicyTarget,
} from './confirmation.policy.js';

const NOW = new Date('2026-12-30T14:00:00.000Z');
const FUTURE = new Date('2026-12-30T14:05:00.000Z');
const PAST = new Date('2026-12-30T13:59:59.000Z');
const HASH = 'a'.repeat(64);
const OTHER_HASH = 'b'.repeat(64);

function makeTarget(
  overrides: Partial<ConfirmationPolicyTarget> = {},
): ConfirmationPolicyTarget {
  return {
    userId: 'user-1',
    operation: 'syncnotes_retirar_material',
    parametersHash: HASH,
    parametersVersion: 'v1',
    status: ConfirmationStatus.CONFIRMED,
    expiresAt: FUTURE,
    consumedIdempotencyKey: null,
    ...overrides,
  };
}

const BASE_CLAIM = {
  userId: 'user-1',
  operation: 'syncnotes_retirar_material',
  parametersHash: HASH,
  parametersVersion: 'v1',
  idempotencyKey: 'idem-1',
  now: NOW,
};

describe('confirmation.policy', () => {
  it('should allow consuming a valid confirmed confirmation once', () => {
    expect(evaluateConfirmationForConsumption(makeTarget(), BASE_CLAIM)).toEqual(
      { allowed: true, replayed: false },
    );
  });

  it('should allow idempotent replay with same Idempotency-Key after consumption', () => {
    const consumed = makeTarget({
      status: ConfirmationStatus.CONSUMED,
      consumedIdempotencyKey: 'idem-1',
    });

    expect(evaluateConfirmationForConsumption(consumed, BASE_CLAIM)).toEqual({
      allowed: true,
      replayed: true,
    });
  });

  it('should reject unknown confirmation code with CONFIRMATION_NOT_FOUND', () => {
    expect(evaluateConfirmationForConsumption(null, BASE_CLAIM)).toEqual({
      allowed: false,
      reason: ConfirmationErrorCode.CONFIRMATION_NOT_FOUND,
      shouldMarkExpired: false,
    });
  });

  it('should reject confirmation belonging to another user', () => {
    expect(
      evaluateConfirmationForConsumption(
        makeTarget({ userId: 'user-2' }),
        BASE_CLAIM,
      ),
    ).toEqual({
      allowed: false,
      reason: ConfirmationErrorCode.CONFIRMATION_OWNER_MISMATCH,
      shouldMarkExpired: false,
    });
  });

  it('should reject confirmation issued for another operation', () => {
    expect(
      evaluateConfirmationForConsumption(
        makeTarget({ operation: 'other_op' }),
        BASE_CLAIM,
      ),
    ).toEqual({
      allowed: false,
      reason: ConfirmationErrorCode.CONFIRMATION_OPERATION_MISMATCH,
      shouldMarkExpired: false,
    });
  });

  it('should reject confirmation with different parameter hash or version', () => {
    expect(
      evaluateConfirmationForConsumption(
        makeTarget({ parametersHash: OTHER_HASH }),
        BASE_CLAIM,
      ),
    ).toEqual({
      allowed: false,
      reason: ConfirmationErrorCode.CONFIRMATION_PARAMETERS_MISMATCH,
      shouldMarkExpired: false,
    });
    expect(
      evaluateConfirmationForConsumption(
        makeTarget({ parametersVersion: 'v2' }),
        BASE_CLAIM,
      ),
    ).toEqual({
      allowed: false,
      reason: ConfirmationErrorCode.CONFIRMATION_PARAMETERS_MISMATCH,
      shouldMarkExpired: false,
    });
  });

  it('should reject already consumed confirmation when Idempotency-Key differs', () => {
    const consumed = makeTarget({
      status: ConfirmationStatus.CONSUMED,
      consumedIdempotencyKey: 'idem-other',
    });

    expect(evaluateConfirmationForConsumption(consumed, BASE_CLAIM)).toEqual({
      allowed: false,
      reason: ConfirmationErrorCode.CONFIRMATION_ALREADY_USED,
      shouldMarkExpired: false,
    });
  });

  it('should reject expired confirmation and request lazy expiration mark', () => {
    expect(
      evaluateConfirmationForConsumption(
        makeTarget({ expiresAt: PAST }),
        BASE_CLAIM,
      ),
    ).toEqual({
      allowed: false,
      reason: ConfirmationErrorCode.CONFIRMATION_EXPIRED,
      shouldMarkExpired: true,
    });
  });

  it('should reject pending or rejected confirmation as not approved', () => {
    expect(
      evaluateConfirmationForConsumption(
        makeTarget({ status: ConfirmationStatus.PENDING }),
        BASE_CLAIM,
      ),
    ).toEqual({
      allowed: false,
      reason: ConfirmationErrorCode.CONFIRMATION_NOT_APPROVED,
      shouldMarkExpired: false,
    });
    expect(
      evaluateConfirmationForConsumption(
        makeTarget({ status: ConfirmationStatus.REJECTED }),
        BASE_CLAIM,
      ),
    ).toEqual({
      allowed: false,
      reason: ConfirmationErrorCode.CONFIRMATION_NOT_APPROVED,
      shouldMarkExpired: false,
    });
  });

  it('should block resolution by another user or after expiration', () => {
    expect(
      evaluateConfirmationResolution(
        makeTarget({ status: ConfirmationStatus.PENDING }),
        'user-2',
        NOW,
      ),
    ).toEqual({
      allowed: false,
      reason: ConfirmationErrorCode.CONFIRMATION_OWNER_MISMATCH,
      shouldMarkExpired: false,
    });
    expect(
      evaluateConfirmationResolution(
        makeTarget({ status: ConfirmationStatus.PENDING, expiresAt: PAST }),
        'user-1',
        NOW,
      ),
    ).toEqual({
      allowed: false,
      reason: ConfirmationErrorCode.CONFIRMATION_EXPIRED,
      shouldMarkExpired: true,
    });
  });
});
