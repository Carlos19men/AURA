import { Global, Module } from '@nestjs/common';
import { PlatformDelegatedTokenVerifierService } from '../auth/platform-delegated-token-verifier.service.js';
import { ChatApiConfirmationVerifierAdapter } from './chat-api-confirmation-verifier.adapter.js';
import { CONFIRMATION_VERIFIER_PORT } from './confirmation-verifier.port.js';

/** Reusable confirmation verification module shared by SyncNotes and SA-09. */
@Global()
@Module({
  providers: [
    PlatformDelegatedTokenVerifierService,
    ChatApiConfirmationVerifierAdapter,
    {
      provide: CONFIRMATION_VERIFIER_PORT,
      useExisting: ChatApiConfirmationVerifierAdapter,
    },
  ],
  exports: [
    PlatformDelegatedTokenVerifierService,
    ChatApiConfirmationVerifierAdapter,
    CONFIRMATION_VERIFIER_PORT,
  ],
})
export class ConfirmationModule {}
