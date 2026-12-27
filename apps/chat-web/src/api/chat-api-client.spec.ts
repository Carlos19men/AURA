import { afterEach, describe, expect, it, vi } from 'vitest';
import { ChatApiError, ChatApiErrorKind, listConversations } from './chat-api-client';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('chat-api-client', () => {
  it('should map 401 responses to UNAUTHORIZED with server error code', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            code: 'SESSION_EXPIRED',
            message: 'Authentication session has expired.',
          }),
          { status: 401, headers: { 'Content-Type': 'application/json' } },
        ),
      ),
    );

    let caught: unknown;
    try {
      await listConversations();
    } catch (error) {
      caught = error;
    }

    expect(caught).toBeInstanceOf(ChatApiError);
    expect((caught as ChatApiError).kind).toBe(ChatApiErrorKind.UNAUTHORIZED);
    expect((caught as ChatApiError).status).toBe(401);
    expect((caught as ChatApiError).code).toBe('SESSION_EXPIRED');
  });

  it('should map 404 responses to NOT_FOUND', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            code: 'CONVERSATION_NOT_FOUND',
            message: 'Conversation was not found.',
          }),
          { status: 404, headers: { 'Content-Type': 'application/json' } },
        ),
      ),
    );

    await expect(listConversations()).rejects.toMatchObject({
      kind: ChatApiErrorKind.NOT_FOUND,
      status: 404,
      code: 'CONVERSATION_NOT_FOUND',
    });
  });

  it('should map 500 responses to SERVER', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(new Response('Internal error', { status: 500 })),
    );

    await expect(listConversations()).rejects.toMatchObject({
      kind: ChatApiErrorKind.SERVER,
      status: 500,
    });
  });

  it('should map rejected fetch calls to NETWORK', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')));

    await expect(listConversations()).rejects.toMatchObject({
      kind: ChatApiErrorKind.NETWORK,
    });
  });
});
