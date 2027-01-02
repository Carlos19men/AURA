import { Module } from '@nestjs/common';
import { APP_CONFIG, type AppConfig } from '../shared/config.js';
import { CLOCK, type Clock } from '../shared/clock.js';
import { CatalogController } from './catalog/catalog.controller.js';
import { LocalIndex } from './catalog/index.js';
import { LocalAnalyzer } from './analysis/analysis.js';
import { AuditsController } from './audits/audits.controller.js';
import { AuditReader } from './audits/audits.js';
import { REFERENCE_ANALYZER } from './intake/analyzer.js';
import { DOCUMENT_READER, LocalDocuments } from './documents/reader.js';
import { IntakeController } from './intake/intake.controller.js';
import { AuditIntake } from './intake/intake.js';
import { LookupCache } from './providers/cache.js';
import { connect, LOOKUPS, type Lookups } from './providers/lookups.js';
import { ReviewController } from './resolution/review.controller.js';
import { IntakeWorker } from './intake/worker.js';

@Module({
  controllers: [IntakeController, AuditsController, ReviewController, CatalogController],
  providers: [
    LocalIndex,
    LookupCache,
    {
      provide: LOOKUPS, inject: [APP_CONFIG, LookupCache],
      useFactory: (config: AppConfig, cache: LookupCache) => config.lookups ? connect(config.lookups, cache) : null,
    },
    {
      provide: REFERENCE_ANALYZER, inject: [APP_CONFIG, CLOCK, LocalIndex, LOOKUPS],
      useFactory: (config: AppConfig, clock: Clock, index: LocalIndex, lookups: Lookups | null) => {
        const readIndex = index.snapshot.bind(index);
        if (lookups) return new LocalAnalyzer(clock, { crossref: lookups.crossref, openalex: lookups.openalex, sib_local: null }, readIndex, lookups.read);
        return config.mode === 'local' ? new LocalAnalyzer(clock, undefined, readIndex) : null;
      },
    },
    {
      provide: DOCUMENT_READER, inject: [APP_CONFIG],
      useFactory: (config: AppConfig) => config.mode === 'local' ? new LocalDocuments() : null,
    },
    AuditIntake,
    AuditReader,
    IntakeWorker,
  ],
})
export class RefCheckModule {}
