import type { ConfirmationVerifyMode } from './confirmation.constants.js';

/** Injection token for verifying explicit confirmation references on writes. */
export const CONFIRMATION_VERIFIER_PORT = Symbol('CONFIRMATION_VERIFIER_PORT');

/** Parameters supplied when verifying an `X-Confirmation-Id` header. */
export interface VerifyConfirmationParams {
  confirmationId: string;
  actorId: string;
  operationId: string;
  resourceId?: string;
  parametersHash?: string;
  parametersVersion?: string;
  idempotencyKey?: string | null;
}

/** Result returned by the confirmation verification adapter. */
export interface ConfirmationVerificationResult {
  verified: boolean;
  mode: ConfirmationVerifyMode;
  replayed?: boolean;
  reason?: string;
  message?: string;
}

/** Port validating explicit human confirmation references for privileged actions. */
export interface ConfirmationVerifierPort {
  verifyConfirmation(
    params: VerifyConfirmationParams,
  ): Promise<ConfirmationVerificationResult>;
}
