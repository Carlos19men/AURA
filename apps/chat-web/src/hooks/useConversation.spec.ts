import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { createFakeChatApi } from '../test-utils/fake-chat-api';
import { LoadStatus, useConversation } from './useConversation';

function buildConversation(id: string, updatedAt: string) {
  return {
    id,
    ownerId: '00000000-0000-4000-8000-000000000001',
    title: id,
    createdAt: updatedAt,
    updatedAt,
    messages: [],
  };
}

const INITIAL_CONVERSATIONS = [
  buildConversation('conv-a', '2026-12-30T02:00:00.000Z'),
  buildConversation('conv-b', '2026-12-30T01:00:00.000Z'),
];

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('useConversation notes consultation', () => {
  it('should keep a consultation in its own conversation when switching while it is pending', async () => {
    const api = createFakeChatApi({ initialConversations: INITIAL_CONVERSATIONS });
    vi.stubGlobal('fetch', api.fetch);
    const { result } = renderHook(() => useConversation());
    await waitFor(() => expect(result.current.loadStatus).toBe(LoadStatus.READY));
    expect(result.current.activeConversationId).toBe('conv-a');

    const deferred = api.deferNextConsult();
    let pending: Promise<boolean> = Promise.resolve(false);
    act(() => {
      pending = result.current.consultNotes({ question: '¿Qué mide la derivada?' });
    });
    await deferred.started;
    await act(() => result.current.selectConversation('conv-b'));
    await act(async () => {
      deferred.resolve();
      await pending;
    });

    expect(result.current.activeConversationId).toBe('conv-b');
    expect(result.current.messages).toEqual([]);
    expect(result.current.lastConsultation).toBeNull();

    await act(() => result.current.selectConversation('conv-a'));
    expect(result.current.messages).toHaveLength(2);
  });

  it('should clear the last consultation when switching or starting a conversation', async () => {
    const api = createFakeChatApi({ initialConversations: INITIAL_CONVERSATIONS });
    vi.stubGlobal('fetch', api.fetch);
    const { result } = renderHook(() => useConversation());
    await waitFor(() => expect(result.current.loadStatus).toBe(LoadStatus.READY));

    await act(async () => {
      await result.current.consultNotes({ question: '¿Qué mide la derivada?' });
    });
    expect(result.current.lastConsultation).not.toBeNull();
    await act(() => result.current.selectConversation('conv-b'));
    expect(result.current.lastConsultation).toBeNull();

    await act(async () => {
      await result.current.consultNotes({ question: '¿Qué mide la derivada?' });
    });
    expect(result.current.lastConsultation).not.toBeNull();
    await act(() => result.current.startNewConversation());
    expect(result.current.lastConsultation).toBeNull();
  });

  it('should list the conversation created by the first consultation of a new account', async () => {
    const api = createFakeChatApi({ initialConversations: [] });
    vi.stubGlobal('fetch', api.fetch);
    const { result } = renderHook(() => useConversation());
    await waitFor(() => expect(result.current.loadStatus).toBe(LoadStatus.READY));

    await act(async () => {
      await result.current.consultNotes({ question: '¿Qué mide la derivada?' });
    });

    expect(result.current.conversations).toHaveLength(1);
    expect(result.current.activeConversationId).toBe(result.current.conversations[0].id);
  });
});
