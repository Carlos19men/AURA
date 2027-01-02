import { Module } from '@nestjs/common';
import { PrismaModule } from '../prisma/prisma.module.js';
import { ConfirmationsUseCase } from './application/confirmations.use-case.js';
import { CONFIRMATIONS_REPOSITORY } from './confirmations.constants.js';
import { PrismaConfirmationsRepository } from './infrastructure/persistence/prisma-confirmations.repository.js';
import { ConfirmationsController } from './presentation/confirmations.controller.js';
import { InternalConfirmationController } from './presentation/internal-confirmation.controller.js';
import { SessionOnlyConfirmationGuard } from './presentation/session-only-confirmation.guard.js';

/** Verifiable single-use action confirmations module (CHAT-18 / AUR-83). */
@Module({
  imports: [PrismaModule],
  controllers: [ConfirmationsController, InternalConfirmationController],
  providers: [
    ConfirmationsUseCase,
    PrismaConfirmationsRepository,
    SessionOnlyConfirmationGuard,
    {
      provide: CONFIRMATIONS_REPOSITORY,
      useExisting: PrismaConfirmationsRepository,
    },
  ],
  exports: [ConfirmationsUseCase, CONFIRMATIONS_REPOSITORY],
})
export class ConfirmationsModule {}
