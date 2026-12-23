import { Module } from '@nestjs/common';
import { SyncnotesController } from './syncnotes.controller.js';
import { SyncnotesService } from './syncnotes.service.js';
import { PrismaService } from './prisma.service.js';
import {
  SYNCNOTES_IMPORT_JOB_EXECUTOR,
  SyncnotesImportWorker,
} from './import-worker.service.js';
import { SyncnotesImportPipelineExecutor } from './import-pipeline-executor.service.js';
import { PdfExtractionService } from './pdf-extraction.service.js';
import { SYNCNOTES_PDF_DOCUMENT_READER } from './pdf-extraction.types.js';
import { XlsxExtractionService } from './xlsx-extraction.service.js';
import { SYNCNOTES_XLSX_DOCUMENT_READER } from './xlsx-extraction.types.js';
import { ContentNormalizationService } from './content-normalization.service.js';
import { MaterialAccessService } from './material-access.service.js';
import { SYNCNOTES_ACTOR_IDENTITY_RESOLVER } from './material-access.types.js';
import { SYNCNOTES_CLOCK, SYSTEM_SYNCNOTES_CLOCK } from './syncnotes.config.js';
import { SyncnotesProblemDetailsFilter } from './syncnotes-problem-details.js';
import { SyncnotesRetentionCleanupService } from './syncnotes-retention-cleanup.service.js';
import { SyncnotesDomainEventPublisherService } from './domain-event-publisher.service.js';
import {
  SYNCNOTES_DOMAIN_EVENT_PUBLISHER,
  SYNCNOTES_DOMAIN_EVENT_TRANSPORT,
} from './domain-events.types.js';
import { SyncnotesChatCatalogService } from './chat-client.service.js';

@Module({
  controllers: [SyncnotesController],
  providers: [
    SyncnotesService,
    PrismaService,
    {
      provide: SYNCNOTES_CLOCK,
      useValue: SYSTEM_SYNCNOTES_CLOCK,
    },
    {
      provide: SYNCNOTES_DOMAIN_EVENT_TRANSPORT,
      useValue: undefined,
    },
    SyncnotesDomainEventPublisherService,
    {
      provide: SYNCNOTES_DOMAIN_EVENT_PUBLISHER,
      useExisting: SyncnotesDomainEventPublisherService,
    },
    SyncnotesProblemDetailsFilter,
    SyncnotesRetentionCleanupService,
    {
      provide: SYNCNOTES_ACTOR_IDENTITY_RESOLVER,
      useValue: undefined,
    },
    MaterialAccessService,
    SyncnotesImportPipelineExecutor,
    {
      provide: SYNCNOTES_IMPORT_JOB_EXECUTOR,
      useExisting: SyncnotesImportPipelineExecutor,
    },
    SyncnotesImportPipelineExecutor,
    SyncnotesImportWorker,
    {
      provide: SYNCNOTES_PDF_DOCUMENT_READER,
      useValue: undefined,
    },
    PdfExtractionService,
    {
      provide: SYNCNOTES_XLSX_DOCUMENT_READER,
      useValue: undefined,
    },
    XlsxExtractionService,
    ContentNormalizationService,
    SyncnotesChatCatalogService,
  ],
  exports: [
    SyncnotesService,
    PrismaService,
    SYNCNOTES_CLOCK,
    SyncnotesDomainEventPublisherService,
    SYNCNOTES_DOMAIN_EVENT_PUBLISHER,
    SyncnotesProblemDetailsFilter,
    SyncnotesRetentionCleanupService,
    MaterialAccessService,
    SyncnotesImportPipelineExecutor,
    SyncnotesImportWorker,
    PdfExtractionService,
    XlsxExtractionService,
    ContentNormalizationService,
    SyncnotesChatCatalogService,
  ],
})
export class SyncnotesModule {}
