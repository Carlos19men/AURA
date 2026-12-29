import { Module } from '@nestjs/common';
import { APP_CONFIG, type AppConfig } from '../shared/config.js';
import { CLOCK, type Clock } from '../shared/clock.js';
import { LocalAnalyzer } from './analysis/analysis.js';
import { REFERENCE_ANALYZER } from './intake/analyzer.js';
import { DOCUMENT_READER, LocalDocuments } from './documents/reader.js';
import { IntakeController } from './intake/intake.controller.js';
import { AuditIntake } from './intake/intake.js';
import { ReviewController } from './resolution/review.controller.js';
import { IntakeWorker } from './intake/worker.js';

@Module({
  controllers: [IntakeController, ReviewController],
  providers: [
    {
      provide: REFERENCE_ANALYZER, inject: [APP_CONFIG, CLOCK],
      useFactory: (config: AppConfig, clock: Clock) => config.mode === 'local' ? new LocalAnalyzer(clock) : null,
    },
    {
      provide: DOCUMENT_READER, inject: [APP_CONFIG],
      useFactory: (config: AppConfig) => config.mode === 'local' ? new LocalDocuments() : null,
    },
    AuditIntake,
    IntakeWorker,
  ],
})
export class RefCheckModule {}
