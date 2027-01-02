import { Module } from '@nestjs/common';
import { PlatformDelegatedTokenVerifierService } from '../common/auth/platform-delegated-token-verifier.service.js';
import { ConfirmationModule } from '../common/confirmation/confirmation.module.js';
import { SyncnotesController } from './presentation/syncnotes.controller.js';
import { SyncnotesService } from './application/syncnotes.service.js';
import { SyncnotesImportService } from './application/syncnotes-import.service.js';
import { SyncnotesQueryService } from './application/syncnotes-query.service.js';
import { SyncnotesSemanticSearchService } from './application/syncnotes-semantic-search.service.js';
import { SyncnotesRetirementService } from './application/syncnotes-retirement.service.js';
import { SyncnotesRepository } from './infrastructure/persistence/syncnotes.repository.js';
import { GeminiEmbeddingsClient } from './infrastructure/gemini-embeddings.client.js';
import { GeminiOcrClient } from './infrastructure/gemini-ocr.client.js';
import { PrismaService } from './infrastructure/prisma.service.js';
import {
  SYNCNOTES_IMPORT_JOB_EXECUTOR,
  SyncnotesImportWorker,
} from './infrastructure/import-worker.service.js';
import { SyncnotesImportPipelineExecutor } from './import-pipeline-executor.service.js';
import { SyncnotesChatCatalogService } from './chat-client.service.js';
import { PdfExtractionService } from './application/pdf-extraction.service.js';
import { ExtractionRepository } from './infrastructure/persistence/extraction.repository.js';
import { SYNCNOTES_PDF_DOCUMENT_READER } from './domain/pdf-extraction.types.js';
import { XlsxExtractionService } from './application/xlsx-extraction.service.js';
import { SYNCNOTES_XLSX_DOCUMENT_READER } from './domain/xlsx-extraction.types.js';
import { ContentNormalizationService } from './application/content-normalization.service.js';
import { NormalizationRepository } from './infrastructure/persistence/normalization.repository.js';
import { MaterialAccessService } from './application/material-access.service.js';
import { MaterialAccessRepository } from './infrastructure/persistence/material-access.repository.js';
import { MaterialPermissionsService } from './application/material-permissions.service.js';
import { MaterialPermissionsRepository } from './infrastructure/persistence/material-permissions.repository.js';
import { SYNCNOTES_ACTOR_IDENTITY_RESOLVER } from './domain/material-access.types.js';
import { SYNCNOTES_CLOCK, SYSTEM_SYNCNOTES_CLOCK } from './infrastructure/syncnotes.config.js';
import { SyncnotesProblemDetailsFilter } from './presentation/syncnotes-problem-details.js';
import { SyncnotesRetentionCleanupService } from './infrastructure/syncnotes-retention-cleanup.service.js';
import { SyncnotesDomainEventPublisherService } from './infrastructure/domain-event-publisher.service.js';
import { createSyncnotesDomainEventTransport } from './infrastructure/redis-event.transport.js';
import { ChatDocumentReader } from './infrastructure/chat-document.reader.js';
import {
  SYNCNOTES_DOMAIN_EVENT_PUBLISHER,
  SYNCNOTES_DOMAIN_EVENT_TRANSPORT,
} from './domain/domain-events.types.js';

@Module({
  imports: [ConfirmationModule],
  controllers: [SyncnotesController],
  providers: [
    SyncnotesRepository,
    SyncnotesRetirementService,
    SyncnotesImportService,
    SyncnotesQueryService,
    GeminiEmbeddingsClient,
    SyncnotesSemanticSearchService,
    SyncnotesService,
    PrismaService,
    {
      provide: SYNCNOTES_CLOCK,
      useValue: SYSTEM_SYNCNOTES_CLOCK,
    },
    {
      provide: SYNCNOTES_DOMAIN_EVENT_TRANSPORT,
      useFactory: createSyncnotesDomainEventTransport,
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
    PlatformDelegatedTokenVerifierService,
    MaterialAccessRepository,
    MaterialAccessService,
    MaterialPermissionsRepository,
    MaterialPermissionsService,
    {
      provide: SYNCNOTES_IMPORT_JOB_EXECUTOR,
      useExisting: SyncnotesImportPipelineExecutor,
    },
    SyncnotesImportPipelineExecutor,
    SyncnotesImportWorker,
    ChatDocumentReader,
    {
      provide: SYNCNOTES_PDF_DOCUMENT_READER,
      useExisting: ChatDocumentReader,
    },
    ExtractionRepository,
    GeminiOcrClient,
    PdfExtractionService,
    {
      provide: SYNCNOTES_XLSX_DOCUMENT_READER,
      useExisting: ChatDocumentReader,
    },
    XlsxExtractionService,
    NormalizationRepository,
    ContentNormalizationService,
    SyncnotesChatCatalogService,
  ],
  exports: [
    SyncnotesRepository,
    SyncnotesRetirementService,
    SyncnotesImportService,
    SyncnotesQueryService,
    GeminiEmbeddingsClient,
    SyncnotesSemanticSearchService,
    SyncnotesService,
    PrismaService,
    SYNCNOTES_CLOCK,
    SyncnotesDomainEventPublisherService,
    SYNCNOTES_DOMAIN_EVENT_PUBLISHER,
    SyncnotesProblemDetailsFilter,
    SyncnotesRetentionCleanupService,
    PlatformDelegatedTokenVerifierService,
    MaterialAccessRepository,
    MaterialAccessService,
    MaterialPermissionsRepository,
    MaterialPermissionsService,
    SyncnotesImportPipelineExecutor,
    SyncnotesImportWorker,
    PdfExtractionService,
    XlsxExtractionService,
    NormalizationRepository,
    ContentNormalizationService,
    SyncnotesChatCatalogService,
  ],
})
export class SyncnotesModule { }
