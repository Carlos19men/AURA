import type { OperationId } from './operations.js';

export interface ConfirmationGrant {
  subject: string;
  operationId: OperationId;
  /** Fingerprint of the confirmed input, which includes expectedVersion when the operation has it. */
  inputFingerprint: string;
  expiresAt: Date;
}

export interface ConfirmationVerifier {
  find(confirmationId: string): Promise<ConfirmationGrant | null>;
}

export const CONFIRMATIONS = Symbol('CONFIRMATIONS');

/** Integrated mode until the platform ratifies its mechanism (D02): no confirmation is valid. */
export const rejectAllConfirmations: ConfirmationVerifier = { find: () => Promise.resolve(null) };

/** Local double. Grants exist only when the process itself creates them. */
export class LocalConfirmations implements ConfirmationVerifier {
  private readonly grants = new Map<string, ConfirmationGrant>();

  grant(confirmationId: string, grant: ConfirmationGrant) {
    this.grants.set(confirmationId, grant);
  }

  find(confirmationId: string) {
    return Promise.resolve(this.grants.get(confirmationId) ?? null);
  }
}
