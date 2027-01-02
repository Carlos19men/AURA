import { Inject, Injectable } from '@nestjs/common';
import { CLOCK, type Clock } from './clock.js';
import { CONFIRMATIONS, type ConfirmationVerifier } from './confirmations.js';
import { PartialResult } from './envelope.js';
import { fingerprint } from './fingerprint.js';
import type { Call } from './http.js';
import { policyOf } from './operations.js';
import { ProblemException } from './problem.js';
import { WRITE_STORE, type WriteStore, type WriteTransaction } from './write-store.js';

export const RECEIPT_TTL_MS = 24 * 60 * 60 * 1000;

export interface WriteCommand<T> {
  /** Checks ownership and applies the change. Only database work belongs here: it can roll back. */
  apply(transaction: WriteTransaction): Promise<T>;
  /**
   * Runs before a stored result is returned again. Throw if the actor lost access since the first call.
   * A deletion has nothing left to check and should store only its minimal result.
   */
  authorizeReplay(transaction: WriteTransaction, result: T): Promise<void>;
}

/** Runs a write once per actor, operation and Idempotency-Key, consuming its confirmation with the change. */
@Injectable()
export class WriteExecutor {
  constructor(
    @Inject(WRITE_STORE) private readonly store: WriteStore,
    @Inject(CONFIRMATIONS) private readonly confirmations: ConfirmationVerifier,
    @Inject(CLOCK) private readonly clock: Clock,
  ) {}

  execute<T>(call: Call, command: WriteCommand<T>): Promise<T> {
    const { operationId, actor, idempotencyKey } = call;
    if (!idempotencyKey) throw new ProblemException('INVALID_OR_INSUFFICIENT_INPUT');
    const key = { subject: actor.subject, operationId, idempotencyKey };
    const inputFingerprint = fingerprint(call.input);

    return this.store.transaction(async (transaction) => {
      const now = this.clock();
      const receipt = await transaction.findReceipt(key, now);
      if (receipt) {
        if (receipt.inputFingerprint !== inputFingerprint) throw new ProblemException('VERSION_OR_IDEMPOTENCY_CONFLICT');
        await command.authorizeReplay(transaction, receipt.result as T);
        return receipt.result as T;
      }
      if (policyOf(operationId).confirmation) await this.useConfirmation(call, inputFingerprint, transaction, now);
      const result = await command.apply(transaction);
      if (result instanceof PartialResult) throw new TypeError('A write cannot store a PartialResult');
      await transaction.saveReceipt(key, { inputFingerprint, result, expiresAt: new Date(now.getTime() + RECEIPT_TTL_MS) });
      return result;
    });
  }

  private async useConfirmation(call: Call, inputFingerprint: string, transaction: WriteTransaction, now: Date) {
    const grant = call.confirmationId ? await this.confirmations.find(call.confirmationId) : null;
    const matches =
      grant !== null &&
      grant.subject === call.actor.subject &&
      grant.operationId === call.operationId &&
      grant.inputFingerprint === inputFingerprint &&
      grant.expiresAt > now;
    if (!call.confirmationId || !matches || !(await transaction.consumeConfirmation(call.confirmationId, grant.expiresAt))) {
      throw new ProblemException('ACCESS_DENIED');
    }
  }
}
