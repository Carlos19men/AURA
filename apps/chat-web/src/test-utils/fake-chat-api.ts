import { AgentRunStatus, ChatMessageRole, LlmErrorCode } from '../api/chat-api.types';
import type {
  AgentRun,
  ConsultNotesResponse,
  ConversationDetail,
  ConversationMessage,
  ConversationSummary,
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

/** Options controlling the in-memory fake chat-api double (tests only). */
export interface FakeChatApiOptions {
  initialConversations?: ConversationDetail[];
}

/** In-memory fetch double implementing the chat-api endpoints used by chat-web. */
export interface FakeChatApi {
  fetch: typeof globalThis.fetch;
  conversations: ConversationDetail[];
  calls: Array<{ url: string; method: string; credentials?: RequestCredentials; body?: unknown }>;
  createConversationPostCount: number;
  sendMessagePostCount: number;
  setUnauthorized: (enabled: boolean) => void;
  setNextSendFailure: (mode: FakeSendFailureMode) => void;
  setNextDetailFailure: (mode: FakeDetailFailureMode) => void;
  replaceConversations: (next: ConversationDetail[]) => void;
  deferNextSend: () => DeferredResponse;
}

const OWNER_ID = '00000000-0000-4000-8000-000000000001';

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
  const calls: FakeChatApi['calls'] = [];

  let unauthorized = false;
  let nextSendFailure: FakeSendFailureMode = 'none';
  let nextDetailFailure: FakeDetailFailureMode = 'none';
  let pendingDeferred: {
    notifyStarted: () => void;
    gate: Promise<void>;
  } | null = null;
  let nextConversationNumber = 1;
  let nextMessageNumber = 1;
  let nextRunNumber = 1;

  const api: FakeChatApi = {
    conversations,
    uploadedDocuments,
    importsByConversation,
    calls,
    createConversationPostCount: 0,
    sendMessagePostCount: 0,
    setUnauthorized(enabled) {
      unauthorized = enabled;
    },
    setNextSendFailure(mode) {
      nextSendFailure = mode;
    },
    setNextDetailFailure(mode) {
      nextDetailFailure = mode;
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
            message: 'The AI assistant provider is temporarily unavailable. Please try again later.',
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

      return jsonResponse({ code: 'NOT_FOUND', message: `Unhandled route: ${method} ${url}` }, 404);
    },
  };

  return api;
}
