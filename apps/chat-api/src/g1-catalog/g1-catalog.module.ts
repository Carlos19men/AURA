import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { EnvKey } from '../common/constants/app.constants.js';
import { DelegatedIdentityService } from '../auth/application/delegated-identity.service.js';
import { ConfirmationsModule } from '../confirmations/confirmations.module.js';
import { DocumentsModule } from '../documents/documents.module.js';
import { ProvidersModule } from '../providers/providers.module.js';
import { EvaluationPlanExtractionService } from './application/evaluation-plan-extraction.service.js';
import { G1CatalogExecutorService } from './application/g1-catalog-executor.service.js';
import { GoogleCalendarOAuthStateService } from './application/google-calendar-oauth-state.service.js';
import { ScheduleImportService } from './application/schedule-import.service.js';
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
import { RECORDING_JOB_QUEUE, type RecordingJobQueue } from './domain/recording-job-queue.port.js';
import { BullRecordingJobQueue } from './infrastructure/bull-recording-job-queue.js';
import { MemoryRecordingJobQueue } from './infrastructure/memory-recording-job-queue.js';
import { NotionConnectionService } from './application/notion-connection.service.js';
import { SyncacademiaReferencesController } from './presentation/syncacademia-references.controller.js';
import { SyncacademiaScheduleController } from './presentation/syncacademia-schedule.controller.js';
import { NotionConnectionController } from './presentation/notion-connection.controller.js';
import { StudyGuidesController } from './presentation/study-guides.controller.js';
import { SyncnotesLinksController } from './presentation/syncnotes-links.controller.js';
import { SyncnotesMaterialsController } from './presentation/syncnotes-materials.controller.js';
import { SyncnotesRecordingsController } from './presentation/syncnotes-recordings.controller.js';

/**
 * Selects BullMQ when REDIS_URL is set, otherwise the in-memory queue.
 */
export function createRecordingJobQueue(configService: ConfigService): RecordingJobQueue {
  const redisUrl = configService.get<string>(EnvKey.REDIS_URL)?.trim();
  if (redisUrl && redisUrl.length > 0) {
    return new BullRecordingJobQueue(redisUrl);
  }
  return new MemoryRecordingJobQueue();
}

/**
 * NestJS module providing the closed Grupo 1 operations catalog and HTTP adapter.
 * Registers the stateless `DelegatedIdentityService` directly instead of importing `AuthModule`
 * to avoid a circular ESM/NestJS module dependency (`AuthModule -> ConversationsModule -> AgentModule -> G1CatalogModule -> AuthModule`)
 * without modifying `AuthModule` or `ConversationsModule`.
 */
@Module({
  imports: [ConfirmationsModule, DocumentsModule, ProvidersModule],
  controllers: [
    SyncacademiaAgendaController,
    SyncacademiaCanvasController,
    SyncacademiaCatalogController,
    SyncacademiaEvaluationPlansController,
    SyncacademiaGoogleCalendarController,
    GoogleCalendarCallbackController,
    SyncacademiaLaboratoryAvailabilityController,
    SyncacademiaReferencesController,
    SyncacademiaResourcesController,
    SyncacademiaScheduleController,
    NotionConnectionController,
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
    NotionConnectionService,
    ScheduleImportService,
    StudyGuidesService,
    SyncnotesLinksService,
    {
      provide: RECORDING_JOB_QUEUE,
      useFactory: createRecordingJobQueue,
      inject: [ConfigService],
    },
    SyncnotesRecordingsService,
  ],
  exports: [G1HttpAdapter, G1CatalogExecutorService],
})
export class G1CatalogModule {}
