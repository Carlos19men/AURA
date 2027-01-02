import { Injectable } from '@nestjs/common';
import { PlatformDelegatedTokenVerifierService } from '../../../common/auth/platform-delegated-token-verifier.service.js';
import type {
  ConfirmationVerificationResult,
  ConfirmationVerifierPort,
  VerifyConfirmationParams,
} from '../../application/ports/confirmation-verifier.port.js';
import {
  AuthContextMode,
  ConfirmationRejectionReason,
} from '../../domain/syncacademia.enums.js';
import { CONFIRMATION_ID_PATTERN } from '../../resource-catalog.constants.js';
import { EXPIRED_CONFIRMATION_PREFIX } from '../../schedule-confirmation.constants.js';

/** Record stored in the local confirmation verifier double for deterministic tests. */
export interface RegisteredConfirmation {
  confirmationId: string;
  actorId: string;
  operationId: string;
  resourceId?: string;
  expiresAt: Date;
}

/**
 * Controlled local double validating `X-Confirmation-Id` references during
 * development and automated tests while the shared confirmation service is
 * unavailable.
 */
@Injectable()
export class LocalConfirmationVerifierAdapter implements ConfirmationVerifierPort {
  private readonly confirmations = new Map<string, RegisteredConfirmation>();

  constructor(
    private readonly tokenVerifier: PlatformDelegatedTokenVerifierService,
  ) {}

  /** Registers a scoped confirmation record for deterministic test scenarios. */
  registerConfirmation(record: RegisteredConfirmation): void {
    this.confirmations.set(record.confirmationId, { ...record });
  }

  /** Clears all registered confirmation records from the local double. */
  reset(): void {
    this.confirmations.clear();
  }

  verifyConfirmation(
    params: VerifyConfirmationParams,
  ): Promise<ConfirmationVerificationResult> {
    // A format check proves nothing, so integrated mode must fail closed.
    if (this.tokenVerifier.isIntegratedMode()) {
      return Promise.resolve({
        verified: false,
        mode: AuthContextMode.LOCAL_DOUBLE,
        reason: ConfirmationRejectionReason.INVALID,
      });
    }

    const registered = this.confirmations.get(params.confirmationId);
    if (registered) {
      return Promise.resolve(this.verifyRegistered(registered, params));
    }

    if (params.confirmationId.startsWith(EXPIRED_CONFIRMATION_PREFIX)) {
      return Promise.resolve({
        verified: false,
        mode: AuthContextMode.LOCAL_DOUBLE,
        reason: ConfirmationRejectionReason.EXPIRED,
      });
    }

    const isValidPattern = CONFIRMATION_ID_PATTERN.test(params.confirmationId);
    return Promise.resolve({
      verified: isValidPattern,
      mode: AuthContextMode.LOCAL_DOUBLE,
      ...(isValidPattern ? {} : { reason: ConfirmationRejectionReason.INVALID }),
    });
  }

  private verifyRegistered(
    registered: RegisteredConfirmation,
    params: VerifyConfirmationParams,
  ): ConfirmationVerificationResult {
    if (registered.expiresAt.getTime() <= Date.now()) {
      return {
        verified: false,
        mode: AuthContextMode.LOCAL_DOUBLE,
        reason: ConfirmationRejectionReason.EXPIRED,
      };
    }

    if (registered.actorId !== params.actorId) {
      return {
        verified: false,
        mode: AuthContextMode.LOCAL_DOUBLE,
        reason: ConfirmationRejectionReason.ACTOR_MISMATCH,
      };
    }

    if (registered.operationId !== params.operationId) {
      return {
        verified: false,
        mode: AuthContextMode.LOCAL_DOUBLE,
        reason: ConfirmationRejectionReason.OPERATION_MISMATCH,
      };
    }

    const hasResourceMismatch =
      registered.resourceId !== undefined &&
      params.resourceId !== undefined &&
      registered.resourceId !== params.resourceId;
    if (hasResourceMismatch) {
      return {
        verified: false,
        mode: AuthContextMode.LOCAL_DOUBLE,
        reason: ConfirmationRejectionReason.RESOURCE_MISMATCH,
      };
    }

    return {
      verified: true,
      mode: AuthContextMode.LOCAL_DOUBLE,
    };
  }
}
