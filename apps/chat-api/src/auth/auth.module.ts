import { Module } from '@nestjs/common';
import { ConversationsModule } from '../conversations/conversations.module.js';
import { GOOGLE_IDENTITY_PROVIDER } from './auth.constants.js';
import { GoogleAuthUseCase } from './application/google-auth.use-case.js';
import { GoogleOAuthAdapter } from './infrastructure/google-oauth.adapter.js';
import { AuthController } from './presentation/auth.controller.js';

/** Authentication module providing Google sign-in restricted to allowed hosted domains. */
@Module({
  imports: [ConversationsModule],
  controllers: [AuthController],
  providers: [
    GoogleAuthUseCase,
    GoogleOAuthAdapter,
    {
      provide: GOOGLE_IDENTITY_PROVIDER,
      useExisting: GoogleOAuthAdapter,
    },
  ],
})
export class AuthModule {}
