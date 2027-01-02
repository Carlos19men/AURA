import { API_BASE_PATH, REQUEST_TIMEOUT_MS } from '../constants/config';
import {
  AcademicResourceKind,
  ClassModality,
  DocumentStatus,
  G1ErrorCode,
  LlmErrorCode,
  NotesImportStatus,
  ResourceValidationScope,
} from './chat-api.types';
import type {
  AcademicReferenceInput,
  AcademicOptionItem,
  AgendaClassOccurrence,
  AgendaQueryInput,
  AgendaQueryResponse,
  ApiErrorPayload,
  CanvasEnvelope,
  CanvasStatusData,
  CanvasSyncResultData,
  GoogleCalendarEnvelope,
  GoogleCalendarStatusData,
  GoogleCalendarSyncResultData,
  ConsultNotesInput,
  ConsultNotesResponse,
  ConversationDetail,
  ConversationSummary,
  DeleteEvaluationPlanData,
  DocumentListItem,
  DocumentListResponse,
  DocumentPurpose,
  EvaluationPlan,
  EvaluationPlanEnvelope,
  EvaluationPlanListData,
  ExtractedEvaluationPlan,
  ImportReference,
  ListDocumentsInput,
  MaterialShareListResponse,
  SyncnotesMaterialListResponse,
  GenerateStudyGuideInput,
  GenerateStudyGuideResponse,
  PublishStudyGuideNotionInput,
  PublishStudyGuideNotionResponse,
  ConfirmedAcademicLoadResponse,
  ConfirmScheduleImportInput,
  ScheduleDraftResponse,
  ScheduleImportSummary,
  ScheduleOperationStatusResponse,
  MessageProgressEvent,
  MessageStreamEvent,
  NotesImportInput,
  NotesImportOptionsResponse,
  ResourceItem,
  ResourceQueryInput,
  ResourceQueryResponse,
  SavedStudyGuide,
  SaveEvaluationPlanInput,
  SendMessageResponse,
  SessionSummary,
  StoredDocument,
} from './chat-api.types';

/** Endpoint returning selectable subjects and periods for SyncNotes imports. */
const NOTES_IMPORT_OPTIONS_PATH = '/g1/syncacademia/catalog';

/** Endpoint returning the student's confirmed weekly agenda from SyncAcademia. */
const AGENDA_PATH = '/g1/syncacademia/agenda';

/** Endpoints managing the student's personal Canvas integration. */
const CANVAS_STATUS_PATH = '/g1/syncacademia/integrations/canvas/status';
const CANVAS_CONNECTION_PATH = '/g1/syncacademia/integrations/canvas/connection';
const CANVAS_SYNC_PATH = '/g1/syncacademia/integrations/canvas/sync';

/** Endpoints managing the student's Google Calendar integration. */
const GOOGLE_CALENDAR_STATUS_PATH = '/g1/syncacademia/integrations/google-calendar/status';
const GOOGLE_CALENDAR_CONNECTION_PATH = '/g1/syncacademia/integrations/google-calendar/connection';
const GOOGLE_CALENDAR_SYNC_PATH = '/g1/syncacademia/integrations/google-calendar/sync';
export const GOOGLE_CALENDAR_CONNECT_URL = `${API_BASE_PATH}/g1/syncacademia/integrations/google-calendar/connect`;

/** Format of a live answer. */
const EVENT_STREAM_MEDIA_TYPE = 'text/event-stream';
const EVENT_SEPARATOR = '\n\n';
const EVENT_DATA_PREFIX = 'data:';

/** Extended timeout for message sends to allow backend Gemini execution (default 20s) to settle. */
const SEND_MESSAGE_TIMEOUT_MS = Math.max(REQUEST_TIMEOUT_MS, 30_000);

/** A first sync writes every item to Canvas or Google, far beyond the default timeout. */
const SYNC_TIMEOUT_MS = 95_000;

/** Extended timeout for private document multipart uploads. */
const UPLOAD_DOCUMENT_TIMEOUT_MS = Math.max(REQUEST_TIMEOUT_MS, 30_000);

/** Endpoints managing extracted and confirmed course evaluation plans. */
const EVALUATION_PLANS_PATH = '/g1/syncacademia/evaluation-plans';
const EVALUATION_PLANS_EXTRACT_PATH = '/g1/syncacademia/evaluation-plans/extract';

/** Extended timeout allowing model-based PDF extraction to complete. */
const EXTRACT_EVALUATION_PLAN_TIMEOUT_MS = 90_000;

/** High-level error categories produced by the chat API client. */
export const ChatApiErrorKind = {
  UNAUTHORIZED: 'unauthorized',
  VALIDATION: 'validation',
  NOT_FOUND: 'not_found',
  NETWORK: 'network',
  SERVER: 'server',
} as const;

export type ChatApiErrorKind = (typeof ChatApiErrorKind)[keyof typeof ChatApiErrorKind];

/** Typed error thrown when a chat-api request fails. */
export class ChatApiError extends Error {
  readonly kind: ChatApiErrorKind;
  readonly status?: number;
  readonly code?: string;

  constructor(options: {
    kind: ChatApiErrorKind;
    message: string;
    status?: number;
    code?: string;
  }) {
    super(options.message);
    this.name = 'ChatApiError';
    this.kind = options.kind;
    this.status = options.status;
    this.code = options.code;
  }
}

interface RequestOptions {
  method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
  body?: unknown;
  timeoutMs?: number;
  accept?: string;
}

function mapStatusToErrorKind(status: number): ChatApiErrorKind {
  if (status === 401) {
    return ChatApiErrorKind.UNAUTHORIZED;
  }
  if (status === 400 || status === 413 || status === 415 || status === 422) {
    return ChatApiErrorKind.VALIDATION;
  }
  if (status === 404) {
    return ChatApiErrorKind.NOT_FOUND;
  }
  return ChatApiErrorKind.SERVER;
}

async function readErrorPayload(response: Response): Promise<ApiErrorPayload | null> {
  try {
    const data: unknown = await response.json();
    if (typeof data !== 'object' || data === null) {
      return null;
    }
    const candidate = data as Record<string, unknown>;
    return {
      code: typeof candidate.code === 'string' ? candidate.code : undefined,
      message: typeof candidate.message === 'string' ? candidate.message : undefined,
      details:
        typeof candidate.details === 'object' && candidate.details !== null
          ? (candidate.details as Record<string, unknown>)
          : undefined,
    };
  } catch {
    return null;
  }
}

async function fetchOk(path: string, options: RequestOptions): Promise<Response> {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => {
    controller.abort();
  }, options.timeoutMs ?? REQUEST_TIMEOUT_MS);

  const hasBody = options.body !== undefined;
  const headers: Record<string, string> = {
    Accept: options.accept ?? 'application/json',
  };
  if (hasBody) {
    headers['Content-Type'] = 'application/json';
  }

  let response: Response;
  try {
    response = await fetch(`${API_BASE_PATH}${path}`, {
      method: options.method,
      credentials: 'same-origin',
      headers,
      body: hasBody ? JSON.stringify(options.body) : undefined,
      signal: controller.signal,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Network request failed.';
    throw new ChatApiError({
      kind: ChatApiErrorKind.NETWORK,
      message,
    });
  } finally {
    clearTimeout(timeoutId);
  }

  if (!response.ok) {
    const payload = await readErrorPayload(response);
    throw new ChatApiError({
      kind: mapStatusToErrorKind(response.status),
      status: response.status,
      code: payload?.code,
      message: payload?.message ?? `Request failed with status ${response.status}.`,
    });
  }

  return response;
}

async function readJson<T>(response: Response): Promise<T> {
  if (response.status === 204) {
    return undefined as T;
  }

  try {
    return (await response.json()) as T;
  } catch {
    throw new ChatApiError({
      kind: ChatApiErrorKind.SERVER,
      status: response.status,
      message: 'Received an invalid JSON response from chat-api.',
    });
  }
}

async function request<T>(path: string, options: RequestOptions): Promise<T> {
  return readJson<T>(await fetchOk(path, options));
}

/** Follows a live answer until its final event, reporting the progress in between. */
async function readMessageStream(
  body: ReadableStream<Uint8Array>,
  onProgress: (event: MessageProgressEvent) => void,
): Promise<SendMessageResponse> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';

  for (;;) {
    const { done, value } = await reader.read().catch(() => ({ done: true, value: undefined }));
    if (done) {
      throw new ChatApiError({
        kind: ChatApiErrorKind.NETWORK,
        message: 'The live answer was interrupted.',
      });
    }
    buffer += decoder.decode(value, { stream: true });
    const blocks = buffer.split(EVENT_SEPARATOR);
    buffer = blocks.pop() ?? '';

    for (const block of blocks) {
      const event = JSON.parse(block.slice(EVENT_DATA_PREFIX.length)) as MessageStreamEvent;
      if (event.type === 'done') {
        return event.result;
      }
      if (event.type === 'error') {
        throw new ChatApiError({
          kind: mapStatusToErrorKind(event.status),
          status: event.status,
          code: event.code,
          message: event.message,
        });
      }
      onProgress(event);
    }
  }
}

/** Fetches the authenticated student's session summary (name and email). */
export function getCurrentSession(): Promise<SessionSummary> {
  return request<SessionSummary>('/auth/session', { method: 'GET' });
}

/** Revokes the active session and clears its server-managed cookie. */
export function logout(): Promise<void> {
  return request<void>('/auth/logout', { method: 'POST' });
}

/** Lists private conversations owned by the active session user. */
export function listConversations(): Promise<ConversationSummary[]> {
  return request<ConversationSummary[]>('/conversations', { method: 'GET' });
}

/** Fetches a conversation together with its messages ordered by sequence ascending. */
export function getConversation(conversationId: string): Promise<ConversationDetail> {
  return request<ConversationDetail>(`/conversations/${encodeURIComponent(conversationId)}`, {
    method: 'GET',
  });
}

/** Creates a new private conversation owned by the active session user. */
export function createConversation(): Promise<ConversationSummary> {
  return request<ConversationSummary>('/conversations', {
    method: 'POST',
    body: {},
  });
}

/** Renames a conversation. */
export function renameConversation(
  conversationId: string,
  title: string,
): Promise<ConversationSummary> {
  return request<ConversationSummary>(`/conversations/${encodeURIComponent(conversationId)}`, {
    method: 'PATCH',
    body: { title },
  });
}

/** Deletes a conversation with its messages; the notes imported from it are kept. */
export function deleteConversation(conversationId: string): Promise<void> {
  return request<void>(`/conversations/${encodeURIComponent(conversationId)}`, {
    method: 'DELETE',
  });
}

/** Stops the answer being written; the text written so far becomes the reply. */
export function stopConversationAnswer(conversationId: string): Promise<void> {
  return request<void>(`/conversations/${encodeURIComponent(conversationId)}/messages/stop`, {
    method: 'POST',
  });
}

/**
 * Appends a user message and returns the persisted user/assistant messages and agent run.
 * `onProgress` follows the answer live when chat-api streams it.
 */
export async function sendConversationMessage(
  conversationId: string,
  content: string,
  onProgress: (event: MessageProgressEvent) => void = () => undefined,
): Promise<SendMessageResponse> {
  const response = await fetchOk(`/conversations/${encodeURIComponent(conversationId)}/messages`, {
    method: 'POST',
    body: { content },
    timeoutMs: SEND_MESSAGE_TIMEOUT_MS,
    accept: `${EVENT_STREAM_MEDIA_TYPE}, application/json`,
  });
  const isStream = response.headers?.get('Content-Type')?.includes(EVENT_STREAM_MEDIA_TYPE);
  const result =
    isStream && response.body
      ? await readMessageStream(response.body, onProgress)
      : await readJson<SendMessageResponse>(response);

  if (
    !result ||
    typeof result.userMessage?.id !== 'string' ||
    typeof result.assistantMessage?.id !== 'string' ||
    typeof result.assistantMessage.content !== 'string' ||
    result.assistantMessage.content.trim().length === 0
  ) {
    throw new ChatApiError({
      kind: ChatApiErrorKind.SERVER,
      code: LlmErrorCode.LLM_EMPTY_RESPONSE,
      message: 'Received an empty or incomplete assistant response from chat-api.',
    });
  }

  return result;
}

/** Consults private SyncNotes notes through chat-api and returns persisted user and cited assistant messages. */
export async function consultNotes(
  conversationId: string,
  input: ConsultNotesInput,
): Promise<ConsultNotesResponse> {
  const payload: ConsultNotesInput = {
    question: input.question,
    ...(input.subjectId !== undefined ? { subjectId: input.subjectId } : {}),
    ...(input.periodId !== undefined ? { periodId: input.periodId } : {}),
    ...(input.materialId !== undefined ? { materialId: input.materialId } : {}),
    ...(input.nrc !== undefined ? { nrc: input.nrc } : {}),
    ...(input.teacherName !== undefined ? { teacherName: input.teacherName } : {}),
    ...(input.termCut !== undefined ? { termCut: input.termCut } : {}),
    ...(input.topic !== undefined ? { topic: input.topic } : {}),
    ...(input.createdFrom !== undefined ? { createdFrom: input.createdFrom } : {}),
    ...(input.createdTo !== undefined ? { createdTo: input.createdTo } : {}),
    ...(input.maxCitations !== undefined ? { maxCitations: input.maxCitations } : {}),
  };

  const result = await request<ConsultNotesResponse>(
    `/conversations/${encodeURIComponent(conversationId)}/g1/syncnotes/consultations`,
    {
      method: 'POST',
      body: payload,
    },
  );

  if (
    !result ||
    typeof result.userMessage?.id !== 'string' ||
    typeof result.assistantMessage?.id !== 'string' ||
    typeof result.assistantMessage.content !== 'string' ||
    result.assistantMessage.content.trim().length === 0
  ) {
    throw new ChatApiError({
      kind: ChatApiErrorKind.SERVER,
      code: G1ErrorCode.G1_INVALID_OUTPUT,
      message: 'Received an empty or incomplete notes consultation response from chat-api.',
    });
  }

  return result;
}

const VALID_IMPORT_STATUSES = new Set<string>(Object.values(NotesImportStatus));

function isValidImportReference(candidate: unknown): candidate is ImportReference {
  if (typeof candidate !== 'object' || candidate === null) {
    return false;
  }
  const record = candidate as Partial<ImportReference>;
  return (
    typeof record.importId === 'string' &&
    record.importId.trim().length > 0 &&
    typeof record.documentId === 'string' &&
    record.documentId.trim().length > 0 &&
    typeof record.documentName === 'string' &&
    record.documentName.trim().length > 0 &&
    typeof record.operationId === 'string' &&
    record.operationId.trim().length > 0 &&
    typeof record.statusUrl === 'string' &&
    typeof record.status === 'string' &&
    VALID_IMPORT_STATUSES.has(record.status) &&
    typeof record.createdAt === 'string' &&
    typeof record.updatedAt === 'string'
  );
}

/** Registers an asynchronous SyncNotes material import for a private uploaded document. */
export async function createNotesImport(
  conversationId: string,
  input: NotesImportInput,
): Promise<ImportReference> {
  const payload: NotesImportInput = {
    documentId: input.documentId,
    subjectId: input.subjectId,
    periodId: input.periodId,
    ...(input.purpose !== undefined ? { purpose: input.purpose } : {}),
    ...(input.nrc !== undefined ? { nrc: input.nrc } : {}),
    ...(input.teacherName !== undefined ? { teacherName: input.teacherName } : {}),
    ...(input.termCut !== undefined ? { termCut: input.termCut } : {}),
    ...(input.topic !== undefined ? { topic: input.topic } : {}),
  };

  const result = await request<unknown>(
    `/conversations/${encodeURIComponent(conversationId)}/g1/syncnotes/imports`,
    {
      method: 'POST',
      body: payload,
    },
  );

  if (!isValidImportReference(result)) {
    throw new ChatApiError({
      kind: ChatApiErrorKind.SERVER,
      code: G1ErrorCode.G1_INVALID_OUTPUT,
      message: 'Received an incomplete import reference response from chat-api.',
    });
  }

  return result;
}

function toOption(id: unknown, label: unknown): AcademicOptionItem {
  if (typeof id !== 'string' || !id.trim() || typeof label !== 'string' || !label.trim()) {
    throw new ChatApiError({
      kind: ChatApiErrorKind.SERVER,
      code: G1ErrorCode.G1_INVALID_OUTPUT,
      message: 'Received an invalid academic catalog from chat-api.',
    });
  }
  return { id, label };
}

/** Fetches selectable subject and period options for SyncNotes imports. */
export async function getNotesImportOptions(): Promise<NotesImportOptionsResponse> {
  const result = await request<{ data?: { periods?: unknown; subjects?: unknown } }>(
    NOTES_IMPORT_OPTIONS_PATH,
    { method: 'GET' },
  );
  const { periods, subjects } = result?.data ?? {};
  if (!Array.isArray(periods) || !Array.isArray(subjects)) {
    throw new ChatApiError({
      kind: ChatApiErrorKind.SERVER,
      code: G1ErrorCode.G1_INVALID_OUTPUT,
      message: 'Received an incomplete academic catalog from chat-api.',
    });
  }

  return {
    periods: periods.map((period) => toOption(period?.periodId, period?.name)),
    subjects: subjects.map((subject) => ({
      ...toOption(subject?.subjectId, subject?.name),
      periodId: toOption(subject?.periodId, subject?.name).id,
    })),
  };
}

/** Lists persisted SyncNotes import references for a conversation without invoking Grupo 1. */
export async function listNotesImports(conversationId: string): Promise<ImportReference[]> {
  const result = await request<unknown>(
    `/conversations/${encodeURIComponent(conversationId)}/g1/syncnotes/imports`,
    {
      method: 'GET',
    },
  );

  if (!Array.isArray(result) || !result.every(isValidImportReference)) {
    throw new ChatApiError({
      kind: ChatApiErrorKind.SERVER,
      code: G1ErrorCode.G1_INVALID_OUTPUT,
      message: 'Received an invalid import references list from chat-api.',
    });
  }

  return result;
}

/** Polls the current status of a persisted SyncNotes import without re-importing the document. */
export async function refreshNotesImportStatus(
  conversationId: string,
  importId: string,
): Promise<ImportReference> {
  const result = await request<unknown>(
    `/conversations/${encodeURIComponent(conversationId)}/g1/syncnotes/imports/${encodeURIComponent(importId)}/status`,
    {
      method: 'GET',
    },
  );

  if (!isValidImportReference(result)) {
    throw new ChatApiError({
      kind: ChatApiErrorKind.SERVER,
      code: G1ErrorCode.G1_INVALID_OUTPUT,
      message: 'Received an incomplete import status response from chat-api.',
    });
  }

  return result;
}

const VALID_RESOURCE_KINDS = new Set<string>(Object.values(AcademicResourceKind));
const VALID_VALIDATION_SCOPES = new Set<string>(Object.values(ResourceValidationScope));
const VALID_COMPLETENESS = new Set<string>(['complete', 'partial']);

function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every((entry) => typeof entry === 'string');
}

function isValidResourceItem(candidate: unknown): candidate is ResourceItem {
  if (typeof candidate !== 'object' || candidate === null || Array.isArray(candidate)) {
    return false;
  }
  const item = candidate as Partial<ResourceItem>;
  if (
    typeof item.resourceId !== 'string' ||
    item.resourceId.trim().length === 0 ||
    typeof item.kind !== 'string' ||
    !VALID_RESOURCE_KINDS.has(item.kind) ||
    typeof item.name !== 'string' ||
    item.name.trim().length === 0 ||
    typeof item.campus !== 'string' ||
    typeof item.location !== 'string' ||
    (item.capacity !== undefined &&
      (typeof item.capacity !== 'number' ||
        !Number.isInteger(item.capacity) ||
        item.capacity < 0)) ||
    !isStringArray(item.capabilities) ||
    !isStringArray(item.conditions) ||
    item.requiresOnSiteConfirmation !== true ||
    !Array.isArray(item.weeklyWindows) ||
    !Array.isArray(item.knownExceptions)
  ) {
    return false;
  }

  for (const rawWindow of item.weeklyWindows as unknown[]) {
    if (typeof rawWindow !== 'object' || rawWindow === null || Array.isArray(rawWindow)) {
      return false;
    }
    const window = rawWindow as Record<string, unknown>;
    if (
      typeof window.dayOfWeek !== 'number' ||
      !Number.isInteger(window.dayOfWeek) ||
      window.dayOfWeek < 1 ||
      window.dayOfWeek > 7 ||
      typeof window.startLocalTime !== 'string' ||
      typeof window.endLocalTime !== 'string' ||
      window.timeZone !== 'America/Caracas'
    ) {
      return false;
    }
  }

  for (const rawException of item.knownExceptions as unknown[]) {
    if (typeof rawException !== 'object' || rawException === null || Array.isArray(rawException)) {
      return false;
    }
    const exception = rawException as Record<string, unknown>;
    if (
      typeof exception.startAt !== 'string' ||
      typeof exception.endAt !== 'string' ||
      typeof exception.reason !== 'string'
    ) {
      return false;
    }
  }

  const rawSource: unknown = item.source;
  if (typeof rawSource !== 'object' || rawSource === null || Array.isArray(rawSource)) {
    return false;
  }
  const source = rawSource as Record<string, unknown>;
  if (
    typeof source.sourceId !== 'string' ||
    source.sourceId.trim().length === 0 ||
    typeof source.title !== 'string' ||
    source.title.trim().length === 0 ||
    (source.documentId !== null && typeof source.documentId !== 'string') ||
    typeof source.version !== 'number' ||
    !Number.isInteger(source.version) ||
    source.version < 1 ||
    typeof source.reviewedAt !== 'string' ||
    typeof source.validFrom !== 'string' ||
    (source.validUntil !== null && typeof source.validUntil !== 'string') ||
    typeof source.validationScope !== 'string' ||
    !VALID_VALIDATION_SCOPES.has(source.validationScope)
  ) {
    return false;
  }

  return true;
}

function isValidResourceQueryResponse(candidate: unknown): candidate is ResourceQueryResponse {
  if (typeof candidate !== 'object' || candidate === null || Array.isArray(candidate)) {
    return false;
  }
  const root = candidate as Partial<ResourceQueryResponse>;
  if (
    typeof root.data !== 'object' ||
    root.data === null ||
    !Array.isArray(root.data.items) ||
    !root.data.items.every(isValidResourceItem) ||
    typeof root.data.page !== 'object' ||
    root.data.page === null ||
    (root.data.page.nextCursor !== null && typeof root.data.page.nextCursor !== 'string')
  ) {
    return false;
  }

  if (
    typeof root.meta !== 'object' ||
    root.meta === null ||
    typeof root.meta.requestId !== 'string' ||
    root.meta.requestId.trim().length === 0 ||
    typeof root.meta.generatedAt !== 'string' ||
    root.meta.generatedAt.trim().length === 0 ||
    typeof root.meta.completeness !== 'string' ||
    !VALID_COMPLETENESS.has(root.meta.completeness) ||
    !isStringArray(root.meta.warnings) ||
    !isStringArray(root.meta.missingFields)
  ) {
    return false;
  }

  return true;
}

/**
 * Queries guidance-only SyncAcademia institutional academic resources via
 * same-origin GET /api/g1/syncacademia/resources with URL-encoded query parameters.
 */
export async function queryAcademicResources(
  filters: ResourceQueryInput = {},
): Promise<ResourceQueryResponse> {
  const params = new URLSearchParams();
  if (filters.kind) {
    params.set('kind', filters.kind);
  }
  const trimmedCampus = filters.campus?.trim();
  if (trimmedCampus) {
    params.set('campus', trimmedCampus);
  }
  const trimmedCapability = filters.capability?.trim();
  if (trimmedCapability) {
    params.set('capability', trimmedCapability);
  }
  if (filters.limit !== undefined) {
    params.set('limit', String(filters.limit));
  }
  const trimmedCursor = filters.cursor?.trim();
  if (trimmedCursor) {
    params.set('cursor', trimmedCursor);
  }

  const queryString = params.toString();
  const path = queryString
    ? `/g1/syncacademia/resources?${queryString}`
    : '/g1/syncacademia/resources';

  const result = await request<unknown>(path, { method: 'GET' });
  if (!isValidResourceQueryResponse(result)) {
    throw new ChatApiError({
      kind: ChatApiErrorKind.SERVER,
      code: G1ErrorCode.G1_INVALID_OUTPUT,
      message: 'Received an invalid academic resources response from chat-api.',
    });
  }

  return result;
}

const VALID_CLASS_MODALITIES = new Set<string>(Object.values(ClassModality));

function isValidAgendaClass(candidate: unknown): candidate is AgendaClassOccurrence {
  if (typeof candidate !== 'object' || candidate === null || Array.isArray(candidate)) {
    return false;
  }
  const item = candidate as Partial<AgendaClassOccurrence>;
  return (
    typeof item.classId === 'string' &&
    item.classId.trim().length > 0 &&
    typeof item.subjectId === 'string' &&
    item.subjectId.trim().length > 0 &&
    (item.courseOfferingId === null || typeof item.courseOfferingId === 'string') &&
    typeof item.title === 'string' &&
    typeof item.startAt === 'string' &&
    typeof item.endAt === 'string' &&
    (item.room === null || typeof item.room === 'string') &&
    (item.teacher === null || typeof item.teacher === 'string') &&
    typeof item.modality === 'string' &&
    VALID_CLASS_MODALITIES.has(item.modality)
  );
}

function isValidAgendaResponse(candidate: unknown): candidate is AgendaQueryResponse {
  if (typeof candidate !== 'object' || candidate === null || Array.isArray(candidate)) {
    return false;
  }
  const root = candidate as Partial<AgendaQueryResponse>;
  return (
    typeof root.data === 'object' &&
    root.data !== null &&
    typeof root.data.periodId === 'string' &&
    Array.isArray(root.data.classes) &&
    root.data.classes.every(isValidAgendaClass) &&
    Array.isArray(root.data.evaluations) &&
    Array.isArray(root.data.academicDates) &&
    typeof root.meta === 'object' &&
    root.meta !== null &&
    typeof root.meta.requestId === 'string' &&
    typeof root.meta.generatedAt === 'string' &&
    typeof root.meta.completeness === 'string' &&
    VALID_COMPLETENESS.has(root.meta.completeness) &&
    isStringArray(root.meta.warnings) &&
    isStringArray(root.meta.missingFields)
  );
}

/** Queries the student's confirmed weekly agenda from chat-api. */
export async function queryAgenda(input: AgendaQueryInput): Promise<AgendaQueryResponse> {
  const params = new URLSearchParams({
    periodId: input.periodId,
    from: input.from,
    to: input.to,
  });

  const result = await request<unknown>(`${AGENDA_PATH}?${params.toString()}`, { method: 'GET' });
  if (!isValidAgendaResponse(result)) {
    throw new ChatApiError({
      kind: ChatApiErrorKind.SERVER,
      code: G1ErrorCode.G1_INVALID_OUTPUT,
      message: 'Received an invalid academic agenda response from chat-api.',
    });
  }

  return result;
}

/** Fetches the authenticated student's Canvas connection status without exposing tokens. */
export function getCanvasStatus(): Promise<CanvasEnvelope<CanvasStatusData>> {
  return request<CanvasEnvelope<CanvasStatusData>>(CANVAS_STATUS_PATH, { method: 'GET' });
}

/** Connects a Canvas personal access token for the authenticated student. */
export function connectCanvas(token: string): Promise<CanvasEnvelope<CanvasStatusData>> {
  return request<CanvasEnvelope<CanvasStatusData>>(CANVAS_CONNECTION_PATH, {
    method: 'POST',
    body: { token },
  });
}

/** Disconnects Canvas and removes the stored token and imported assignments. */
export function disconnectCanvas(): Promise<CanvasEnvelope<CanvasStatusData>> {
  return request<CanvasEnvelope<CanvasStatusData>>(CANVAS_CONNECTION_PATH, {
    method: 'DELETE',
  });
}

/** Triggers a manual synchronization of active Canvas courses and due assignments. */
export function syncCanvas(): Promise<CanvasEnvelope<CanvasSyncResultData>> {
  return request<CanvasEnvelope<CanvasSyncResultData>>(CANVAS_SYNC_PATH, {
    method: 'POST',
    timeoutMs: SYNC_TIMEOUT_MS,
  });
}

/** Fetches the authenticated student's Google Calendar status without exposing tokens. */
export function getGoogleCalendarStatus(): Promise<
  GoogleCalendarEnvelope<GoogleCalendarStatusData>
> {
  return request<GoogleCalendarEnvelope<GoogleCalendarStatusData>>(GOOGLE_CALENDAR_STATUS_PATH, {
    method: 'GET',
  });
}

/** Disconnects Google Calendar and removes the stored encrypted OAuth credentials. */
export function disconnectGoogleCalendar(): Promise<
  GoogleCalendarEnvelope<GoogleCalendarStatusData>
> {
  return request<GoogleCalendarEnvelope<GoogleCalendarStatusData>>(
    GOOGLE_CALENDAR_CONNECTION_PATH,
    {
      method: 'DELETE',
    },
  );
}

/** Triggers a manual synchronization of classes and Canvas deadlines to Google Calendar. */
export function syncGoogleCalendar(): Promise<
  GoogleCalendarEnvelope<GoogleCalendarSyncResultData>
> {
  return request<GoogleCalendarEnvelope<GoogleCalendarSyncResultData>>(GOOGLE_CALENDAR_SYNC_PATH, {
    method: 'POST',
    timeoutMs: SYNC_TIMEOUT_MS,
  });
}

/**
 * Uploads a private PDF or XLSX document via same-origin multipart/form-data.
 * Intentionally omits Content-Type so the browser sets the multipart boundary.
 */
export async function uploadDocument(
  file: File,
  purpose?: DocumentPurpose,
): Promise<StoredDocument> {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => {
    controller.abort();
  }, UPLOAD_DOCUMENT_TIMEOUT_MS);

  const formData = new FormData();
  formData.append('file', file);
  if (purpose) {
    formData.append('purpose', purpose);
  }

  let response: Response;
  try {
    response = await fetch(`${API_BASE_PATH}/documents`, {
      method: 'POST',
      credentials: 'same-origin',
      headers: {
        Accept: 'application/json',
      },
      body: formData,
      signal: controller.signal,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Network request failed.';
    throw new ChatApiError({
      kind: ChatApiErrorKind.NETWORK,
      message,
    });
  } finally {
    clearTimeout(timeoutId);
  }

  if (!response.ok) {
    const payload = await readErrorPayload(response);
    throw new ChatApiError({
      kind: mapStatusToErrorKind(response.status),
      status: response.status,
      code: payload?.code,
      message: payload?.message ?? `Request failed with status ${response.status}.`,
    });
  }

  let parsed: unknown;
  try {
    parsed = await response.json();
  } catch {
    throw new ChatApiError({
      kind: ChatApiErrorKind.SERVER,
      status: response.status,
      message: 'Received an invalid JSON response from chat-api.',
    });
  }

  const candidate = parsed as Partial<StoredDocument> | null;
  if (
    !candidate ||
    typeof candidate.documentId !== 'string' ||
    candidate.documentId.trim().length === 0 ||
    typeof candidate.fileName !== 'string' ||
    typeof candidate.sizeBytes !== 'number' ||
    typeof candidate.expiresAt !== 'string'
  ) {
    throw new ChatApiError({
      kind: ChatApiErrorKind.SERVER,
      status: response.status,
      message: 'Received an incomplete document metadata response from chat-api.',
    });
  }

  return candidate as StoredDocument;
}

const VALID_DOCUMENT_STATUSES = new Set<string>(Object.values(DocumentStatus));

function isValidDocumentListItem(candidate: unknown): candidate is DocumentListItem {
  if (typeof candidate !== 'object' || candidate === null || Array.isArray(candidate)) {
    return false;
  }
  const item = candidate as Partial<DocumentListItem>;
  return (
    typeof item.documentId === 'string' &&
    item.documentId.trim().length > 0 &&
    typeof item.fileName === 'string' &&
    typeof item.mediaType === 'string' &&
    typeof item.extension === 'string' &&
    typeof item.sizeBytes === 'number' &&
    typeof item.createdAt === 'string' &&
    typeof item.expiresAt === 'string' &&
    typeof item.status === 'string' &&
    VALID_DOCUMENT_STATUSES.has(item.status)
  );
}

/** Lists active private documents owned by the authenticated session user. */
export async function listDocuments(input: ListDocumentsInput = {}): Promise<DocumentListResponse> {
  const params = new URLSearchParams();
  if (input.limit !== undefined) {
    params.set('limit', String(input.limit));
  }
  const trimmedCursor = input.cursor?.trim();
  if (trimmedCursor) {
    params.set('cursor', trimmedCursor);
  }
  const queryString = params.toString();
  const path = queryString ? `/documents?${queryString}` : '/documents';

  const result = await request<unknown>(path, { method: 'GET' });
  if (typeof result !== 'object' || result === null || Array.isArray(result)) {
    throw new ChatApiError({
      kind: ChatApiErrorKind.SERVER,
      message: 'Received an invalid documents list response from chat-api.',
    });
  }

  const candidate = result as Partial<DocumentListResponse>;
  if (
    !Array.isArray(candidate.items) ||
    !candidate.items.every(isValidDocumentListItem) ||
    (candidate.nextCursor !== null && typeof candidate.nextCursor !== 'string')
  ) {
    throw new ChatApiError({
      kind: ChatApiErrorKind.SERVER,
      message: 'Received an incomplete documents list response from chat-api.',
    });
  }

  return candidate as DocumentListResponse;
}

/** Deletes a private document owned by the authenticated session user. */
export async function deleteDocument(documentId: string): Promise<void> {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => {
    controller.abort();
  }, REQUEST_TIMEOUT_MS);

  let response: Response;
  try {
    response = await fetch(`${API_BASE_PATH}/documents/${encodeURIComponent(documentId)}`, {
      method: 'DELETE',
      credentials: 'same-origin',
      headers: {
        Accept: 'application/json',
      },
      signal: controller.signal,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Network request failed.';
    throw new ChatApiError({
      kind: ChatApiErrorKind.NETWORK,
      message,
    });
  } finally {
    clearTimeout(timeoutId);
  }

  if (!response.ok) {
    const payload = await readErrorPayload(response);
    throw new ChatApiError({
      kind: mapStatusToErrorKind(response.status),
      status: response.status,
      code: payload?.code,
      message: payload?.message ?? `Request failed with status ${response.status}.`,
    });
  }
}

/** Extracts draft evaluations from an uploaded PDF using a 90s timeout. */
export function extractEvaluationPlan(
  documentId: string,
): Promise<EvaluationPlanEnvelope<ExtractedEvaluationPlan>> {
  return request<EvaluationPlanEnvelope<ExtractedEvaluationPlan>>(EVALUATION_PLANS_EXTRACT_PATH, {
    method: 'POST',
    body: { documentId },
    timeoutMs: EXTRACT_EVALUATION_PLAN_TIMEOUT_MS,
  });
}

/** Lists confirmed evaluation plans owned by the authenticated student. */
export function listEvaluationPlans(): Promise<EvaluationPlanEnvelope<EvaluationPlanListData>> {
  return request<EvaluationPlanEnvelope<EvaluationPlanListData>>(EVALUATION_PLANS_PATH, {
    method: 'GET',
  });
}

/** Saves and confirms an evaluation plan, replacing any previous plan for the same document. */
export function saveEvaluationPlan(
  input: SaveEvaluationPlanInput,
): Promise<EvaluationPlanEnvelope<EvaluationPlan>> {
  return request<EvaluationPlanEnvelope<EvaluationPlan>>(EVALUATION_PLANS_PATH, {
    method: 'POST',
    body: input,
  });
}

/** Deletes a confirmed evaluation plan owned by the authenticated student. */
export function deleteEvaluationPlan(
  planId: string,
): Promise<EvaluationPlanEnvelope<DeleteEvaluationPlanData>> {
  return request<EvaluationPlanEnvelope<DeleteEvaluationPlanData>>(
    `${EVALUATION_PLANS_PATH}/${encodeURIComponent(planId)}`,
    {
      method: 'DELETE',
    },
  );
}

/** Lists owned and shared SyncNotes study materials visible to the authenticated student. */
export function listSyncnotesMaterials(): Promise<SyncnotesMaterialListResponse> {
  return request<SyncnotesMaterialListResponse>('/g1/syncnotes/materials', {
    method: 'GET',
  });
}

/** Lists classmates who currently have VIEWER access to an owned SyncNotes material. */
export function listMaterialShares(materialId: string): Promise<MaterialShareListResponse> {
  return request<MaterialShareListResponse>(
    `/g1/syncnotes/materials/${encodeURIComponent(materialId)}/shares`,
    { method: 'GET' },
  );
}

/** Grants VIEWER access on an owned SyncNotes material to a classmate by email. */
export function shareMaterial(materialId: string, email: string): Promise<unknown> {
  return request<unknown>(`/g1/syncnotes/materials/${encodeURIComponent(materialId)}/shares`, {
    method: 'POST',
    body: { email },
  });
}

/** Revokes a classmate's VIEWER access from an owned SyncNotes material. */
export function revokeMaterialShare(materialId: string, userId: string): Promise<unknown> {
  return request<unknown>(
    `/g1/syncnotes/materials/${encodeURIComponent(materialId)}/shares/${encodeURIComponent(userId)}`,
    { method: 'DELETE' },
  );
}

/** Withdraws an owned note: AURA stops reading it and classmates lose access. */
export function retireMaterial(materialId: string, version: number): Promise<void> {
  return request<void>(
    `/g1/syncnotes/materials/${encodeURIComponent(materialId)}?version=${version}`,
    { method: 'DELETE' },
  );
}

/** Builds the authenticated same-origin URL to open a material's original uploaded file. */
export function getMaterialOriginalUrl(materialId: string): string {
  return `${API_BASE_PATH}/g1/syncnotes/materials/${encodeURIComponent(materialId)}/original`;
}

/** Generates a consolidated Spanish Markdown study guide from selected SyncNotes materials. */
export function generateStudyGuide(
  input: GenerateStudyGuideInput,
): Promise<GenerateStudyGuideResponse> {
  return request<GenerateStudyGuideResponse>('/g1/syncnotes/study-guides', {
    method: 'POST',
    body: input,
    timeoutMs: EXTRACT_EVALUATION_PLAN_TIMEOUT_MS,
  });
}

/** Lists the student's saved study guides, newest first. */
export function listStudyGuides(): Promise<SavedStudyGuide[]> {
  return request<SavedStudyGuide[]>('/g1/syncnotes/study-guides', { method: 'GET' });
}

/** Reads the Markdown text of a saved study guide. */
export async function getStudyGuideMarkdown(documentId: string): Promise<string> {
  const response = await fetchOk(`/documents/${encodeURIComponent(documentId)}/content`, {
    method: 'GET',
    accept: 'text/markdown',
  });
  return response.text();
}

/** Creates (expectedVersion 0) or updates an institutional reference. Administrators only. */
export function saveAcademicReference(
  referenceId: string,
  input: AcademicReferenceInput,
): Promise<unknown> {
  return request<unknown>(`/g1/syncacademia/references/${encodeURIComponent(referenceId)}`, {
    method: 'PUT',
    body: input,
  });
}

/** Publishes an owned Markdown study guide document to Notion via the official API. */
export function publishStudyGuideToNotion(
  input: PublishStudyGuideNotionInput,
): Promise<PublishStudyGuideNotionResponse> {
  return request<PublishStudyGuideNotionResponse>('/g1/syncnotes/study-guides/publish-notion', {
    method: 'POST',
    body: input,
    timeoutMs: REQUEST_TIMEOUT_MS,
  });
}

const SCHEDULE_IMPORTS_PATH = '/g1/syncacademia/schedule-imports';

/** Starts an asynchronous schedule PDF import in Grupo 1. */
export async function startScheduleImport(input: {
  documentId: string;
  periodId: string;
  conversationId?: string;
}): Promise<ScheduleImportSummary> {
  const response = await request<{ data: ScheduleImportSummary }>(SCHEDULE_IMPORTS_PATH, {
    method: 'POST',
    body: input,
  });
  return response.data;
}

/** Recovers the student's most recent tracked schedule import reference. */
export async function getLatestScheduleImport(): Promise<ScheduleImportSummary | null> {
  const response = await request<{ data: ScheduleImportSummary | null }>(
    `${SCHEDULE_IMPORTS_PATH}/latest`,
    { method: 'GET' },
  );
  return response.data;
}

/** Polls the current status of a schedule import operation in Grupo 1. */
export function getScheduleOperationStatus(
  operationId: string,
): Promise<ScheduleOperationStatusResponse> {
  return request<ScheduleOperationStatusResponse>(
    `${SCHEDULE_IMPORTS_PATH}/${encodeURIComponent(operationId)}/status`,
    { method: 'GET' },
  );
}

/** Fetches the editable draft extracted for a schedule import. */
export function getScheduleImportDraft(importId: string): Promise<ScheduleDraftResponse> {
  return request<ScheduleDraftResponse>(
    `${SCHEDULE_IMPORTS_PATH}/${encodeURIComponent(importId)}/draft`,
    { method: 'GET' },
  );
}

/** Explicitly confirms a reviewed and corrected schedule draft with CHAT-18 verification. */
export function confirmScheduleImport(
  importId: string,
  input: ConfirmScheduleImportInput,
): Promise<ConfirmedAcademicLoadResponse> {
  return request<ConfirmedAcademicLoadResponse>(
    `${SCHEDULE_IMPORTS_PATH}/${encodeURIComponent(importId)}/confirm`,
    {
      method: 'POST',
      body: input,
    },
  );
}
