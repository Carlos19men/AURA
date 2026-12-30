import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CONVERSATION_COPY, SIDEBAR_COPY } from '../constants/copy';
import { ROUTES } from '../constants/routes';
import { createFakeChatApi } from '../test-utils/fake-chat-api';
import { ConversationView } from './ConversationView';
import { WorkspaceLayout } from './WorkspaceLayout';

function renderWorkspace() {
  return render(
    <MemoryRouter initialEntries={[ROUTES.CONVERSATION]}>
      <Routes>
        <Route element={<WorkspaceLayout />}>
          <Route path={ROUTES.CONVERSATION} element={<ConversationView />} />
        </Route>
      </Routes>
    </MemoryRouter>,
  );
}

describe('WorkspaceLayout conversation isolation and persistence', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it('should show an empty history when a new account signs in', async () => {
    const fakeApi = createFakeChatApi({ initialConversations: [] });
    vi.stubGlobal('fetch', fakeApi.fetch);

    renderWorkspace();

    await waitFor(() => {
      expect(screen.getByText(SIDEBAR_COPY.HISTORY_EMPTY)).toBeTruthy();
    });
    expect(screen.getByText(CONVERSATION_COPY.EMPTY)).toBeTruthy();
  });

  it('should list both created conversations and keep separate messages when switching', async () => {
    const fakeApi = createFakeChatApi({ initialConversations: [] });
    vi.stubGlobal('fetch', fakeApi.fetch);

    renderWorkspace();

    await waitFor(() => {
      expect(screen.getByText(SIDEBAR_COPY.HISTORY_EMPTY)).toBeTruthy();
    });

    const newChatButton = screen.getByRole('button', { name: SIDEBAR_COPY.NEW_CHAT_BUTTON });

    fireEvent.click(newChatButton);
    await waitFor(() => {
      expect(fakeApi.createConversationPostCount).toBe(1);
    });

    const input1 = screen.getByPlaceholderText(CONVERSATION_COPY.INPUT_PLACEHOLDER);
    fireEvent.change(input1, { target: { value: 'Mensaje en chat uno' } });
    fireEvent.click(screen.getByRole('button', { name: CONVERSATION_COPY.SEND_BUTTON }));

    await waitFor(() => {
      expect(screen.getByText('Respuesta de AURA: Mensaje en chat uno')).toBeTruthy();
    });

    fireEvent.click(newChatButton);
    await waitFor(() => {
      expect(fakeApi.createConversationPostCount).toBe(2);
    });

    const input2 = screen.getByPlaceholderText(CONVERSATION_COPY.INPUT_PLACEHOLDER);
    fireEvent.change(input2, { target: { value: 'Mensaje en chat dos' } });
    fireEvent.click(screen.getByRole('button', { name: CONVERSATION_COPY.SEND_BUTTON }));

    await waitFor(() => {
      expect(screen.getByText('Respuesta de AURA: Mensaje en chat dos')).toBeTruthy();
    });

    const convButtons = screen.getAllByRole('button', { name: SIDEBAR_COPY.UNTITLED_CONVERSATION });
    expect(convButtons).toHaveLength(2);

    // Switch back to the first conversation
    fireEvent.click(convButtons[1]);
    await waitFor(() => {
      expect(screen.getByText('Respuesta de AURA: Mensaje en chat uno')).toBeTruthy();
    });
    expect(screen.queryByText('Respuesta de AURA: Mensaje en chat dos')).toBeNull();

    // Switch back to the second conversation
    fireEvent.click(convButtons[0]);
    await waitFor(() => {
      expect(screen.getByText('Respuesta de AURA: Mensaje en chat dos')).toBeTruthy();
    });
    expect(screen.queryByText('Respuesta de AURA: Mensaje en chat uno')).toBeNull();
  });

  it('should keep conversation history and messages after reload', async () => {
    const fakeApi = createFakeChatApi({ initialConversations: [] });
    vi.stubGlobal('fetch', fakeApi.fetch);

    const firstRender = renderWorkspace();

    await waitFor(() => {
      expect(screen.getByText(CONVERSATION_COPY.EMPTY)).toBeTruthy();
    });

    const input = screen.getByPlaceholderText(CONVERSATION_COPY.INPUT_PLACEHOLDER);
    fireEvent.change(input, { target: { value: 'Hola tras recarga' } });
    fireEvent.click(screen.getByRole('button', { name: CONVERSATION_COPY.SEND_BUTTON }));

    await waitFor(() => {
      expect(screen.getByText('Respuesta de AURA: Hola tras recarga')).toBeTruthy();
    });

    firstRender.unmount();

    // Re-mount against the same fake backend to simulate a page reload
    renderWorkspace();

    await waitFor(() => {
      expect(screen.getByText('Respuesta de AURA: Hola tras recarga')).toBeTruthy();
    });
    expect(screen.getAllByRole('button', { name: SIDEBAR_COPY.UNTITLED_CONVERSATION })).toHaveLength(
      1,
    );
  });

  it('should isolate pending sends, drafts, and errors when switching conversations', async () => {
    const fakeApi = createFakeChatApi({
      initialConversations: [
        {
          id: 'conv-a',
          ownerId: '00000000-0000-4000-8000-000000000001',
          title: 'Conversación A',
          createdAt: '2026-12-30T01:00:00.000Z',
          updatedAt: '2026-12-30T02:00:00.000Z',
          messages: [],
        },
        {
          id: 'conv-b',
          ownerId: '00000000-0000-4000-8000-000000000001',
          title: 'Conversación B',
          createdAt: '2026-12-30T00:00:00.000Z',
          updatedAt: '2026-12-30T01:00:00.000Z',
          messages: [],
        },
      ],
    });
    vi.stubGlobal('fetch', fakeApi.fetch);

    renderWorkspace();

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Conversación A' })).toBeTruthy();
    });

    // Defer the send in conversation A and fail it after switching to B
    const deferred = fakeApi.deferNextSend();
    fakeApi.setNextSendFailure('server-500');

    const inputA = screen.getByPlaceholderText(
      CONVERSATION_COPY.INPUT_PLACEHOLDER,
    ) as HTMLInputElement;
    fireEvent.change(inputA, { target: { value: 'Pregunta pendiente en A' } });
    fireEvent.click(screen.getByRole('button', { name: CONVERSATION_COPY.SEND_BUTTON }));

    await deferred.started;

    // Switch to conversation B while A's request is still in flight
    fireEvent.click(screen.getByRole('button', { name: 'Conversación B' }));

    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Conversación B' })).toBeTruthy();
    });

    // B must not inherit A's draft and its composer must remain usable
    const inputB = screen.getByPlaceholderText(
      CONVERSATION_COPY.INPUT_PLACEHOLDER,
    ) as HTMLInputElement;
    expect(inputB.value).toBe('');
    expect(inputB.readOnly).toBe(false);

    // Send a message in B while A is still pending
    fireEvent.change(inputB, { target: { value: 'Mensaje en B' } });
    fireEvent.click(screen.getByRole('button', { name: CONVERSATION_COPY.SEND_BUTTON }));

    await waitFor(() => {
      expect(screen.getByText('Respuesta de AURA: Mensaje en B')).toBeTruthy();
    });

    // Now resolve A's deferred (failing) request
    deferred.resolve();

    // B must not show A's message or A's error
    await waitFor(() => {
      expect(screen.queryByText('Pregunta pendiente en A')).toBeNull();
      expect(screen.queryByText(CONVERSATION_COPY.SEND_ERROR)).toBeNull();
    });
    expect(screen.getByText('Respuesta de AURA: Mensaje en B')).toBeTruthy();

    // Switching back to A should show what the server stored for A
    fireEvent.click(screen.getByRole('button', { name: 'Conversación A' }));
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'Conversación A' })).toBeTruthy();
      expect(screen.getByText('Pregunta pendiente en A')).toBeTruthy();
    });
    expect(screen.queryByText('Respuesta de AURA: Mensaje en B')).toBeNull();
  });
});
