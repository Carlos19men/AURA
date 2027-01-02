import type { ResponseCompleteness } from '../../common/constants/http.constants.js';
import type {
  ResourceValidationScope,
  ScheduleClassModality,
} from './syncacademia.enums.js';

/** Persisted academic period bounds needed to clip agenda class occurrences. */
export interface PersistedAgendaPeriod {
  id: string;
  externalId: string;
  startsAt: Date;
  endsAt: Date;
}

/** Persisted weekly class entry belonging to a confirmed active AcademicLoad. */
export interface PersistedAgendaClass {
  id: string;
  subjectId: string;
  courseOfferingId: string | null;
  title: string;
  dayOfWeek: number;
  startLocalTime: string;
  endLocalTime: string;
  timeZone: string;
  startsOn: Date;
  endsOn: Date;
  room: string | null;
  teacher: string | null;
  modality: ScheduleClassModality;
}

/** Persisted active AcademicLoad snapshot with source metadata and weekly classes. */
export interface PersistedActiveAcademicLoad {
  loadId: string;
  version: number;
  confirmedAt: Date;
  sourceId: string;
  sourceDocumentId: string | null;
  classes: readonly PersistedAgendaClass[];
}

/** Source traceability metadata matching the OpenAPI Source schema. */
export interface AgendaSource {
  sourceId: string;
  title: string;
  documentId: string | null;
  version: number;
  reviewedAt: string;
  validFrom: string;
  validUntil: string | null;
  validationScope: ResourceValidationScope;
}

/** Concrete class occurrence matching the OpenAPI ClassOccurrence schema. */
export interface AgendaClassOccurrence {
  classId: string;
  subjectId: string;
  courseOfferingId: string | null;
  title: string;
  startAt: string;
  endAt: string;
  room: string | null;
  teacher: string | null;
  modality: ScheduleClassModality;
  source: AgendaSource;
}

/** Evaluation entry matching the OpenAPI Evaluation schema. */
export interface AgendaEvaluation {
  evaluationId: string;
  subjectId: string;
  courseOfferingId: string;
  periodId: string;
  title: string;
  dueAt: string;
  kind: string;
  weightPercent: number | null;
  state: 'scheduled' | 'cancelled';
  version: number;
  source: AgendaSource;
}

/** Persisted AcademicDateReference row overlapping the agenda interval. */
export interface PersistedAcademicDateReference {
  externalId: string;
  title: string;
  startAt: Date;
  endAt: Date;
  campus: string;
  nonTeaching: boolean;
  sourceExternalId: string;
  sourceTitle: string;
  sourceDocumentId: string | null;
  sourceVersion: number;
  validationScope: string;
  reviewedAt: Date;
  validFrom: Date;
  validUntil: Date | null;
}

/** Academic date entry matching the OpenAPI AcademicDate schema. */
export interface AgendaAcademicDate {
  academicDateId: string;
  title: string;
  startAt: string;
  endAt: string;
  campus: string;
  nonTeaching: boolean;
  source: AgendaSource;
}

/** Free time window in America/Caracas not occupied by class occurrences. */
export interface AgendaFreeWindow {
  date: string;
  start: string;
  end: string;
}

/** Agenda payload matching the OpenAPI Agenda schema. */
export interface AgendaData {
  periodId: string;
  classes: AgendaClassOccurrence[];
  evaluations: AgendaEvaluation[];
  academicDates: AgendaAcademicDate[];
  freeWindows: AgendaFreeWindow[];
}

/** Standard `{ data, meta }` envelope returned by GET /api/v1/syncacademia/agenda. */
export interface AgendaResponse {
  data: AgendaData;
  meta: {
    requestId: string;
    generatedAt: string;
    completeness: ResponseCompleteness;
    warnings: string[];
    missingFields: string[];
  };
}

/** Validated half-open `[from, to)` interval with epoch millisecond bounds. */
export interface ValidatedAgendaInterval {
  fromDate: Date;
  toDate: Date;
  fromMs: number;
  toMs: number;
}
