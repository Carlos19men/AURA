import {
  AcademicResourceKind,
  AgentRunStatus,
  ChatMessageRole,
  DocumentErrorCode,
  DocumentPurpose,
  G1ErrorCode,
  LlmErrorCode,
  NotesAnswerStatus,
  NotesImportStatus,
  ResourceValidationScope,
} from '../api/chat-api.types';
import type {
  AgentRun,
  ConsultNotesResponse,
  ConversationDetail,
  ConversationMessage,
  ConversationSummary,
  ImportReference,
  MessageCitation,
  ResourceItem,
  ResourceQueryResponse,
  SendMessageResponse,
  StoredDocument,
} from '../api/chat-api.types';

/** Deferred handle used to pause and later resolve or reject an in-flight POST request. */
export interface DeferredResponse {
  started: Promise<void>;
  resolve: () => void;
  reject: (reason: Error) => void;
}

/** Failure modes supported by {@link FakeChatApi} when sending a message. */
export type FakeSendFailureMode =
  | 'none'
  | 'server-500'
  | 'validation-400'
  | 'not-found-404'
  | 'network-before-persist'
  | 'network-after-persist'
  | 'unauthorized'
  | 'llm-quota-429'
  | 'llm-not-configured-503'
  | 'llm-timeout-504'
  | 'llm-auth-502'
  | 'llm-unavailable-502'
  | 'llm-empty-502'
  | 'agent-execution-500';

/** Failure modes supported by {@link FakeChatApi} when reading a conversation detail. */
export type FakeDetailFailureMode = 'none' | 'network' | 'server-500' | 'unauthorized';

/** Success modes supported by {@link FakeChatApi} when consulting SyncNotes notes. */
export type FakeConsultMode = 'answered' | 'insufficient_evidence' | 'html-safety';

/** Failure modes supported by {@link FakeChatApi} when consulting SyncNotes notes. */
export type FakeConsultFailureMode =
  | 'none'
  | 'unauthorized'
  | 'validation-400'
  | 'forbidden-403'
  | 'not-found-404'
  | 'g1-unavailable-503'
  | 'g1-timeout-504'
  | 'g1-invalid-output-502'
  | 'network';

/** Failure modes supported by {@link FakeChatApi} when uploading a private document. */
export type FakeUploadFailureMode =
  | 'none'
  | 'unauthorized'
  | 'too-large-413'
  | 'unsupported-415'
  | 'signature-422'
  | 'empty-400'
  | 'invalid-filename-400'
  | 'server-500'
  | 'network';

/** Failure modes supported by {@link FakeChatApi} when creating a SyncNotes import. */
export type FakeImportCreateFailureMode =
  | 'none'
  | 'unauthorized'
  | 'validation-400'
  | 'document-not-found-404'
  | 'forbidden-403'
  | 'g1-unavailable-503'
  | 'g1-timeout-504'
  | 'network';

/** Failure modes supported by {@link FakeChatApi} when listing persisted SyncNotes imports. */
export type FakeImportListFailureMode = 'none' | 'unauthorized' | 'server-500' | 'network';

/** Failure modes supported by {@link FakeChatApi} when refreshing a SyncNotes import status. */
export type FakeImportRefreshFailureMode =
  'none' | 'unauthorized' | 'not-found-404' | 'g1-unavailable-503' | 'g1-timeout-504' | 'network';

/** Status outcomes simulated when polling a SyncNotes import status. */
export interface FakeImportRefreshOutcome {
  status: NotesImportStatus;
  materialId?: string | null;
  errorCode?: string | null;
  errorMessage?: string | null;
}

/** Modes supported by {@link FakeChatApi} when querying SyncAcademia institutional resources. */
export type FakeResourcesMode =
  | 'success'
  | 'unverified-warning'
  | 'empty'
  | 'forbidden'
  | 'unavailable'
  | 'timeout'
  | 'validation-400'
  | 'unauthorized'
  | 'html-safety'
  | 'network';

/** Options controlling the in-memory fake chat-api double (tests only). */
export interface FakeChatApiOptions {
  initialConversations?: ConversationDetail[];
  initialImportsByConversation?: Record<string, ImportReference[]>;
}

/** In-memory fetch double implementing the chat-api endpoints used by chat-web. */
export interface FakeChatApi {
  fetch: typeof globalThis.fetch;
  conversations: ConversationDetail[];
  uploadedDocuments: StoredDocument[];
  importsByConversation: Map<string, ImportReference[]>;
  calls: Array<{ url: string; method: string; credentials?: RequestCredentials; body?: unknown }>;
  createConversationPostCount: number;
  sendMessagePostCount: number;
  consultNotesPostCount: number;
  uploadDocumentPostCount: number;
  deleteDocumentCount: number;
  createImportPostCount: number;
  listImportsGetCount: number;
  refreshImportGetCount: number;
  queryResourcesGetCount: number;
  setUnauthorized: (enabled: boolean) => void;
  setNextSendFailure: (mode: FakeSendFailureMode) => void;
  setNextDetailFailure: (mode: FakeDetailFailureMode) => void;
  setNextConsultMode: (mode: FakeConsultMode) => void;
  setNextConsultFailure: (mode: FakeConsultFailureMode) => void;
  setNextUploadFailure: (mode: FakeUploadFailureMode) => void;
  setNextImportCreateFailure: (mode: FakeImportCreateFailureMode) => void;
  setNextImportListFailure: (mode: FakeImportListFailureMode) => void;
  setNextImportRefreshFailure: (mode: FakeImportRefreshFailureMode) => void;
  setNextImportRefreshOutcome: (outcome: FakeImportRefreshOutcome) => void;
  setNextResourcesMode: (mode: FakeResourcesMode) => void;
  replaceConversations: (next: ConversationDetail[]) => void;
  deferNextSend: () => DeferredResponse;
  deferNextConsult: () => DeferredResponse;
  deferNextUpload: () => DeferredResponse;
  deferNextCreateImport: () => DeferredResponse;
  deferNextRefreshImport: () => DeferredResponse;
  deferNextQueryResources: () => DeferredResponse;
}

const OWNER_ID = '00000000-0000-4000-8000-000000000001';

const DEFAULT_FAKE_RESOURCES: ResourceItem[] = [
  {
    resourceId: '00000000-0000-4000-8000-000000000108',
    kind: AcademicResourceKind.LABORATORY,
    name: 'Laboratorio de Computación 1',
    campus: 'Guayana',
    location: 'Módulo B, Piso 1',
    capacity: 30,
    capabilities: ['pc_linux', 'compiladores', 'proyector'],
    weeklyWindows: [
      {
        dayOfWeek: 2,
        startLocalTime: '14:00',
        endLocalTime: '16:00',
        timeZone: 'America/Caracas',
      },
    ],
    conditions: ['Confirmar disponibilidad presencialmente con el encargado del laboratorio.'],
    requiresOnSiteConfirmation: true,
    knownExceptions: [],
    source: {
      sourceId: '00000000-0000-4000-8000-000000000105',
      title: 'Guía referencial de laboratorios (fixture)',
      documentId: 'fixture-library-manual-001',
      version: 1,
      reviewedAt: '2026-01-10T14:00:00.000Z',
      validFrom: '2026-01-01',
      validUntil: '2026-12-31',
      validationScope: ResourceValidationScope.PROJECT_REVIEW,
    },
  },
  {
    resourceId: '00000000-0000-4000-8000-000000000104',
    kind: AcademicResourceKind.LIBRARY,
    name: 'Biblioteca Central',
    campus: 'Guayana',
    location: 'Edificio de Biblioteca, Campus Principal',
    capacity: 120,
    capabilities: ['consulta_sala', 'prestamo_libros', 'wifi'],
    weeklyWindows: [
      {
        dayOfWeek: 1,
        startLocalTime: '08:00',
        endLocalTime: '18:00',
        timeZone: 'America/Caracas',
      },
    ],
    conditions: ['Presentar carnet institucional vigente.'],
    requiresOnSiteConfirmation: true,
    knownExceptions: [],
    source: {
      sourceId: '00000000-0000-4000-8000-000000000105',
      title: 'Guía referencial de servicios de biblioteca (fixture)',
      documentId: 'fixture-library-manual-001',
      version: 2,
      reviewedAt: '2026-01-10T14:00:00.000Z',
      validFrom: '2026-01-01',
      validUntil: '2026-12-31',
      validationScope: ResourceValidationScope.INSTITUTIONAL_DOCUMENT,
    },
  },
];

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function toSummary(detail: ConversationDetail): ConversationSummary {
  return {
    id: detail.id,
    ownerId: detail.ownerId,
    title: detail.title,
    createdAt: detail.createdAt,
    updatedAt: detail.updatedAt,
  };
}

/** Creates an in-memory fetch double for chat-web unit and view tests. */
export function createFakeChatApi(options: FakeChatApiOptions = {}): FakeChatApi {
  const conversations: ConversationDetail[] = (options.initialConversations ?? []).map((conv) => ({
    ...conv,
    messages: conv.messages.map((message) => ({ ...message })),
  }));
  const uploadedDocuments: StoredDocument[] = [];
  const importsByConversation = new Map<string, ImportReference[]>();
  if (options.initialImportsByConversation) {
    for (const [conversationId, items] of Object.entries(options.initialImportsByConversation)) {
      importsByConversation.set(
        conversationId,
        items.map((item) => ({ ...item })),
      );
    }
  }
  const calls: FakeChatApi['calls'] = [];

  let unauthorized = false;
  let nextSendFailure: FakeSendFailureMode = 'none';
  let nextDetailFailure: FakeDetailFailureMode = 'none';
  let nextConsultMode: FakeConsultMode = 'answered';
  let nextConsultFailure: FakeConsultFailureMode = 'none';
  let nextUploadFailure: FakeUploadFailureMode = 'none';
  let nextImportCreateFailure: FakeImportCreateFailureMode = 'none';
  let nextImportListFailure: FakeImportListFailureMode = 'none';
  let nextImportRefreshFailure: FakeImportRefreshFailureMode = 'none';
  let nextImportRefreshOutcome: FakeImportRefreshOutcome = {
    status: NotesImportStatus.SUCCEEDED,
  };
  let nextResourcesMode: FakeResourcesMode = 'success';
  let pendingDeferred: {
    notifyStarted: () => void;
    gate: Promise<void>;
  } | null = null;
  let pendingConsultDeferred: {
    notifyStarted: () => void;
    gate: Promise<void>;
  } | null = null;
  let pendingUploadDeferred: {
    notifyStarted: () => void;
    gate: Promise<void>;
  } | null = null;
  let pendingCreateImportDeferred: {
    notifyStarted: () => void;
    gate: Promise<void>;
  } | null = null;
  let pendingRefreshImportDeferred: {
    notifyStarted: () => void;
    gate: Promise<void>;
  } | null = null;
  let pendingQueryResourcesDeferred: {
    notifyStarted: () => void;
    gate: Promise<void>;
  } | null = null;
  let nextConversationNumber = 1;
  let nextMessageNumber = 1;
  let nextRunNumber = 1;
  let nextDocumentNumber = 1;
  let nextImportNumber = 1;

  const api: FakeChatApi = {
    conversations,
    uploadedDocuments,
    importsByConversation,
    calls,
    createConversationPostCount: 0,
    sendMessagePostCount: 0,
    consultNotesPostCount: 0,
    uploadDocumentPostCount: 0,
    deleteDocumentCount: 0,
    createImportPostCount: 0,
    listImportsGetCount: 0,
    refreshImportGetCount: 0,
    queryResourcesGetCount: 0,
    setUnauthorized(enabled) {
      unauthorized = enabled;
    },
    setNextSendFailure(mode) {
      nextSendFailure = mode;
    },
    setNextDetailFailure(mode) {
      nextDetailFailure = mode;
    },
    setNextConsultMode(mode) {
      nextConsultMode = mode;
    },
    setNextConsultFailure(mode) {
      nextConsultFailure = mode;
    },
    setNextUploadFailure(mode) {
      nextUploadFailure = mode;
    },
    setNextImportCreateFailure(mode) {
      nextImportCreateFailure = mode;
    },
    setNextImportListFailure(mode) {
      nextImportListFailure = mode;
    },
    setNextImportRefreshFailure(mode) {
      nextImportRefreshFailure = mode;
    },
    setNextImportRefreshOutcome(outcome) {
      nextImportRefreshOutcome = outcome;
    },
    setNextResourcesMode(mode) {
      nextResourcesMode = mode;
    },
    replaceConversations(next) {
      conversations.splice(
        0,
        conversations.length,
        ...next.map((conv) => ({
          ...conv,
          messages: conv.messages.map((message) => ({ ...message })),
        })),
      );
      const nextIds = new Set(next.map((conv) => conv.id));
      for (const existingConvId of Array.from(importsByConversation.keys())) {
        if (!nextIds.has(existingConvId)) {
          importsByConversation.delete(existingConvId);
        }
      }
    },
    deferNextSend() {
      let notifyStarted!: () => void;
      let resolveGate!: () => void;
      let rejectGate!: (reason: Error) => void;

      const started = new Promise<void>((resolve) => {
        notifyStarted = resolve;
      });
      const gate = new Promise<void>((resolve, reject) => {
        resolveGate = resolve;
        rejectGate = reject;
      });

      pendingDeferred = { notifyStarted, gate };

      return {
        started,
        resolve: resolveGate,
        reject: rejectGate,
      };
    },
    deferNextConsult() {
      let notifyStarted!: () => void;
      let resolveGate!: () => void;
      let rejectGate!: (reason: Error) => void;

      const started = new Promise<void>((resolve) => {
        notifyStarted = resolve;
      });
      const gate = new Promise<void>((resolve, reject) => {
        resolveGate = resolve;
        rejectGate = reject;
      });

      pendingConsultDeferred = { notifyStarted, gate };

      return {
        started,
        resolve: resolveGate,
        reject: rejectGate,
      };
    },
    deferNextUpload() {
      let notifyStarted!: () => void;
      let resolveGate!: () => void;
      let rejectGate!: (reason: Error) => void;

      const started = new Promise<void>((resolve) => {
        notifyStarted = resolve;
      });
      const gate = new Promise<void>((resolve, reject) => {
        resolveGate = resolve;
        rejectGate = reject;
      });

      pendingUploadDeferred = { notifyStarted, gate };

      return {
        started,
        resolve: resolveGate,
        reject: rejectGate,
      };
    },
    deferNextCreateImport() {
      let notifyStarted!: () => void;
      let resolveGate!: () => void;
      let rejectGate!: (reason: Error) => void;

      const started = new Promise<void>((resolve) => {
        notifyStarted = resolve;
      });
      const gate = new Promise<void>((resolve, reject) => {
        resolveGate = resolve;
        rejectGate = reject;
      });

      pendingCreateImportDeferred = { notifyStarted, gate };

      return {
        started,
        resolve: resolveGate,
        reject: rejectGate,
      };
    },
    deferNextRefreshImport() {
      let notifyStarted!: () => void;
      let resolveGate!: () => void;
      let rejectGate!: (reason: Error) => void;

      const started = new Promise<void>((resolve) => {
        notifyStarted = resolve;
      });
      const gate = new Promise<void>((resolve, reject) => {
        resolveGate = resolve;
        rejectGate = reject;
      });

      pendingRefreshImportDeferred = { notifyStarted, gate };

      return {
        started,
        resolve: resolveGate,
        reject: rejectGate,
      };
    },
    deferNextQueryResources() {
      let notifyStarted!: () => void;
      let resolveGate!: () => void;
      let rejectGate!: (reason: Error) => void;

      const started = new Promise<void>((resolve) => {
        notifyStarted = resolve;
      });
      const gate = new Promise<void>((resolve, reject) => {
        resolveGate = resolve;
        rejectGate = reject;
      });

      pendingQueryResourcesDeferred = { notifyStarted, gate };

      return {
        started,
        resolve: resolveGate,
        reject: rejectGate,
      };
    },
    async fetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      const method = (init?.method ?? 'GET').toUpperCase();
      const parsedBody: unknown =
        typeof init?.body === 'string'
          ? JSON.parse(init.body)
          : init?.body instanceof FormData
            ? init.body
            : undefined;

      calls.push({ url, method, credentials: init?.credentials, body: parsedBody });

      if (unauthorized) {
        return jsonResponse(
          { code: 'SESSION_EXPIRED', message: 'Authentication session has expired.' },
          401,
        );
      }

      if (method === 'GET' && url === '/api/conversations') {
        const ordered = [...conversations].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
        return jsonResponse(ordered.map(toSummary));
      }

      const managedId = /^\/api\/conversations\/([^/]+)$/.exec(url)?.[1];
      const managed = conversations.find((item) => item.id === managedId);
      if (managed && method === 'PATCH') {
        managed.title = (JSON.parse(String(init?.body)) as { title: string }).title;
        return jsonResponse(toSummary(managed));
      }
      if (managed && method === 'DELETE') {
        conversations.splice(conversations.indexOf(managed), 1);
        return new Response(null, { status: 204 });
      }
      if (method === 'POST' && url.endsWith('/messages/stop')) {
        return new Response(null, { status: 204 });
      }

      if (method === 'POST' && url === '/api/conversations') {
        api.createConversationPostCount += 1;
        const now = new Date().toISOString();
        const created: ConversationDetail = {
          id: `conv-created-${nextConversationNumber++}`,
          ownerId: OWNER_ID,
          title: null,
          createdAt: now,
          updatedAt: now,
          messages: [],
        };
        conversations.unshift(created);
        return jsonResponse(toSummary(created), 201);
      }

      const detailMatch = /^\/api\/conversations\/([^/]+)$/.exec(url);
      if (method === 'GET' && detailMatch) {
        const detailFailure = nextDetailFailure;
        nextDetailFailure = 'none';

        if (detailFailure === 'network') {
          throw new TypeError('Failed to fetch');
        }
        if (detailFailure === 'server-500') {
          return jsonResponse({ code: 'INTERNAL_ERROR', message: 'Unexpected server error.' }, 500);
        }
        if (detailFailure === 'unauthorized') {
          return jsonResponse(
            { code: 'SESSION_EXPIRED', message: 'Authentication session has expired.' },
            401,
          );
        }

        const id = decodeURIComponent(detailMatch[1]);
        const found = conversations.find((conv) => conv.id === id);
        if (!found) {
          return jsonResponse(
            { code: 'CONVERSATION_NOT_FOUND', message: 'Conversation was not found.' },
            404,
          );
        }
        return jsonResponse({
          ...found,
          messages: [...found.messages].sort((a, b) => a.sequence - b.sequence),
        });
      }

      const messagesMatch = /^\/api\/conversations\/([^/]+)\/messages$/.exec(url);
      if (method === 'POST' && messagesMatch) {
        api.sendMessagePostCount += 1;
        const id = decodeURIComponent(messagesMatch[1]);
        const found = conversations.find((conv) => conv.id === id);
        const failure = nextSendFailure;
        nextSendFailure = 'none';

        if (pendingDeferred) {
          const deferred = pendingDeferred;
          pendingDeferred = null;
          deferred.notifyStarted();
          await deferred.gate;
        }

        if (failure === 'unauthorized') {
          return jsonResponse(
            { code: 'SESSION_EXPIRED', message: 'Authentication session has expired.' },
            401,
          );
        }

        if (failure === 'validation-400') {
          return jsonResponse(
            {
              code: 'CONVERSATION_VALIDATION_ERROR',
              message: 'Request payload validation failed.',
            },
            400,
          );
        }

        if (failure === 'not-found-404') {
          return jsonResponse(
            { code: 'CONVERSATION_NOT_FOUND', message: 'Conversation was not found.' },
            404,
          );
        }

        if (failure === 'server-500') {
          return jsonResponse({ code: 'INTERNAL_ERROR', message: 'Unexpected server error.' }, 500);
        }

        if (failure === 'network-before-persist') {
          throw new TypeError('Failed to fetch');
        }

        if (!found) {
          return jsonResponse(
            { code: 'CONVERSATION_NOT_FOUND', message: 'Conversation was not found.' },
            404,
          );
        }

        const content =
          typeof parsedBody === 'object' &&
          parsedBody !== null &&
          typeof (parsedBody as Record<string, unknown>).content === 'string'
            ? ((parsedBody as Record<string, unknown>).content as string).trim()
            : '';

        if (!content) {
          return jsonResponse(
            {
              code: 'CONVERSATION_VALIDATION_ERROR',
              message: 'Request payload validation failed.',
            },
            400,
          );
        }

        const maxSequence = found.messages.reduce(
          (max, message) => (message.sequence > max ? message.sequence : max),
          0,
        );
        const now = new Date().toISOString();
        const userMessage: ConversationMessage = {
          id: `msg-created-${nextMessageNumber++}`,
          conversationId: found.id,
          role: ChatMessageRole.USER,
          content,
          sequence: maxSequence + 1,
          createdAt: now,
        };
        found.messages.push(userMessage);
        found.updatedAt = now;

        const runId = `run-created-${nextRunNumber++}`;
        const llmFailureMap: Partial<
          Record<FakeSendFailureMode, { status: number; code: string; message: string }>
        > = {
          'llm-quota-429': {
            status: 429,
            code: LlmErrorCode.LLM_QUOTA_EXCEEDED,
            message: 'The AI assistant quota has been exhausted. Please try again later.',
          },
          'llm-not-configured-503': {
            status: 503,
            code: LlmErrorCode.LLM_NOT_CONFIGURED,
            message: 'The AI assistant provider is not configured on the server.',
          },
          'llm-timeout-504': {
            status: 504,
            code: LlmErrorCode.LLM_TIMEOUT,
            message: 'The AI assistant took too long to respond. Please try again.',
          },
          'llm-auth-502': {
            status: 502,
            code: LlmErrorCode.LLM_PROVIDER_AUTH_ERROR,
            message: 'The AI assistant provider rejected the server credentials.',
          },
          'llm-unavailable-502': {
            status: 502,
            code: LlmErrorCode.LLM_PROVIDER_UNAVAILABLE,
            message:
              'The AI assistant provider is temporarily unavailable. Please try again later.',
          },
          'llm-empty-502': {
            status: 502,
            code: LlmErrorCode.LLM_EMPTY_RESPONSE,
            message: 'The AI assistant returned an empty response. Please rephrase and try again.',
          },
          'agent-execution-500': {
            status: 500,
            code: LlmErrorCode.AGENT_EXECUTION_FAILED,
            message: 'The assistant failed to complete the request. Please try again.',
          },
        };

        const llmFailure = llmFailureMap[failure];
        if (llmFailure) {
          return jsonResponse(
            {
              code: llmFailure.code,
              message: llmFailure.message,
              details: { agentRunId: runId },
            },
            llmFailure.status,
          );
        }

        const assistantMessage: ConversationMessage = {
          id: `msg-created-${nextMessageNumber++}`,
          conversationId: found.id,
          role: ChatMessageRole.ASSISTANT,
          content: `Respuesta de AURA: ${content}`,
          sequence: maxSequence + 2,
          createdAt: now,
        };
        found.messages.push(assistantMessage);

        if (failure === 'network-after-persist') {
          throw new TypeError('Failed to fetch');
        }

        const agentRun: AgentRun = {
          id: runId,
          conversationId: found.id,
          status: AgentRunStatus.SUCCEEDED,
          startedAt: now,
          finishedAt: now,
          errorCode: null,
          createdAt: now,
        };
        const envelope: SendMessageResponse = {
          userMessage,
          assistantMessage,
          agentRun,
        };

        return jsonResponse(envelope, 201);
      }

      const consultMatch = /^\/api\/conversations\/([^/]+)\/g1\/syncnotes\/consultations$/.exec(
        url,
      );
      if (method === 'POST' && consultMatch) {
        api.consultNotesPostCount += 1;
        const id = decodeURIComponent(consultMatch[1]);
        const found = conversations.find((conv) => conv.id === id);
        const failure = nextConsultFailure;
        nextConsultFailure = 'none';
        const mode = nextConsultMode;
        nextConsultMode = 'answered';

        if (pendingConsultDeferred) {
          const deferred = pendingConsultDeferred;
          pendingConsultDeferred = null;
          deferred.notifyStarted();
          await deferred.gate;
        }

        if (failure === 'unauthorized') {
          return jsonResponse(
            { code: 'SESSION_EXPIRED', message: 'Authentication session has expired.' },
            401,
          );
        }
        if (failure === 'validation-400') {
          return jsonResponse(
            {
              code: 'CONVERSATION_VALIDATION_ERROR',
              message: 'Request payload validation failed.',
            },
            400,
          );
        }
        if (failure === 'forbidden-403') {
          return jsonResponse(
            {
              code: G1ErrorCode.G1_UPSTREAM_ERROR,
              message: 'The Grupo 1 service rejected the operation.',
              details: { upstreamCode: 'ACCESS_DENIED' },
            },
            403,
          );
        }
        if (failure === 'not-found-404') {
          return jsonResponse(
            { code: 'CONVERSATION_NOT_FOUND', message: 'Conversation was not found.' },
            404,
          );
        }
        if (failure === 'g1-unavailable-503') {
          return jsonResponse(
            {
              code: G1ErrorCode.G1_UPSTREAM_UNAVAILABLE,
              message: 'The Grupo 1 service is temporarily unreachable.',
            },
            503,
          );
        }
        if (failure === 'g1-timeout-504') {
          return jsonResponse(
            {
              code: G1ErrorCode.G1_UPSTREAM_TIMEOUT,
              message: 'The Grupo 1 service did not respond within the configured timeout.',
            },
            504,
          );
        }
        if (failure === 'g1-invalid-output-502') {
          return jsonResponse(
            {
              code: G1ErrorCode.G1_INVALID_OUTPUT,
              message: 'Grupo 1 returned an invalid response payload.',
            },
            502,
          );
        }
        if (failure === 'network') {
          throw new TypeError('Failed to fetch');
        }

        if (!found) {
          return jsonResponse(
            { code: 'CONVERSATION_NOT_FOUND', message: 'Conversation was not found.' },
            404,
          );
        }

        const question =
          typeof parsedBody === 'object' &&
          parsedBody !== null &&
          typeof (parsedBody as Record<string, unknown>).question === 'string'
            ? ((parsedBody as Record<string, unknown>).question as string).trim()
            : '';

        if (!question) {
          return jsonResponse(
            {
              code: 'CONVERSATION_VALIDATION_ERROR',
              message: 'Request payload validation failed.',
            },
            400,
          );
        }

        const maxSequence = found.messages.reduce(
          (max, message) => (message.sequence > max ? message.sequence : max),
          0,
        );
        const now = new Date().toISOString();
        const userMessage: ConversationMessage = {
          id: `msg-created-${nextMessageNumber++}`,
          conversationId: found.id,
          role: ChatMessageRole.USER,
          content: question,
          sequence: maxSequence + 1,
          answerStatus: null,
          citations: null,
          limitations: null,
          createdAt: now,
        };

        let answerStatus: string = NotesAnswerStatus.ANSWERED;
        let answer = `Según tus apuntes: ${question}`;
        let citations: MessageCitation[] = [
          {
            materialId: '33333333-3333-4333-8333-333333333331',
            fragmentId: '44444444-4444-4444-8444-444444444441',
            versionNumber: 1,
            title: 'Apuntes Nube - Unidad 2',
            subjectId: 'INF-101',
            periodId: '2026-1',
            locator: 'página 4',
            excerpt: 'Serverless delega la gestión de servidores al proveedor cloud.',
            documentId: 'doc-nube-01',
          },
        ];
        let limitations: string[] = [];

        if (mode === 'insufficient_evidence') {
          answerStatus = NotesAnswerStatus.INSUFFICIENT_EVIDENCE;
          answer = 'No se encontró evidencia suficiente en tus apuntes autorizados.';
          citations = [];
          limitations = ['No hay fragmentos relevantes para responder la pregunta.'];
        } else if (mode === 'html-safety') {
          answer = 'Extracto literal con <b>etiquetas</b>.';
          citations = [
            {
              materialId: '33333333-3333-4333-8333-333333333399',
              title: '<script>alert("xss")</script> Apunte seguro',
              locator: 'página 1',
              excerpt: '<img src=x onerror=alert(1)> texto literal',
              url: 'javascript:alert(1)',
            },
          ];
          limitations = ['<em>Limitación literal</em>'];
        }

        const assistantMessage: ConversationMessage = {
          id: `msg-created-${nextMessageNumber++}`,
          conversationId: found.id,
          role: ChatMessageRole.ASSISTANT,
          content: answer,
          sequence: maxSequence + 2,
          answerStatus,
          citations,
          limitations,
          createdAt: now,
        };

        found.messages.push(userMessage, assistantMessage);
        found.updatedAt = now;

        const envelope: ConsultNotesResponse = {
          userMessage,
          assistantMessage,
        };
        return jsonResponse(envelope, 201);
      }

      if (method === 'POST' && url === '/api/documents') {
        api.uploadDocumentPostCount += 1;
        const failure = nextUploadFailure;
        nextUploadFailure = 'none';

        if (pendingUploadDeferred) {
          const deferred = pendingUploadDeferred;
          pendingUploadDeferred = null;
          deferred.notifyStarted();
          await deferred.gate;
        }

        if (failure === 'unauthorized') {
          return jsonResponse(
            { code: 'SESSION_EXPIRED', message: 'Authentication session has expired.' },
            401,
          );
        }
        if (failure === 'too-large-413') {
          return jsonResponse(
            {
              code: DocumentErrorCode.DOCUMENT_TOO_LARGE,
              message: 'Uploaded file exceeds the maximum allowed document size.',
            },
            413,
          );
        }
        if (failure === 'unsupported-415') {
          return jsonResponse(
            {
              code: DocumentErrorCode.DOCUMENT_UNSUPPORTED_MEDIA_TYPE,
              message: 'Only PDF (.pdf) and Excel (.xlsx) documents are supported.',
            },
            415,
          );
        }
        if (failure === 'signature-422') {
          return jsonResponse(
            {
              code: DocumentErrorCode.DOCUMENT_SIGNATURE_MISMATCH,
              message:
                'Uploaded file content signature or MIME type does not match its declared extension.',
            },
            422,
          );
        }
        if (failure === 'empty-400') {
          return jsonResponse(
            {
              code: DocumentErrorCode.DOCUMENT_EMPTY,
              message: 'Uploaded file must not be empty.',
            },
            400,
          );
        }
        if (failure === 'invalid-filename-400') {
          return jsonResponse(
            {
              code: DocumentErrorCode.DOCUMENT_INVALID_FILENAME,
              message:
                'Uploaded filename is invalid or contains disallowed path or control characters.',
            },
            400,
          );
        }
        if (failure === 'server-500') {
          return jsonResponse(
            {
              code: DocumentErrorCode.DOCUMENT_STORAGE_ERROR,
              message: 'Failed to store or retrieve the private document securely.',
            },
            500,
          );
        }
        if (failure === 'network') {
          throw new TypeError('Failed to fetch');
        }

        const formData = init?.body instanceof FormData ? init.body : null;
        const fileEntry = formData?.get('file');
        const purposeEntry = formData?.get('purpose');

        if (!(fileEntry instanceof File)) {
          return jsonResponse(
            {
              code: DocumentErrorCode.DOCUMENT_REQUIRED,
              message: 'A file must be uploaded in the "file" multipart field.',
            },
            400,
          );
        }

        const lowerName = fileEntry.name.toLowerCase();
        const isPdf = lowerName.endsWith('.pdf');
        const isXlsx = lowerName.endsWith('.xlsx');
        if (!isPdf && !isXlsx) {
          return jsonResponse(
            {
              code: DocumentErrorCode.DOCUMENT_UNSUPPORTED_MEDIA_TYPE,
              message: 'Only PDF (.pdf) and Excel (.xlsx) documents are supported.',
            },
            415,
          );
        }

        const purpose =
          typeof purposeEntry === 'string' && purposeEntry.trim().length > 0
            ? (purposeEntry.trim() as DocumentPurpose)
            : DocumentPurpose.STUDY;
        const docNumber = nextDocumentNumber++;
        const createdAt = '2026-12-28T16:00:00.000Z';
        const expiresAt = '2027-01-27T16:00:00.000Z';
        const stored: StoredDocument = {
          documentId: `550e8400-e29b-41d4-a716-44665544000${docNumber}`,
          fileName: fileEntry.name,
          mediaType: isPdf
            ? 'application/pdf'
            : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          extension: isPdf ? '.pdf' : '.xlsx',
          sizeBytes: fileEntry.size,
          checksumSha256: 'a'.repeat(64),
          purpose,
          createdAt,
          expiresAt,
        };
        uploadedDocuments.push(stored);
        return jsonResponse(stored, 201);
      }

      if (method === 'GET' && /^\/api\/documents(\?|$)/.test(url)) {
        const items = uploadedDocuments.map((doc) => ({
          ...doc,
          status: 'available',
        }));
        return jsonResponse({ items, nextCursor: null }, 200);
      }

      const deleteDocumentMatch = /^\/api\/documents\/([^/]+)$/.exec(url);
      if (method === 'DELETE' && deleteDocumentMatch) {
        api.deleteDocumentCount += 1;
        const documentId = decodeURIComponent(deleteDocumentMatch[1]);
        const index = uploadedDocuments.findIndex((doc) => doc.documentId === documentId);
        if (index === -1) {
          return jsonResponse(
            { code: DocumentErrorCode.DOCUMENT_NOT_FOUND, message: 'Document was not found.' },
            404,
          );
        }
        uploadedDocuments.splice(index, 1);
        return new Response(null, { status: 204 });
      }

      const importsRouteMatch = /^\/api\/conversations\/([^/]+)\/g1\/syncnotes\/imports$/.exec(url);
      if (method === 'GET' && importsRouteMatch) {
        api.listImportsGetCount += 1;
        const failure = nextImportListFailure;
        nextImportListFailure = 'none';

        if (failure === 'unauthorized') {
          return jsonResponse(
            { code: 'SESSION_EXPIRED', message: 'Authentication session has expired.' },
            401,
          );
        }
        if (failure === 'server-500') {
          return jsonResponse({ code: 'INTERNAL_ERROR', message: 'Unexpected server error.' }, 500);
        }
        if (failure === 'network') {
          throw new TypeError('Failed to fetch');
        }

        const conversationId = decodeURIComponent(importsRouteMatch[1]);
        const found = conversations.find((conv) => conv.id === conversationId);
        if (!found) {
          return jsonResponse(
            { code: 'CONVERSATION_NOT_FOUND', message: 'Conversation was not found.' },
            404,
          );
        }

        const items = [...(importsByConversation.get(conversationId) ?? [])].sort((left, right) =>
          right.createdAt.localeCompare(left.createdAt),
        );
        return jsonResponse(items, 200);
      }

      if (method === 'POST' && importsRouteMatch) {
        api.createImportPostCount += 1;
        const conversationId = decodeURIComponent(importsRouteMatch[1]);
        const failure = nextImportCreateFailure;
        nextImportCreateFailure = 'none';

        if (pendingCreateImportDeferred) {
          const deferred = pendingCreateImportDeferred;
          pendingCreateImportDeferred = null;
          deferred.notifyStarted();
          await deferred.gate;
        }

        if (failure === 'unauthorized') {
          return jsonResponse(
            { code: 'SESSION_EXPIRED', message: 'Authentication session has expired.' },
            401,
          );
        }
        if (failure === 'validation-400') {
          return jsonResponse(
            {
              code: 'CONVERSATION_VALIDATION_ERROR',
              message: 'Request payload validation failed.',
            },
            400,
          );
        }
        if (failure === 'document-not-found-404') {
          return jsonResponse(
            {
              code: DocumentErrorCode.DOCUMENT_NOT_FOUND,
              message: 'Document was not found.',
            },
            404,
          );
        }
        if (failure === 'forbidden-403') {
          return jsonResponse(
            {
              code: G1ErrorCode.G1_UPSTREAM_ERROR,
              message: 'The Grupo 1 service rejected the operation.',
            },
            403,
          );
        }
        if (failure === 'g1-unavailable-503') {
          return jsonResponse(
            {
              code: G1ErrorCode.G1_UPSTREAM_UNAVAILABLE,
              message: 'The Grupo 1 service is temporarily unreachable.',
            },
            503,
          );
        }
        if (failure === 'g1-timeout-504') {
          return jsonResponse(
            {
              code: G1ErrorCode.G1_UPSTREAM_TIMEOUT,
              message: 'The Grupo 1 service did not respond within the configured timeout.',
            },
            504,
          );
        }
        if (failure === 'network') {
          throw new TypeError('Failed to fetch');
        }

        const found = conversations.find((conv) => conv.id === conversationId);
        if (!found) {
          return jsonResponse(
            { code: 'CONVERSATION_NOT_FOUND', message: 'Conversation was not found.' },
            404,
          );
        }

        const bodyObj =
          typeof parsedBody === 'object' && parsedBody !== null
            ? (parsedBody as Record<string, unknown>)
            : {};
        const documentId = typeof bodyObj.documentId === 'string' ? bodyObj.documentId.trim() : '';
        const subjectId = typeof bodyObj.subjectId === 'string' ? bodyObj.subjectId.trim() : '';
        const periodId = typeof bodyObj.periodId === 'string' ? bodyObj.periodId.trim() : '';

        if (!documentId || !subjectId || !periodId) {
          return jsonResponse(
            {
              code: 'CONVERSATION_VALIDATION_ERROR',
              message: 'Request payload validation failed.',
            },
            400,
          );
        }

        const matchedDoc = uploadedDocuments.find((doc) => doc.documentId === documentId);
        const importSeq = nextImportNumber++;
        const now = new Date(
          Date.parse('2026-12-28T17:00:00.000Z') + importSeq * 1000,
        ).toISOString();
        const operationId = `op-syncnotes-${importSeq}`;
        const created: ImportReference = {
          importId: `8a1c3f40-51a4-4f6a-8c3e-6b4e93db100${importSeq}`,
          documentId,
          documentName: matchedDoc?.fileName ?? 'apuntes-privados.pdf',
          operationId,
          statusUrl: `/api/v1/syncnotes/operations/${operationId}`,
          materialId: `mat-syncnotes-${importSeq}`,
          status: NotesImportStatus.QUEUED,
          errorCode: null,
          errorMessage: null,
          expiresAt: '2027-01-05T17:00:00.000Z',
          createdAt: now,
          updatedAt: now,
        };

        const existingList = importsByConversation.get(conversationId) ?? [];
        existingList.unshift(created);
        importsByConversation.set(conversationId, existingList);
        return jsonResponse(created, 201);
      }

      const importStatusMatch =
        /^\/api\/conversations\/([^/]+)\/g1\/syncnotes\/imports\/([^/]+)\/status$/.exec(url);
      if (method === 'GET' && importStatusMatch) {
        api.refreshImportGetCount += 1;
        const conversationId = decodeURIComponent(importStatusMatch[1]);
        const importId = decodeURIComponent(importStatusMatch[2]);
        const failure = nextImportRefreshFailure;
        nextImportRefreshFailure = 'none';

        if (pendingRefreshImportDeferred) {
          const deferred = pendingRefreshImportDeferred;
          pendingRefreshImportDeferred = null;
          deferred.notifyStarted();
          await deferred.gate;
        }

        if (failure === 'unauthorized') {
          return jsonResponse(
            { code: 'SESSION_EXPIRED', message: 'Authentication session has expired.' },
            401,
          );
        }
        if (failure === 'not-found-404') {
          return jsonResponse(
            { code: 'IMPORT_NOT_FOUND', message: 'Import reference was not found.' },
            404,
          );
        }
        if (failure === 'g1-unavailable-503') {
          return jsonResponse(
            {
              code: G1ErrorCode.G1_UPSTREAM_UNAVAILABLE,
              message: 'The Grupo 1 service is temporarily unreachable.',
            },
            503,
          );
        }
        if (failure === 'g1-timeout-504') {
          return jsonResponse(
            {
              code: G1ErrorCode.G1_UPSTREAM_TIMEOUT,
              message: 'The Grupo 1 service did not respond within the configured timeout.',
            },
            504,
          );
        }
        if (failure === 'network') {
          throw new TypeError('Failed to fetch');
        }

        const list = importsByConversation.get(conversationId) ?? [];
        const index = list.findIndex((item) => item.importId === importId);
        if (index === -1) {
          return jsonResponse(
            { code: 'IMPORT_NOT_FOUND', message: 'Import reference was not found.' },
            404,
          );
        }

        const current = list[index];
        const outcome = nextImportRefreshOutcome;
        const updated: ImportReference = {
          ...current,
          status: outcome.status,
          materialId: outcome.materialId !== undefined ? outcome.materialId : current.materialId,
          errorCode:
            outcome.status === NotesImportStatus.FAILED
              ? (outcome.errorCode ?? 'INGESTION_ERROR')
              : null,
          errorMessage:
            outcome.status === NotesImportStatus.FAILED
              ? (outcome.errorMessage ?? 'No se pudo procesar el archivo en SyncNotes.')
              : null,
          updatedAt: new Date().toISOString(),
        };
        list[index] = updated;
        importsByConversation.set(conversationId, list);
        return jsonResponse(updated, 200);
      }

      const parsedUrl = new URL(url, 'http://localhost');
      if (
        method === 'GET' &&
        (parsedUrl.pathname === '/api/g1/syncacademia/resources' ||
          parsedUrl.pathname === '/g1/syncacademia/resources')
      ) {
        api.queryResourcesGetCount += 1;
        const mode = nextResourcesMode;
        nextResourcesMode = 'success';

        if (pendingQueryResourcesDeferred) {
          const deferred = pendingQueryResourcesDeferred;
          pendingQueryResourcesDeferred = null;
          deferred.notifyStarted();
          await deferred.gate;
        }

        if (mode === 'unauthorized') {
          return jsonResponse(
            { code: 'SESSION_EXPIRED', message: 'Authentication session has expired.' },
            401,
          );
        }
        if (mode === 'validation-400') {
          return jsonResponse(
            {
              code: G1ErrorCode.G1_INVALID_INPUT,
              message:
                'The arguments provided for the Grupo 1 operation failed contract validation.',
            },
            400,
          );
        }
        if (mode === 'forbidden') {
          return jsonResponse(
            {
              code: G1ErrorCode.G1_UPSTREAM_ERROR,
              message: 'The Grupo 1 service rejected the operation.',
              details: { upstreamCode: 'ACCESS_DENIED' },
            },
            403,
          );
        }
        if (mode === 'unavailable') {
          return jsonResponse(
            {
              code: G1ErrorCode.G1_UPSTREAM_UNAVAILABLE,
              message: 'The Grupo 1 service is temporarily unreachable.',
            },
            503,
          );
        }
        if (mode === 'timeout') {
          return jsonResponse(
            {
              code: G1ErrorCode.G1_UPSTREAM_TIMEOUT,
              message: 'The Grupo 1 service did not respond within the configured timeout.',
            },
            504,
          );
        }
        if (mode === 'network') {
          throw new TypeError('Failed to fetch');
        }
        if (mode === 'empty') {
          const emptyPayload: ResourceQueryResponse = {
            data: {
              items: [],
              page: { nextCursor: null },
            },
            meta: {
              requestId: 'req-fake-res-empty',
              generatedAt: '2026-12-28T17:40:00.000Z',
              completeness: 'complete',
              warnings: [],
              missingFields: [],
            },
          };
          return jsonResponse(emptyPayload, 200);
        }

        if (mode === 'html-safety') {
          const xssPayload: ResourceQueryResponse = {
            data: {
              items: [
                {
                  ...DEFAULT_FAKE_RESOURCES[0],
                  name: '<script>alert("xss")</script> Lab Seguro',
                  conditions: ['<img src=x onerror=alert(1)> Confirmar en sitio.'],
                  source: {
                    ...DEFAULT_FAKE_RESOURCES[0].source,
                    title: '<b>Guía literal</b> sin HTML',
                  },
                },
              ],
              page: { nextCursor: null },
            },
            meta: {
              requestId: 'req-fake-res-xss',
              generatedAt: '2026-12-28T17:40:00.000Z',
              completeness: 'complete',
              warnings: [],
              missingFields: [],
            },
          };
          return jsonResponse(xssPayload, 200);
        }

        const kindParam = parsedUrl.searchParams.get('kind');
        const campusParam = parsedUrl.searchParams.get('campus')?.toLowerCase();
        const capabilityParam = parsedUrl.searchParams.get('capability')?.toLowerCase();

        const filtered = DEFAULT_FAKE_RESOURCES.filter((item) => {
          if (kindParam && item.kind !== kindParam) {
            return false;
          }
          if (campusParam && !item.campus.toLowerCase().includes(campusParam)) {
            return false;
          }
          if (
            capabilityParam &&
            !item.capabilities.some((cap) => cap.toLowerCase().includes(capabilityParam))
          ) {
            return false;
          }
          return true;
        });

        const warnings = mode === 'unverified-warning' ? ['UNVERIFIED_SOURCE'] : [];
        const payload: ResourceQueryResponse = {
          data: {
            items: filtered,
            page: { nextCursor: null },
          },
          meta: {
            requestId: 'req-fake-res-ok',
            generatedAt: '2026-12-28T17:40:00.000Z',
            completeness: warnings.length > 0 ? 'partial' : 'complete',
            warnings,
            missingFields: warnings.length > 0 ? ['source'] : [],
          },
        };
        return jsonResponse(payload, 200);
      }

      if (method === 'GET' && url === '/api/g1/syncacademia/catalog') {
        const subject = (subjectId: string, name: string, periodId: string) => ({
          subjectId,
          name,
          periodId,
        });
        const period = (periodId: string, name: string) => ({ periodId, name, status: 'ACTIVE' });
        return jsonResponse(
          {
            data: {
              subjects: [
                subject('INF-101', 'Algoritmos y Programación', '2026-1'),
                subject('INF-202', 'Computación en la Nube', '2026-2'),
                subject('subject-calculo-1', 'Cálculo I', 'period-2026-1'),
              ],
              periods: [
                period('2026-1', 'Semestre 2026-1'),
                period('2026-2', 'Semestre 2026-2'),
                period('period-2026-1', 'Período 2026-1'),
              ],
            },
          },
          200,
        );
      }

      return jsonResponse({ code: 'NOT_FOUND', message: `Unhandled route: ${method} ${url}` }, 404);
    },
  };

  return api;
}
