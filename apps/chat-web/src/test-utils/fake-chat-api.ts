import { ChatMessageRole } from '../api/chat-api.types';
import type {
  ConversationDetail,
  ConversationMessage,
  ConversationSummary,
} from '../api/chat-api.types';

/** Deferred handle used to pause and later resolve or reject an in-flight POST request. */
export interface DeferredResponse {
  started: Promise<void>;
  resolve: () => void;
  reject: (reason: Error) => void;
}

/** Options controlling the in-memory fake chat-api double (tests only). */
export interface FakeChatApiOptions {
  initialConversations?: ConversationDetail[];
}

/** In-memory fetch double implementing the four chat-api endpoints used by chat-web. */
export interface FakeChatApi {
  fetch: typeof globalThis.fetch;
  conversations: ConversationDetail[];
  calls: Array<{ url: string; method: string; credentials?: RequestCredentials; body?: unknown }>;
  createConversationPostCount: number;
  sendMessagePostCount: number;
  setUnauthorized: (enabled: boolean) => void;
  setNextSendFailure: (
    mode: 'none' | 'server-500' | 'network-after-persist' | 'unauthorized',
  ) => void;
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
  let nextSendFailure: 'none' | 'server-500' | 'network-after-persist' | 'unauthorized' = 'none';
  let pendingDeferred: {
    notifyStarted: () => void;
    gate: Promise<void>;
  } | null = null;
  let nextConversationNumber = 1;
  let nextMessageNumber = 1;

  const api: FakeChatApi = {
    conversations,
    calls,
    createConversationPostCount: 0,
    sendMessagePostCount: 0,
    setUnauthorized(enabled) {
      unauthorized = enabled;
    },
    setNextSendFailure(mode) {
      nextSendFailure = mode;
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
        typeof init?.body === 'string' ? JSON.parse(init.body) : undefined;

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

        if (failure === 'server-500') {
          return jsonResponse({ code: 'INTERNAL_ERROR', message: 'Unexpected server error.' }, 500);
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
        const persisted: ConversationMessage = {
          id: `msg-created-${nextMessageNumber++}`,
          conversationId: found.id,
          role: ChatMessageRole.USER,
          content,
          sequence: maxSequence + 1,
          createdAt: now,
        };
        found.messages.push(persisted);
        found.updatedAt = now;

        if (failure === 'network-after-persist') {
          throw new TypeError('Failed to fetch');
        }

        return jsonResponse(persisted, 201);
      }

      return jsonResponse({ code: 'NOT_FOUND', message: `Unhandled route: ${method} ${url}` }, 404);
    },
  };

  return api;
}
