import type { ResponseCompleteness } from '../../common/constants/http.constants.js';
import type {
  ConfirmedClassInput,
  ContractImportDraft,
} from '../domain/schedule-confirmation.policy.js';

/** Standard metadata block returned inside SyncAcademia envelopes. */
export interface ScheduleConfirmationMeta {
  requestId: string;
  generatedAt: string;
  completeness: ResponseCompleteness;
  warnings: string[];
  missingFields: string[];
}

/** Envelope returned by GET /api/v1/syncacademia/importaciones/{importId}. */
export interface ImportDraftEnvelope {
  data: ContractImportDraft;
  meta: ScheduleConfirmationMeta;
}

/** Confirmed academic load payload matching the OpenAPI AcademicLoad schema. */
export interface AcademicLoadData {
  loadId: string;
  periodId: string;
  version: number;
  confirmedAt: string;
}

/** Envelope returned by POST /api/v1/syncacademia/importaciones/{importId}/confirmacion. */
export interface AcademicLoadEnvelope {
  data: AcademicLoadData;
  meta: ScheduleConfirmationMeta;
}

/** Command payload accepted by ScheduleConfirmationService.confirmScheduleImport. */
export interface ConfirmScheduleCommand {
  expectedVersion: number;
  classes: ConfirmedClassInput[];
}

/** Request header context supplied to schedule confirmation. */
export interface ConfirmScheduleContext {
  requestId: string;
  idempotencyKey?: string;
  confirmationId?: string;
}
