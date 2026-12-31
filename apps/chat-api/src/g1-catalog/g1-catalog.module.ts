import { Module } from '@nestjs/common';
import { DelegatedIdentityService } from '../auth/application/delegated-identity.service.js';
import { G1CatalogExecutorService } from './application/g1-catalog-executor.service.js';
import { GoogleCalendarOAuthStateService } from './application/google-calendar-oauth-state.service.js';
import { G1HttpAdapter } from './infrastructure/g1-http.adapter.js';
import { GoogleCalendarCallbackController } from './presentation/google-calendar-callback.controller.js';
import { SyncacademiaAgendaController } from './presentation/syncacademia-agenda.controller.js';
import { SyncacademiaCanvasController } from './presentation/syncacademia-canvas.controller.js';
import { SyncacademiaCatalogController } from './presentation/syncacademia-catalog.controller.js';
import { SyncacademiaGoogleCalendarController } from './presentation/syncacademia-google-calendar.controller.js';
import { SyncacademiaResourcesController } from './presentation/syncacademia-resources.controller.js';

/**
 * NestJS module providing the closed Grupo 1 operations catalog and HTTP adapter.
 * Registers the stateless `DelegatedIdentityService` directly instead of importing `AuthModule`
 * to avoid a circular ESM/NestJS module dependency (`AuthModule -> ConversationsModule -> AgentModule -> G1CatalogModule -> AuthModule`)
 * without modifying `AuthModule` or `ConversationsModule`.
 */
@Module({
  controllers: [
    SyncacademiaAgendaController,
    SyncacademiaCanvasController,
    SyncacademiaGoogleCalendarController,
    GoogleCalendarCallbackController,
    SyncacademiaResourcesController,
    SyncacademiaCatalogController,
  ],
  providers: [
    DelegatedIdentityService,
    G1HttpAdapter,
    G1CatalogExecutorService,
    GoogleCalendarOAuthStateService,
  ],
  exports: [G1HttpAdapter, G1CatalogExecutorService],
})
export class G1CatalogModule {}
