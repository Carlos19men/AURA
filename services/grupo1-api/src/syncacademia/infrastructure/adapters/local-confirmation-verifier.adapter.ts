import { Injectable } from '@nestjs/common';
import { PlatformDelegatedTokenVerifierService } from '../../../common/auth/platform-delegated-token-verifier.service.js';
import type {
  ConfirmationVerificationResult,
  ConfirmationVerifierPort,
  VerifyConfirmationParams,
} from '../../application/ports/confirmation-verifier.port.js';
import { AuthContextMode } from '../../domain/syncacademia.enums.js';
import { CONFIRMATION_ID_PATTERN } from '../../resource-catalog.constants.js';

/**
 * Controlled local double validating `X-Confirmation-Id` references during
 * development and automated tests while the shared confirmation service is
 * unavailable.
 */
@Injectable()
export class LocalConfirmationVerifierAdapter implements ConfirmationVerifierPort {
  constructor(
    private readonly tokenVerifier: PlatformDelegatedTokenVerifierService,
  ) {}

  verifyConfirmation(
    params: VerifyConfirmationParams,
  ): Promise<ConfirmationVerificationResult> {
    // A format check proves nothing, so integrated mode must fail closed.
    const isVerified =
      !this.tokenVerifier.isIntegratedMode() &&
      CONFIRMATION_ID_PATTERN.test(params.confirmationId);
    return Promise.resolve({
      verified: isVerified,
      mode: AuthContextMode.LOCAL_DOUBLE,
    });
  }
}
