import { Module } from '@nestjs/common';
import { DelegatedIdentityService } from '../auth/application/delegated-identity.service.js';
import { DocumentsModule } from '../documents/documents.module.js';
import { ProvidersModule } from '../providers/providers.module.js';
import { EvaluationPlanExtractionService } from './application/evaluation-plan-extraction.service.js';
import { G1CatalogExecutorService } from './application/g1-catalog-executor.service.js';
import { GoogleCalendarOAuthStateService } from './application/google-calendar-oauth-state.service.js';
import { G1HttpAdapter } from './infrastructure/g1-http.adapter.js';
import { GoogleCalendarCallbackController } from './presentation/google-calendar-callback.controller.js';
import { SyncacademiaAgendaController } from './presentation/syncacademia-agenda.controller.js';
import { SyncacademiaCanvasController } from './presentation/syncacademia-canvas.controller.js';
import { SyncacademiaCatalogController } from './presentation/syncacademia-catalog.controller.js';
import { SyncacademiaEvaluationPlansController } from './presentation/syncacademia-evaluation-plans.controller.js';
import { SyncacademiaGoogleCalendarController } from './presentation/syncacademia-google-calendar.controller.js';
import { SyncacademiaLaboratoryAvailabilityController } from './presentation/syncacademia-laboratory-availability.controller.js';
import { SyncacademiaResourcesController } from './presentation/syncacademia-resources.controller.js';
import { SyncnotesLinksService } from './application/syncnotes-links.service.js';
import { SyncnotesRecordingsService } from './application/syncnotes-recordings.service.js';
import { StudyGuidesService } from './application/study-guides.service.js';
import { GeminiFilesClient } from './infrastructure/gemini-files.client.js';
import { StudyGuidesController } from './presentation/study-guides.controller.js';
import { SyncnotesLinksController } from './presentation/syncnotes-links.controller.js';
import { SyncnotesMaterialsController } from './presentation/syncnotes-materials.controller.js';
import { SyncnotesRecordingsController } from './presentation/syncnotes-recordings.controller.js';

/**
 * NestJS module providing the closed Grupo 1 operations catalog and HTTP adapter.
 * Registers the stateless `DelegatedIdentityService` directly instead of importing `AuthModule`
 * to avoid a circular ESM/NestJS module dependency (`AuthModule -> ConversationsModule -> AgentModule -> G1CatalogModule -> AuthModule`)
 * without modifying `AuthModule` or `ConversationsModule`.
 */
@Module({
  imports: [DocumentsModule, ProvidersModule],
  controllers: [
    SyncacademiaAgendaController,
    SyncacademiaCanvasController,
    SyncacademiaCatalogController,
    SyncacademiaEvaluationPlansController,
    SyncacademiaGoogleCalendarController,
    GoogleCalendarCallbackController,
    SyncacademiaLaboratoryAvailabilityController,
    SyncacademiaResourcesController,
    StudyGuidesController,
    SyncnotesLinksController,
    SyncnotesMaterialsController,
    SyncnotesRecordingsController,
  ],
  providers: [
    DelegatedIdentityService,
    EvaluationPlanExtractionService,
    G1HttpAdapter,
    G1CatalogExecutorService,
    GeminiFilesClient,
    GoogleCalendarOAuthStateService,
    StudyGuidesService,
    SyncnotesLinksService,
    SyncnotesRecordingsService,
  ],
  exports: [G1HttpAdapter, G1CatalogExecutorService],
})
export class G1CatalogModule {}
