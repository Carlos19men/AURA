import type { OperationId } from './operations.js';
import { ProblemException } from './problem.js';

export interface ReceiptKey {
  subject: string;
  operationId: OperationId;
  idempotencyKey: string;
}

export interface Receipt {
  inputFingerprint: string;
  result: unknown;
  expiresAt: Date;
}

/**
 * Work that commits or rolls back together. A database implementation needs a unique constraint on the
 * receipt key and another on the confirmation id, and must make a concurrent duplicate wait for the first commit.
 */
export interface WriteTransaction {
  readonly db?: import('../operations/database.js').Sql;
  findReceipt(key: ReceiptKey, now: Date): Promise<Receipt | null>;
  saveReceipt(key: ReceiptKey, receipt: Receipt): Promise<void>;
  /** Returns false when the confirmation was already used. */
  consumeConfirmation(confirmationId: string, expiresAt: Date): Promise<boolean>;
}

export interface WriteStore {
  transaction<T>(work: (transaction: WriteTransaction) => Promise<T>): Promise<T>;
}

export const WRITE_STORE = Symbol('WRITE_STORE');

/** Reject writes without a configured store. */
export const unavailableWriteStore: WriteStore = {
  transaction: () => Promise.reject(new ProblemException('DEPENDENCY_UNAVAILABLE', { retryAfterSeconds: 60 })),
};

/** Local double. Runs one transaction at a time and forgets everything on restart. */
export class MemoryWriteStore implements WriteStore {
  private receipts = new Map<string, Receipt>();
  private confirmations = new Set<string>();
  private tail: Promise<unknown> = Promise.resolve();

  transaction<T>(work: (transaction: WriteTransaction) => Promise<T>): Promise<T> {
    const run = this.tail.then(() => this.run(work));
    this.tail = run.catch(() => undefined);
    return run;
  }

  private async run<T>(work: (transaction: WriteTransaction) => Promise<T>): Promise<T> {
    const receipts = new Map(this.receipts);
    const confirmations = new Set(this.confirmations);
    const idOf = (key: ReceiptKey) => JSON.stringify([key.subject, key.operationId, key.idempotencyKey]);

    const result = await work({
      findReceipt: (key, now) => {
        for (const [id, receipt] of receipts) if (receipt.expiresAt <= now) receipts.delete(id);
        return Promise.resolve(structuredClone(receipts.get(idOf(key)) ?? null));
      },
      saveReceipt: (key, receipt) => {
        receipts.set(idOf(key), structuredClone(receipt));
        return Promise.resolve();
      },
      consumeConfirmation: (confirmationId) => {
        const unused = !confirmations.has(confirmationId);
        confirmations.add(confirmationId);
        return Promise.resolve(unused);
      },
    });
    this.receipts = receipts;
    this.confirmations = confirmations;
    return result;
  }
}
