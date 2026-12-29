import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { ConversationsModule } from '../conversations/conversations.module.js';
import { GOOGLE_IDENTITY_PROVIDER, SESSION_REPOSITORY } from './auth.constants.js';
import { DelegatedIdentityService } from './application/delegated-identity.service.js';
import { GoogleAuthUseCase } from './application/google-auth.use-case.js';
import { SessionUseCase } from './application/session.use-case.js';
import { GoogleOAuthAdapter } from './infrastructure/google-oauth.adapter.js';
import { PrismaSessionRepository } from './infrastructure/prisma-session.repository.js';
import { AuthController } from './presentation/auth.controller.js';
import { SessionGuard } from './presentation/session.guard.js';

/** Authentication module providing Google sign-in and opaque server-side AURA sessions. */
@Module({
  imports: [ConversationsModule],
  controllers: [AuthController],
  providers: [
    GoogleAuthUseCase,
    SessionUseCase,
    DelegatedIdentityService,
    GoogleOAuthAdapter,
    PrismaSessionRepository,
    {
      provide: GOOGLE_IDENTITY_PROVIDER,
      useExisting: GoogleOAuthAdapter,
    },
    {
      provide: SESSION_REPOSITORY,
      useExisting: PrismaSessionRepository,
    },
    {
      provide: APP_GUARD,
      useClass: SessionGuard,
    },
  ],
  exports: [SessionUseCase, DelegatedIdentityService, SESSION_REPOSITORY],
})
export class AuthModule {}
