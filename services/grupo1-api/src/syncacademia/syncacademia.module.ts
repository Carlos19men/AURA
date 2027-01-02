import { Module } from '@nestjs/common';
import { PlatformDelegatedTokenVerifierService } from '../common/auth/platform-delegated-token-verifier.service.js';
import { ChatApiConfirmationVerifierAdapter } from '../common/confirmation/chat-api-confirmation-verifier.adapter.js';
import { PrismaModule } from '../prisma/prisma.module.js';
import { AcademicCatalogService } from './application/academic-catalog.service.js';
import { AcademicEventDispatcherService } from './application/academic-event-dispatcher.service.js';
import { AcademicReferencesService } from './application/academic-references.service.js';
import { AcademicResourcesService } from './application/academic-resources.service.js';
import { AgendaService } from './application/agenda.service.js';
import { CanvasService } from './application/canvas.service.js';
import { EvaluationPlanService } from './application/evaluation-plan.service.js';
import { EvaluationQueryService } from './application/evaluation-query.service.js';
import { GoogleCalendarService } from './application/google-calendar.service.js';
import { LaboratoryAvailabilityService } from './application/laboratory-availability.service.js';
import { DigitalPdfExtractionService } from './application/digital-pdf-extraction.service.js';
import { ImportDraftService } from './application/import-draft.service.js';
import { ImportOperationRunnerService } from './application/import-operation-runner.service.js';
import { PdfValidationService } from './application/pdf-validation.service.js';
import { ACADEMIC_CATALOG_REPOSITORY_PORT } from './application/ports/academic-catalog-repository.port.js';
import { ACADEMIC_EVENT_OUTBOX_PORT } from './application/ports/academic-event-outbox.port.js';
import { ACADEMIC_EVENT_TRANSPORT_PORT } from './application/ports/academic-event-transport.port.js';
import { ACADEMIC_LOAD_REPOSITORY_PORT } from './application/ports/academic-load-repository.port.js';
import { ACADEMIC_REFERENCE_REPOSITORY_PORT } from './application/ports/academic-reference-repository.port.js';
import { ACADEMIC_RESOURCE_REPOSITORY_PORT } from './application/ports/academic-resource-repository.port.js';
import { AGENDA_REPOSITORY_PORT } from './application/ports/agenda-repository.port.js';
import { CANVAS_CLIENT_PORT } from './application/ports/canvas-client.port.js';
import { CANVAS_REPOSITORY_PORT } from './application/ports/canvas-repository.port.js';
import { EVALUATION_PLAN_REPOSITORY_PORT } from './application/ports/evaluation-plan-repository.port.js';
import { EVALUATION_QUERY_REPOSITORY_PORT } from './application/ports/evaluation-query-repository.port.js';
import { GOOGLE_CALENDAR_CLIENT_PORT } from './application/ports/google-calendar-client.port.js';
import { GOOGLE_CALENDAR_REPOSITORY_PORT } from './application/ports/google-calendar-repository.port.js';
import { ACTOR_CONTEXT_PORT } from './application/ports/actor-context.port.js';
import { CONFIRMATION_VERIFIER_PORT } from './application/ports/confirmation-verifier.port.js';
import {
  DOCUMENT_STORAGE_PORT,
  type DocumentStoragePort,
} from './application/ports/document-storage.port.js';
import { IMPORT_JOB_EXECUTOR_PORT } from './application/ports/import-job-executor.port.js';
import { LABORATORY_AVAILABILITY_REPOSITORY_PORT } from './application/ports/laboratory-availability-repository.port.js';
import { RESOURCE_CATALOG_REPOSITORY_PORT } from './application/ports/resource-catalog-repository.port.js';
import { SCHEDULE_IMPORT_REPOSITORY_PORT } from './application/ports/schedule-import-repository.port.js';
import { ResourceCatalogService } from './application/resource-catalog.service.js';
import { ScheduleConfirmationService } from './application/schedule-confirmation.service.js';
import { SyncacademiaService } from './application/syncacademia.service.js';
import { ChatDocumentStorageAdapter } from './infrastructure/adapters/chat-document-storage.adapter.js';
import { CanvasHttpClientAdapter } from './infrastructure/adapters/canvas-http-client.adapter.js';
import { CanvasTokenCryptoService } from './infrastructure/crypto/canvas-token-crypto.service.js';
import { GoogleCalendarHttpClientAdapter } from './infrastructure/adapters/google-calendar-http-client.adapter.js';
import { GoogleCalendarTokenCryptoService } from './infrastructure/crypto/google-calendar-token-crypto.service.js';
import { LocalActorContextAdapter } from './infrastructure/adapters/local-actor-context.adapter.js';
import { LocalConfirmationVerifierAdapter } from './infrastructure/adapters/local-confirmation-verifier.adapter.js';
import { LocalDocumentStorageAdapter } from './infrastructure/adapters/local-document-storage.adapter.js';
import { LocalImportJobExecutorAdapter } from './infrastructure/adapters/local-import-job-executor.adapter.js';
import { PlatformActorContextAdapter } from './infrastructure/adapters/platform-actor-context.adapter.js';
import { createAcademicEventTransport } from './infrastructure/adapters/redis-academic-event-transport.adapter.js';
import { SyncacademiaConfirmationVerifierAdapter } from './infrastructure/adapters/syncacademia-confirmation-verifier.adapter.js';
import { PdfValidationConfig } from './infrastructure/config/pdf-validation.config.js';
import { PrismaAcademicCatalogRepository } from './infrastructure/persistence/prisma-academic-catalog.repository.js';
import { PrismaAcademicEventOutboxRepository } from './infrastructure/persistence/prisma-academic-event-outbox.repository.js';
import { PrismaAcademicLoadRepository } from './infrastructure/persistence/prisma-academic-load.repository.js';
import { PrismaAcademicReferenceRepository } from './infrastructure/persistence/prisma-academic-reference.repository.js';
import { PrismaAcademicResourceRepository } from './infrastructure/persistence/prisma-academic-resource.repository.js';
import { PrismaAgendaRepository } from './infrastructure/persistence/prisma-agenda.repository.js';
import { PrismaCanvasRepository } from './infrastructure/persistence/prisma-canvas.repository.js';
import { PrismaEvaluationPlanRepository } from './infrastructure/persistence/prisma-evaluation-plan.repository.js';
import { PrismaEvaluationQueryRepository } from './infrastructure/persistence/prisma-evaluation-query.repository.js';
import { PrismaGoogleCalendarRepository } from './infrastructure/persistence/prisma-google-calendar.repository.js';
import { PrismaLaboratoryAvailabilityRepository } from './infrastructure/persistence/prisma-laboratory-availability.repository.js';
import { PrismaResourceCatalogRepository } from './infrastructure/persistence/prisma-resource-catalog.repository.js';
import { PrismaScheduleImportRepository } from './infrastructure/persistence/prisma-schedule-import.repository.js';
import { AcademicCatalogController } from './presentation/academic-catalog.controller.js';
import { AcademicResourcesController } from './presentation/academic-resources.controller.js';
import { AgendaController } from './presentation/agenda.controller.js';
import { CanvasController } from './presentation/canvas.controller.js';
import { EvaluationPlanController } from './presentation/evaluation-plan.controller.js';
import { EvaluationQueryController } from './presentation/evaluation-query.controller.js';
import { GoogleCalendarController } from './presentation/google-calendar.controller.js';
import { LaboratoryAvailabilityController } from './presentation/laboratory-availability.controller.js';
import { ActorContextGuard } from './presentation/guards/actor-context.guard.js';
import { ResourceCatalogController } from './presentation/resource-catalog.controller.js';
import { ScheduleConfirmationController } from './presentation/schedule-confirmation.controller.js';
import { SyncacademiaController } from './presentation/syncacademia.controller.js';

/** NestJS module wiring SyncAcademia presentation, application, and infrastructure layers. */
@Module({
  imports: [PrismaModule],
  controllers: [
    SyncacademiaController,
    AcademicResourcesController,
    AcademicCatalogController,
    ResourceCatalogController,
    ScheduleConfirmationController,
    AgendaController,
    CanvasController,
    EvaluationPlanController,
    EvaluationQueryController,
    GoogleCalendarController,
    LaboratoryAvailabilityController,
  ],
  providers: [
    PdfValidationConfig,
    PdfValidationService,
    DigitalPdfExtractionService,
    ImportDraftService,
    ImportOperationRunnerService,
    AcademicResourcesService,
    AcademicCatalogService,
    AcademicReferencesService,
    ResourceCatalogService,
    ScheduleConfirmationService,
    AgendaService,
    CanvasService,
    CanvasTokenCryptoService,
    EvaluationPlanService,
    EvaluationQueryService,
    GoogleCalendarService,
    GoogleCalendarTokenCryptoService,
    LaboratoryAvailabilityService,
    SyncacademiaService,
    ActorContextGuard,
    PlatformDelegatedTokenVerifierService,
    ChatApiConfirmationVerifierAdapter,
    LocalConfirmationVerifierAdapter,
    ChatDocumentStorageAdapter,
    SyncacademiaConfirmationVerifierAdapter,
    LocalDocumentStorageAdapter,
    LocalActorContextAdapter,
    PlatformActorContextAdapter,
    LocalImportJobExecutorAdapter,
    CanvasHttpClientAdapter,
    GoogleCalendarHttpClientAdapter,
    AcademicEventDispatcherService,
    PrismaAcademicEventOutboxRepository,
    PrismaAcademicReferenceRepository,
    PrismaAcademicLoadRepository,
    PrismaAcademicResourceRepository,
    PrismaAgendaRepository,
    PrismaCanvasRepository,
    PrismaEvaluationPlanRepository,
    PrismaEvaluationQueryRepository,
    PrismaGoogleCalendarRepository,
    PrismaLaboratoryAvailabilityRepository,
    PrismaAcademicCatalogRepository,
    PrismaResourceCatalogRepository,
    PrismaScheduleImportRepository,
    {
      provide: ACADEMIC_EVENT_OUTBOX_PORT,
      useExisting: PrismaAcademicEventOutboxRepository,
    },
    {
      provide: ACADEMIC_EVENT_TRANSPORT_PORT,
      useFactory: createAcademicEventTransport,
    },
    {
      provide: ACADEMIC_LOAD_REPOSITORY_PORT,
      useExisting: PrismaAcademicLoadRepository,
    },
    {
      provide: AGENDA_REPOSITORY_PORT,
      useExisting: PrismaAgendaRepository,
    },
    {
      provide: CANVAS_CLIENT_PORT,
      useExisting: CanvasHttpClientAdapter,
    },
    {
      provide: CANVAS_REPOSITORY_PORT,
      useExisting: PrismaCanvasRepository,
    },
    {
      provide: EVALUATION_PLAN_REPOSITORY_PORT,
      useExisting: PrismaEvaluationPlanRepository,
    },
    {
      provide: EVALUATION_QUERY_REPOSITORY_PORT,
      useExisting: PrismaEvaluationQueryRepository,
    },
    {
      provide: GOOGLE_CALENDAR_CLIENT_PORT,
      useExisting: GoogleCalendarHttpClientAdapter,
    },
    {
      provide: GOOGLE_CALENDAR_REPOSITORY_PORT,
      useExisting: PrismaGoogleCalendarRepository,
    },
    {
      provide: LABORATORY_AVAILABILITY_REPOSITORY_PORT,
      useExisting: PrismaLaboratoryAvailabilityRepository,
    },
    {
      provide: DOCUMENT_STORAGE_PORT,
      useFactory: (
        tokenVerifier: PlatformDelegatedTokenVerifierService,
        chatStorage: ChatDocumentStorageAdapter,
        localStorage: LocalDocumentStorageAdapter,
      ): DocumentStoragePort =>
        tokenVerifier.isIntegratedMode() ? chatStorage : localStorage,
      inject: [
        PlatformDelegatedTokenVerifierService,
        ChatDocumentStorageAdapter,
        LocalDocumentStorageAdapter,
      ],
    },
    {
      provide: ACTOR_CONTEXT_PORT,
      useExisting: PlatformActorContextAdapter,
    },
    {
      provide: IMPORT_JOB_EXECUTOR_PORT,
      useExisting: LocalImportJobExecutorAdapter,
    },
    {
      provide: SCHEDULE_IMPORT_REPOSITORY_PORT,
      useExisting: PrismaScheduleImportRepository,
    },
    {
      provide: ACADEMIC_RESOURCE_REPOSITORY_PORT,
      useExisting: PrismaAcademicResourceRepository,
    },
    {
      provide: ACADEMIC_CATALOG_REPOSITORY_PORT,
      useExisting: PrismaAcademicCatalogRepository,
    },
    {
      provide: ACADEMIC_REFERENCE_REPOSITORY_PORT,
      useExisting: PrismaAcademicReferenceRepository,
    },
    {
      provide: CONFIRMATION_VERIFIER_PORT,
      useExisting: SyncacademiaConfirmationVerifierAdapter,
    },
    {
      provide: RESOURCE_CATALOG_REPOSITORY_PORT,
      useExisting: PrismaResourceCatalogRepository,
    },
  ],
  exports: [
    PdfValidationConfig,
    PdfValidationService,
    DigitalPdfExtractionService,
    ImportDraftService,
    ImportOperationRunnerService,
    AcademicResourcesService,
    AcademicCatalogService,
    AcademicReferencesService,
    ResourceCatalogService,
    ScheduleConfirmationService,
    AgendaService,
    CanvasService,
    EvaluationPlanService,
    EvaluationQueryService,
    GoogleCalendarService,
    SyncacademiaService,
    DOCUMENT_STORAGE_PORT,
    ACTOR_CONTEXT_PORT,
    IMPORT_JOB_EXECUTOR_PORT,
    SCHEDULE_IMPORT_REPOSITORY_PORT,
    ACADEMIC_REFERENCE_REPOSITORY_PORT,
    ACADEMIC_LOAD_REPOSITORY_PORT,
    AGENDA_REPOSITORY_PORT,
    CANVAS_CLIENT_PORT,
    CANVAS_REPOSITORY_PORT,
    EVALUATION_PLAN_REPOSITORY_PORT,
    EVALUATION_QUERY_REPOSITORY_PORT,
    GOOGLE_CALENDAR_CLIENT_PORT,
    GOOGLE_CALENDAR_REPOSITORY_PORT,
    ACADEMIC_RESOURCE_REPOSITORY_PORT,
    ACADEMIC_CATALOG_REPOSITORY_PORT,
    CONFIRMATION_VERIFIER_PORT,
    RESOURCE_CATALOG_REPOSITORY_PORT,
  ],
})
export class SyncacademiaModule {}
