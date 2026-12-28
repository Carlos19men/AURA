import { API_BASE_PATH, REQUEST_TIMEOUT_MS } from '../constants/config';
import type {
  ApiErrorPayload,
  ConversationDetail,
  ConversationMessage,
  ConversationSummary,
} from './chat-api.types';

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
  method: 'GET' | 'POST';
  body?: unknown;
}

function mapStatusToErrorKind(status: number): ChatApiErrorKind {
  if (status === 401) {
    return ChatApiErrorKind.UNAUTHORIZED;
  }
  if (status === 400) {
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

async function request<T>(path: string, options: RequestOptions): Promise<T> {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => {
    controller.abort();
  }, REQUEST_TIMEOUT_MS);

  const hasBody = options.body !== undefined;
  const headers: Record<string, string> = {
    Accept: 'application/json',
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

/** Appends a user message to an existing private conversation. */
export function sendConversationMessage(
  conversationId: string,
  content: string,
): Promise<ConversationMessage> {
  return request<ConversationMessage>(
    `/conversations/${encodeURIComponent(conversationId)}/messages`,
    {
      method: 'POST',
      body: { content },
    },
  );
}
