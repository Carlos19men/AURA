/** Message author roles returned by chat-api. */
export const ChatMessageRole = {
  USER: 'USER',
  ASSISTANT: 'ASSISTANT',
  SYSTEM: 'SYSTEM',
  TOOL: 'TOOL',
} as const;

export type ChatMessageRole = (typeof ChatMessageRole)[keyof typeof ChatMessageRole];

/** Answer status values emitted by SyncNotes consultations. */
export const NotesAnswerStatus = {
  ANSWERED: 'answered',
  INSUFFICIENT_EVIDENCE: 'insufficient_evidence',
} as const;

export type NotesAnswerStatus = (typeof NotesAnswerStatus)[keyof typeof NotesAnswerStatus];

/** Maximum trimmed character length allowed for a SyncNotes consultation question. */
export const CONSULT_QUESTION_MAX_LENGTH = 2_000;

/** Sanitized citation attached to an assistant message returned by SyncNotes. */
export interface MessageCitation {
  materialId: string;
  fragmentId?: string;
  blockId?: string;
  versionId?: string;
  versionNumber?: number;
  title: string;
  subjectId?: string;
  periodId?: string;
  locator?: string;
  excerpt?: string;
  documentId?: string | null;
  contributorName?: string | null;
  url?: string;
}

/** Classmate granted VIEWER access to a study material. */
export interface MaterialShareItem {
  granteeId: string;
  granteeName: string | null;
  grantedAt: string;
}

/** Response envelope returned by GET /g1/syncnotes/materials/:materialId/shares. */
export interface MaterialShareListResponse {
  data: {
    items: MaterialShareItem[];
  };
}

/** Summary representation of an owned or shared SyncNotes study material. */
export interface SyncnotesMaterialItem {
  materialId: string;
  title: string;
  contributorName?: string | null;
  ownedByMe?: boolean;
  version?: number | null;
}

/** Response envelope returned by GET /g1/syncnotes/materials. */
export interface SyncnotesMaterialListResponse {
  items: SyncnotesMaterialItem[];
}

/** Source material attributed inside a generated study guide. */
export interface StudyGuideSource {
  materialId: string;
  title: string;
  contributorName: string | null;
}

/** Request payload for POST /g1/syncnotes/study-guides. */
export interface GenerateStudyGuideInput {
  materialIds: string[];
  title?: string;
}

/** Response returned by POST /g1/syncnotes/study-guides. */
export interface GenerateStudyGuideResponse {
  documentId: string;
  fileName: string;
  markdown: string;
  truncated: boolean;
  sources: StudyGuideSource[];
}

/** Study guide saved privately, listed by GET /g1/syncnotes/study-guides. */
export interface SavedStudyGuide {
  documentId: string;
  fileName: string;
  createdAt: string;
}

/** Request payload for POST /g1/syncnotes/study-guides/publish-notion. */
export interface PublishStudyGuideNotionInput {
  documentId: string;
  parentPageUrl: string;
  notionToken: string;
}

/** Response returned by POST /g1/syncnotes/study-guides/publish-notion. */
export interface PublishStudyGuideNotionResponse {
  pageUrl: string;
}

/** Summary representation of a private conversation. */
export interface ConversationSummary {
  id: string;
  ownerId: string;
  title: string | null;
  createdAt: string;
  updatedAt: string;
}

/** Persisted message ordered inside a conversation. */
export interface ConversationMessage {
  id: string;
  conversationId: string;
  role: ChatMessageRole;
  content: string;
  sequence: number;
  answerStatus?: string | null;
  citations?: MessageCitation[] | null;
  limitations?: string[] | null;
  createdAt: string;
}

/** Conversation detail including its messages ordered by sequence ascending. */
export interface ConversationDetail extends ConversationSummary {
  messages: ConversationMessage[];
}

/** Lifecycle statuses persisted for an agent execution run. */
export const AgentRunStatus = {
  QUEUED: 'QUEUED',
  RUNNING: 'RUNNING',
  SUCCEEDED: 'SUCCEEDED',
  FAILED: 'FAILED',
  CANCELLED: 'CANCELLED',
} as const;

export type AgentRunStatus = (typeof AgentRunStatus)[keyof typeof AgentRunStatus];

/** Persisted agent execution run returned by chat-api. */
export interface AgentRun {
  id: string;
  conversationId: string;
  status: AgentRunStatus;
  startedAt: string | null;
  finishedAt: string | null;
  errorCode: string | null;
  createdAt: string;
}

/** Envelope returned by POST /conversations/:conversationId/messages. */
export interface SendMessageResponse {
  userMessage: ConversationMessage;
  assistantMessage: ConversationMessage;
  agentRun: AgentRun;
}

/** Live progress reported while the assistant prepares an answer. */
export type MessageProgressEvent =
  | { type: 'thinking' }
  | { type: 'tool'; name: string; status: 'running' | 'succeeded' | 'failed' }
  | { type: 'delta'; text: string };

/** Any event of the live response of POST /conversations/:conversationId/messages. */
export type MessageStreamEvent =
  | MessageProgressEvent
  | { type: 'done'; result: SendMessageResponse }
  | { type: 'error'; status: number; code: string; message: string };

/** Request payload accepted by POST /conversations/:conversationId/g1/syncnotes/consultations. */
export interface ConsultNotesInput {
  question: string;
  subjectId?: string;
  periodId?: string;
  materialId?: string;
  nrc?: string;
  teacherName?: string;
  termCut?: number;
  topic?: string;
  createdFrom?: string;
  createdTo?: string;
  maxCitations?: number;
}

/** Envelope returned by POST /conversations/:conversationId/g1/syncnotes/consultations. */
export interface ConsultNotesResponse {
  userMessage: ConversationMessage;
  assistantMessage: ConversationMessage;
}

/** Machine-readable LLM and agent error codes returned by chat-api. */
export const LlmErrorCode = {
  LLM_NOT_CONFIGURED: 'LLM_NOT_CONFIGURED',
  LLM_QUOTA_EXCEEDED: 'LLM_QUOTA_EXCEEDED',
  LLM_TIMEOUT: 'LLM_TIMEOUT',
  LLM_PROVIDER_AUTH_ERROR: 'LLM_PROVIDER_AUTH_ERROR',
  LLM_PROVIDER_UNAVAILABLE: 'LLM_PROVIDER_UNAVAILABLE',
  LLM_EMPTY_RESPONSE: 'LLM_EMPTY_RESPONSE',
  AGENT_MAX_STEPS_EXCEEDED: 'AGENT_MAX_STEPS_EXCEEDED',
  AGENT_EXECUTION_FAILED: 'AGENT_EXECUTION_FAILED',
} as const;

export type LlmErrorCode = (typeof LlmErrorCode)[keyof typeof LlmErrorCode];

/** Machine-readable Grupo 1 catalog and delegated auth error codes returned by chat-api. */
export const G1ErrorCode = {
  G1_OPERATION_NOT_ALLOWED: 'G1_OPERATION_NOT_ALLOWED',
  G1_OPERATION_FORBIDDEN_FOR_CALLER: 'G1_OPERATION_FORBIDDEN_FOR_CALLER',
  G1_OPERATION_NOT_ENABLED: 'G1_OPERATION_NOT_ENABLED',
  G1_INVALID_INPUT: 'G1_INVALID_INPUT',
  G1_INVALID_OUTPUT: 'G1_INVALID_OUTPUT',
  G1_DESTINATION_NOT_CONFIGURED: 'G1_DESTINATION_NOT_CONFIGURED',
  G1_UPSTREAM_TIMEOUT: 'G1_UPSTREAM_TIMEOUT',
  G1_UPSTREAM_UNAVAILABLE: 'G1_UPSTREAM_UNAVAILABLE',
  G1_UPSTREAM_ERROR: 'G1_UPSTREAM_ERROR',
  DELEGATED_AUTH_NOT_CONFIGURED: 'DELEGATED_AUTH_NOT_CONFIGURED',
  DELEGATED_SCOPE_FORBIDDEN: 'DELEGATED_SCOPE_FORBIDDEN',
} as const;

export type G1ErrorCode = (typeof G1ErrorCode)[keyof typeof G1ErrorCode];

/** Allowed platform purposes accepted by POST /documents. */
export const DocumentPurpose = {
  STUDY: 'study',
  ACADEMIC_SCHEDULE_IMPORT: 'academic_schedule_import',
  PRIVATE_STUDY: 'private_study',
  ACADEMIC_NOTES: 'academic_notes',
  COURSE_MATERIAL: 'course_material',
} as const;

export type DocumentPurpose = (typeof DocumentPurpose)[keyof typeof DocumentPurpose];

/** Machine-readable private document error codes returned by chat-api. */
export const DocumentErrorCode = {
  DOCUMENT_REQUIRED: 'DOCUMENT_REQUIRED',
  DOCUMENT_EMPTY: 'DOCUMENT_EMPTY',
  DOCUMENT_INVALID_ID: 'DOCUMENT_INVALID_ID',
  DOCUMENT_INVALID_FILENAME: 'DOCUMENT_INVALID_FILENAME',
  DOCUMENT_INVALID_PURPOSE: 'DOCUMENT_INVALID_PURPOSE',
  DOCUMENT_VALIDATION_ERROR: 'DOCUMENT_VALIDATION_ERROR',
  DOCUMENT_TOO_LARGE: 'DOCUMENT_TOO_LARGE',
  DOCUMENT_UNSUPPORTED_MEDIA_TYPE: 'DOCUMENT_UNSUPPORTED_MEDIA_TYPE',
  DOCUMENT_SIGNATURE_MISMATCH: 'DOCUMENT_SIGNATURE_MISMATCH',
  DOCUMENT_NOT_FOUND: 'DOCUMENT_NOT_FOUND',
  DOCUMENT_EXPIRED: 'DOCUMENT_EXPIRED',
  DOCUMENT_STORAGE_ERROR: 'DOCUMENT_STORAGE_ERROR',
} as const;

export type DocumentErrorCode = (typeof DocumentErrorCode)[keyof typeof DocumentErrorCode];

/** Lifecycle status exposed for owned private documents. */
export const DocumentStatus = {
  AVAILABLE: 'available',
} as const;

export type DocumentStatus = (typeof DocumentStatus)[keyof typeof DocumentStatus];

/** Sanitized private document metadata returned by chat-api (never contains storageKey or public URLs). */
export interface StoredDocument {
  documentId: string;
  fileName: string;
  mediaType: string;
  extension: string;
  sizeBytes: number;
  checksumSha256: string;
  purpose: DocumentPurpose;
  createdAt: string;
  expiresAt: string;
}

/** Private document item returned in cursor-paginated list responses. */
export interface DocumentListItem extends StoredDocument {
  status: DocumentStatus;
}

/** Cursor-paginated response returned by GET /documents. */
export interface DocumentListResponse {
  items: DocumentListItem[];
  nextCursor: string | null;
}

/** Optional query parameters accepted by GET /documents. */
export interface ListDocumentsInput {
  limit?: number;
  cursor?: string;
}

/** Normalized asynchronous status values for SyncNotes material imports. */
export const NotesImportStatus = {
  QUEUED: 'queued',
  PROCESSING: 'processing',
  SUCCEEDED: 'succeeded',
  FAILED: 'failed',
} as const;

export type NotesImportStatus = (typeof NotesImportStatus)[keyof typeof NotesImportStatus];

/** Allowed purposes accepted by SyncNotes material import endpoints. */
export const NOTES_IMPORT_PURPOSES = [
  DocumentPurpose.STUDY,
  DocumentPurpose.PRIVATE_STUDY,
  DocumentPurpose.ACADEMIC_NOTES,
  DocumentPurpose.COURSE_MATERIAL,
] as const;

export type NotesImportPurpose = (typeof NOTES_IMPORT_PURPOSES)[number];

/** Request payload accepted by POST /conversations/:conversationId/g1/syncnotes/imports. */
export interface NotesImportInput {
  documentId: string;
  subjectId: string;
  periodId: string;
  purpose?: NotesImportPurpose;
  nrc?: string;
  teacherName?: string;
  termCut?: number;
  topic?: string;
}

/** Option item used to populate subject and period dropdowns without manual ID entry. */
export interface AcademicOptionItem {
  id: string;
  label: string;
}

/** Subject option, which only exists inside one academic period. */
export interface SubjectOptionItem extends AcademicOptionItem {
  periodId: string;
}

/** Available subjects and periods for registering a SyncNotes import. */
export interface NotesImportOptionsResponse {
  subjects: SubjectOptionItem[];
  periods: AcademicOptionItem[];
}

/** Public import reference returned by SyncNotes import and status endpoints. */
export interface ImportReference {
  importId: string;
  documentId: string;
  documentName: string;
  operationId: string;
  statusUrl: string;
  materialId: string | null;
  status: NotesImportStatus;
  errorCode: string | null;
  errorMessage: string | null;
  expiresAt: string | null;
  createdAt: string;
  updatedAt: string;
}

/** Institutional academic resource kinds exposed by SyncAcademia. */
export const AcademicResourceKind = {
  LABORATORY: 'laboratory',
  LIBRARY: 'library',
  STUDY_ROOM: 'study_room',
} as const;

export type AcademicResourceKind = (typeof AcademicResourceKind)[keyof typeof AcademicResourceKind];

/** Source validation scopes returned by SyncAcademia resources. */
export const ResourceValidationScope = {
  PROJECT_REVIEW: 'project_review',
  INSTITUTIONAL_DOCUMENT: 'institutional_document',
} as const;

export type ResourceValidationScope =
  (typeof ResourceValidationScope)[keyof typeof ResourceValidationScope];

/** Ordinary weekly availability window in America/Caracas local time. */
export interface ResourceWeeklyWindow {
  dayOfWeek: number;
  startLocalTime: string;
  endLocalTime: string;
  timeZone: 'America/Caracas';
}

/** Known extraordinary exception affecting an institutional resource. */
export interface ResourceKnownException {
  startAt: string;
  endAt: string;
  reason: string;
}

/** Source traceability metadata for an institutional academic resource. */
export interface ResourceSource {
  sourceId: string;
  title: string;
  documentId: string | null;
  version: number;
  reviewedAt: string;
  validFrom: string;
  validUntil: string | null;
  validationScope: ResourceValidationScope;
}

/** Guidance-only institutional academic resource returned by chat-api / SyncAcademia. */
export interface ResourceItem {
  resourceId: string;
  kind: AcademicResourceKind;
  name: string;
  campus: string;
  location: string;
  capacity?: number;
  capabilities: string[];
  weeklyWindows: ResourceWeeklyWindow[];
  conditions: string[];
  requiresOnSiteConfirmation: true;
  knownExceptions: ResourceKnownException[];
  source: ResourceSource;
}

/** Kinds of institutional reference an administrator maintains. */
export type AcademicReferenceKind = 'resource' | 'evaluation' | 'academic_date';

/** Body of PUT /g1/syncacademia/references/:referenceId. */
export interface AcademicReferenceInput {
  expectedVersion: number;
  kind: AcademicReferenceKind;
  record: Record<string, unknown>;
}

/** Optional query filters accepted by GET /g1/syncacademia/resources. */
export interface ResourceQueryInput {
  kind?: AcademicResourceKind;
  campus?: string;
  capability?: string;
  limit?: number;
  cursor?: string;
}

/** Metadata envelope returned alongside SyncAcademia resource listings. */
export interface ResourceQueryMeta {
  requestId: string;
  generatedAt: string;
  completeness: 'complete' | 'partial';
  warnings: string[];
  missingFields: string[];
}

/** Paginated `{ data, meta }` envelope returned by GET /g1/syncacademia/resources. */
export interface ResourceQueryResponse {
  data: {
    items: ResourceItem[];
    page: {
      nextCursor: string | null;
    };
  };
  meta: ResourceQueryMeta;
}

/** Delivery modality values for confirmed academic classes. */
export const ClassModality = {
  IN_PERSON: 'in_person',
  ONLINE: 'online',
  HYBRID: 'hybrid',
  UNKNOWN: 'unknown',
} as const;

export type ClassModality = (typeof ClassModality)[keyof typeof ClassModality];

/** Confirmed class occurrence returned by GET /g1/syncacademia/agenda. */
export interface AgendaClassOccurrence {
  classId: string;
  subjectId: string;
  courseOfferingId: string | null;
  title: string;
  startAt: string;
  endAt: string;
  room: string | null;
  teacher: string | null;
  modality: ClassModality;
  source: ResourceSource;
}

/** Query parameters accepted by GET /g1/syncacademia/agenda. */
export interface AgendaQueryInput {
  periodId: string;
  from: string;
  to: string;
}

/** Canvas connection status values returned by SyncAcademia. */
export const CanvasConnectionStatus = {
  UNAVAILABLE: 'unavailable',
  DISCONNECTED: 'disconnected',
  CONNECTED: 'connected',
} as const;

export type CanvasConnectionStatus =
  (typeof CanvasConnectionStatus)[keyof typeof CanvasConnectionStatus];

/** Public status payload returned by GET /integrations/canvas/status. */
export interface CanvasStatusData {
  status: CanvasConnectionStatus;
  canvasUserId: string | null;
  canvasUserName: string | null;
  lastSyncedAt: string | null;
  lastSyncError: string | null;
}

/** Public result payload returned by POST /integrations/canvas/sync. */
export interface CanvasSyncResultData {
  status: CanvasConnectionStatus;
  syncedCourses: number;
  upsertedAssignments: number;
  removedAssignments: number;
  syncedAt: string;
}

/** Standard `{ data, meta }` envelope for Canvas endpoints. */
export interface CanvasEnvelope<T> {
  data: T;
  meta: {
    requestId: string;
    generatedAt: string;
  };
}

/** Google Calendar connection status values returned by chat-api. */
export const GoogleCalendarConnectionStatus = {
  UNAVAILABLE: 'unavailable',
  DISCONNECTED: 'disconnected',
  CONNECTED: 'connected',
  RECONNECT_REQUIRED: 'needs_reconnection',
} as const;

export type GoogleCalendarConnectionStatus =
  (typeof GoogleCalendarConnectionStatus)[keyof typeof GoogleCalendarConnectionStatus];

/** Public status payload returned by GET /integrations/google-calendar/status. */
export interface GoogleCalendarStatusData {
  status: GoogleCalendarConnectionStatus;
  calendarId: string | null;
  needsReconnection: boolean;
  lastSyncedAt: string | null;
  lastSyncError: string | null;
}

/** Public result payload returned by POST /integrations/google-calendar/sync. */
export interface GoogleCalendarSyncResultData {
  status: GoogleCalendarConnectionStatus;
  calendarId: string;
  upsertedEvents: number;
  deletedEvents: number;
  recreatedCalendar: boolean;
  syncedAt: string;
}

/** Standard `{ data, meta }` envelope for Google Calendar endpoints. */
export interface GoogleCalendarEnvelope<T> {
  data: T;
  meta: {
    requestId: string;
    generatedAt: string;
  };
}

/** Evaluation or Canvas assignment occurrence returned by GET /g1/syncacademia/agenda. */
export interface AgendaEvaluationItem {
  evaluationId?: string;
  title?: string;
  subjectId?: string;
  courseName?: string;
  dueAt?: string;
  kind?: string;
  pointsPossible?: number | null;
  htmlUrl?: string | null;
  source?: Partial<ResourceSource>;
}

/** Free time window in America/Caracas local time returned by GET /g1/syncacademia/agenda. */
export interface AgendaFreeWindow {
  date: string;
  start: string;
  end: string;
}

/** Institutional academic date returned by GET /g1/syncacademia/agenda. */
export interface AgendaAcademicDate {
  academicDateId: string;
  title: string;
  startAt: string;
  endAt: string;
  campus: string | null;
  nonTeaching: boolean;
}

/** `{ data, meta }` envelope returned by GET /g1/syncacademia/agenda. */
export interface AgendaQueryResponse {
  data: {
    periodId: string;
    classes: AgendaClassOccurrence[];
    evaluations: AgendaEvaluationItem[];
    academicDates: AgendaAcademicDate[];
    freeWindows?: AgendaFreeWindow[];
  };
  meta: ResourceQueryMeta;
}

/** Evaluation plan issue codes emitted during PDF extraction. */
export const EvaluationPlanIssueCode = {
  MISSING_DATE: 'MISSING_DATE',
  DATE_OUT_OF_RANGE: 'DATE_OUT_OF_RANGE',
  WEIGHT_TOTAL_NOT_100: 'WEIGHT_TOTAL_NOT_100',
  NO_EVALUATIONS_FOUND: 'NO_EVALUATIONS_FOUND',
} as const;

export type EvaluationPlanIssueCode =
  (typeof EvaluationPlanIssueCode)[keyof typeof EvaluationPlanIssueCode];

/** Draft evaluation row returned by POST /g1/syncacademia/evaluation-plans/extract. */
export interface ExtractedEvaluationItem {
  title: string;
  date: string | null;
  time: string | null;
  weight: number | null;
  issues: string[];
}

/** Extraction result payload returned by POST /g1/syncacademia/evaluation-plans/extract. */
export interface ExtractedEvaluationPlan {
  documentId: string;
  courseName: string;
  evaluations: ExtractedEvaluationItem[];
  issues: string[];
}

/** Confirmed evaluation item input accepted by POST /g1/syncacademia/evaluation-plans. */
export interface EvaluationPlanItemInput {
  title: string;
  date: string;
  time: string | null;
  weight: number | null;
}

/** Request payload accepted by POST /g1/syncacademia/evaluation-plans. */
export interface SaveEvaluationPlanInput {
  documentId: string;
  courseName: string;
  evaluations: EvaluationPlanItemInput[];
}

/** Persisted evaluation item belonging to a confirmed plan. */
export interface EvaluationPlanItem {
  evaluationId: string;
  title: string;
  date: string;
  time: string | null;
  weight: number | null;
}

/** Persisted confirmed evaluation plan. */
export interface EvaluationPlan {
  planId: string;
  documentId: string;
  courseName: string;
  confirmedAt: string;
  evaluations: EvaluationPlanItem[];
}

/** Standard `{ data, meta }` envelope for evaluation plan endpoints. */
export interface EvaluationPlanEnvelope<T> {
  data: T;
  meta: Record<string, unknown>;
}

/** List payload returned by GET /g1/syncacademia/evaluation-plans. */
export interface EvaluationPlanListData {
  items: EvaluationPlan[];
}

/** Delete payload returned by DELETE /g1/syncacademia/evaluation-plans/:planId. */
export interface DeleteEvaluationPlanData {
  planId: string;
  deleted: boolean;
}

/** Public session summary returned by GET /auth/session. */
export interface SessionSummary {
  userId: string;
  role?: 'USER' | 'ADMIN';
  email: string;
  displayName: string | null;
}

/** Result summary returned by POST /g1/syncacademia/laboratory-availability. */
export interface LaboratoryAvailabilityUploadResponse {
  data: {
    processedRows: number;
    updatedLaboratories: number;
    freeWindowsCount: number;
    exceptionsCount: number;
    laboratories: Array<{
      name: string;
      campus: string;
      freeWindowCount: number;
      exceptionCount: number;
    }>;
  };
  meta: Record<string, unknown>;
}

/** Standardized error payload returned by chat-api. */
export interface ApiErrorPayload {
  code?: string;
  message?: string;
  details?: Record<string, unknown>;
}

/** Tracked schedule import reference stored by chat-api for reload recovery. */
export interface ScheduleImportSummary {
  operationId: string;
  documentId: string;
  documentName: string;
  status: string;
  statusUrl: string;
  errorCode: string | null;
  errorMessage: string | null;
  createdAt: string;
  updatedAt: string;
  periodId?: string;
}

/** Editable class row inside an extracted schedule draft. */
export interface ScheduleDraftClass {
  subjectId: string | null;
  courseOfferingId: string | null;
  title: string;
  dayOfWeek: number | null;
  startLocalTime: string | null;
  endLocalTime: string | null;
  timeZone: string;
  startsOn: string | null;
  endsOn: string | null;
  room: string | null;
  teacher: string | null;
  modality: ClassModality;
}

/** Extraction issue pointing to a missing or doubtful schedule draft field. */
export interface ScheduleDraftIssue {
  path: string;
  message: string;
}

/** Editable schedule draft returned by Grupo 1. */
export interface ScheduleDraft {
  importId: string;
  version: number;
  periodId: string;
  documentId: string;
  classes: ScheduleDraftClass[];
  issues: ScheduleDraftIssue[];
}

/** Operation status envelope returned when polling a schedule import. */
export interface ScheduleOperationStatusResponse {
  data: {
    operationId: string;
    status: 'queued' | 'processing' | 'needs_input' | 'succeeded' | 'failed';
    channel: string;
    progress: number;
    confirmed: boolean;
    resultRefs: Array<{ kind: string; id: string; version: number }>;
    errorCode: string | null;
    errorMessage: string | null;
  };
  meta: {
    requestId: string;
    generatedAt: string;
    completeness: string;
    warnings: string[];
    missingFields: string[];
  };
}

/** Schedule draft envelope returned when reading an import draft. */
export interface ScheduleDraftResponse {
  data: ScheduleDraft;
  meta: {
    requestId: string;
    generatedAt: string;
    completeness: string;
    warnings: string[];
    missingFields: string[];
  };
}

/** Confirmed class entry submitted to Grupo 1. */
export interface ConfirmedScheduleClassInput {
  subjectId: string;
  courseOfferingId: string | null;
  title: string;
  dayOfWeek: number;
  startLocalTime: string;
  endLocalTime: string;
  timeZone: string;
  startsOn: string;
  endsOn: string;
  room: string | null;
  teacher: string | null;
  modality: ClassModality;
}

/** Payload sent when explicitly confirming a reviewed schedule draft. */
export interface ConfirmScheduleImportInput {
  expectedVersion: number;
  classes: ConfirmedScheduleClassInput[];
}

/** Confirmed academic load envelope returned after confirming a schedule. */
export interface ConfirmedAcademicLoadResponse {
  data: {
    loadId: string;
    periodId: string;
    version: number;
    confirmedAt: string;
  };
  meta: {
    requestId: string;
    generatedAt: string;
    completeness: string;
    warnings: string[];
    missingFields: string[];
  };
}
