export interface DocumentCustodian {
  /**
   * Withdraws every document permission that the student granted before that instant. It must be safe to repeat.
   * Resolving means that none of them is left. Any failure must reject.
   */
  revokeAll(owner: string, grantedBefore: Date, signal: AbortSignal): Promise<void>;
}

/** Null until the platform decides who keeps the Google permissions (D04). */
export const DOCUMENT_CUSTODIAN = Symbol('DOCUMENT_CUSTODIAN');
