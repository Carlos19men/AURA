import { Injectable } from '@nestjs/common';
import { PlatformDelegatedTokenVerifierService } from '../../../common/auth/platform-delegated-token-verifier.service.js';
import { ChatApiConfirmationVerifierAdapter } from '../../../common/confirmation/chat-api-confirmation-verifier.adapter.js';
import type {
  ConfirmationVerificationResult,
  ConfirmationVerifierPort,
  VerifyConfirmationParams,
} from '../../application/ports/confirmation-verifier.port.js';
import { LocalConfirmationVerifierAdapter } from './local-confirmation-verifier.adapter.js';

/**
 * Mode-aware confirmation verifier for SyncAcademia privileged writes.
 *
 * Uses the CHAT-18 HMAC-signed HTTP verifier (`ChatApiConfirmationVerifierAdapter`)
 * whenever `G1_AUTH_MODE=integrated`, and falls back to the controlled local
 * double strictly in `local_double` mode so isolated SA-13 tests keep working.
 */
@Injectable()
export class SyncacademiaConfirmationVerifierAdapter
  implements ConfirmationVerifierPort
{
  constructor(
    private readonly tokenVerifier: PlatformDelegatedTokenVerifierService,
    private readonly chatApiVerifier: ChatApiConfirmationVerifierAdapter,
    private readonly localVerifier: LocalConfirmationVerifierAdapter,
  ) {}

  verifyConfirmation(
    params: VerifyConfirmationParams,
  ): Promise<ConfirmationVerificationResult> {
    if (this.tokenVerifier.isIntegratedMode()) {
      return this.chatApiVerifier.verifyConfirmation(params);
    }

    return this.localVerifier.verifyConfirmation(params);
  }
}
