import { Module } from '@nestjs/common';
import { APP_CONFIG, type AppConfig } from '../shared/config.js';
import { analyzerDouble, REFERENCE_ANALYZER } from './intake/analyzer.js';
import { IntakeController } from './intake/intake.controller.js';
import { AuditIntake } from './intake/intake.js';
import { IntakeWorker } from './intake/worker.js';

@Module({
  controllers: [IntakeController],
  providers: [
    { provide: REFERENCE_ANALYZER, inject: [APP_CONFIG], useFactory: (config: AppConfig) => (config.mode === 'local' ? analyzerDouble : null) },
    AuditIntake,
    IntakeWorker,
  ],
})
export class RefCheckModule {}
