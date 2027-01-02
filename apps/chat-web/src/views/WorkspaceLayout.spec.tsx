import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CONVERSATION_COPY, NOTES_PAGE_COPY, SIDEBAR_COPY } from '../constants/copy';
import { ROUTES } from '../constants/routes';
import { createFakeChatApi } from '../test-utils/fake-chat-api';
import { ConversationView } from './ConversationView';
import { NotesView } from './NotesView';
import { WorkspaceLayout } from './WorkspaceLayout';

const OWNER_ID = '00000000-0000-4000-8000-000000000001';

function buildConversation(id: string, title: string, updatedAt: string) {
  return { id, ownerId: OWNER_ID, title, createdAt: updatedAt, updatedAt, messages: [] };
}

const CONVERSATION_A = buildConversation('conv-a', 'Conversación A', '2026-12-30T02:00:00.000Z');
const CONVERSATION_B = buildConversation('conv-b', 'Conversación B', '2026-12-30T01:00:00.000Z');

async function submitImportForm() {
  const fileInput = screen.getByLabelText(CONVERSATION_COPY.UPLOAD_FILE_LABEL);
  const pdfFile = new File(['%PDF-1.7\napuntes'], 'apuntes-workspace.pdf', {
    type: 'application/pdf',
  });
  fireEvent.change(fileInput, { target: { files: [pdfFile] } });
  fireEvent.click(screen.getByRole('button', { name: CONVERSATION_COPY.UPLOAD_BUTTON }));
  await screen.findByText(CONVERSATION_COPY.UPLOAD_SUCCESS_TITLE);

  const subjectSelect = screen.getByLabelText(
    CONVERSATION_COPY.IMPORT_SUBJECT_ID_LABEL,
  ) as HTMLSelectElement;
  await waitFor(() => {
    expect(subjectSelect.disabled).toBe(false);
  });
  fireEvent.change(subjectSelect, { target: { value: 'subject-calculo-1' } });
  fireEvent.change(screen.getByLabelText(CONVERSATION_COPY.IMPORT_PERIOD_ID_LABEL), {
    target: { value: 'period-2026-1' },
  });
  fireEvent.click(
    within(subjectSelect.closest('form')!).getByRole('button', {
      name: CONVERSATION_COPY.IMPORT_BUTTON,
    }),
  );
}

function openNotes() {
  fireEvent.click(screen.getByRole('button', { name: SIDEBAR_COPY.ADD_NOTES_BUTTON }));
  fireEvent.click(screen.getByRole('tab', { name: NOTES_PAGE_COPY.TAB_ADD }));
}

function renderWorkspace() {
  return render(
    <MemoryRouter initialEntries={[ROUTES.CONVERSATION]}>
      <Routes>
        <Route element={<WorkspaceLayout />}>
          <Route path={ROUTES.CONVERSATION} element={<ConversationView />} />
          <Route path={ROUTES.NOTES} element={<NotesView />} />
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
    expect(
      screen.getAllByRole('button', { name: SIDEBAR_COPY.UNTITLED_CONVERSATION }),
    ).toHaveLength(1);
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

    // Defer the send in A; the server stores it but the reply is lost after switching to B
    const deferred = fakeApi.deferNextSend();
    fakeApi.setNextSendFailure('network-after-persist');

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

  it('should clear the sent draft when the reply arrives after switching conversations', async () => {
    const fakeApi = createFakeChatApi({ initialConversations: [CONVERSATION_A, CONVERSATION_B] });
    vi.stubGlobal('fetch', fakeApi.fetch);
    renderWorkspace();
    await screen.findByRole('heading', { name: 'Conversación A' });

    const deferred = fakeApi.deferNextSend();
    fireEvent.change(screen.getByPlaceholderText(CONVERSATION_COPY.INPUT_PLACEHOLDER), {
      target: { value: 'Mensaje lento' },
    });
    fireEvent.click(screen.getByRole('button', { name: CONVERSATION_COPY.SEND_BUTTON }));
    await deferred.started;

    fireEvent.click(screen.getByRole('button', { name: 'Conversación B' }));
    await screen.findByRole('heading', { name: 'Conversación B' });
    await act(async () => {
      deferred.resolve();
    });
    expect(screen.queryByText('Mensaje lento')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Conversación A' }));
    await screen.findByText('Respuesta de AURA: Mensaje lento');
    const input = screen.getByPlaceholderText(
      CONVERSATION_COPY.INPUT_PLACEHOLDER,
    ) as HTMLInputElement;
    expect(input.value).toBe('');
  });

  it('should keep an import in its own conversation when switching while it is created', async () => {
    const fakeApi = createFakeChatApi({ initialConversations: [CONVERSATION_A, CONVERSATION_B] });
    vi.stubGlobal('fetch', fakeApi.fetch);
    renderWorkspace();
    await screen.findByRole('heading', { name: 'Conversación A' });

    openNotes();
    await screen.findByLabelText(CONVERSATION_COPY.IMPORT_SUBJECT_ID_LABEL);
    const deferred = fakeApi.deferNextCreateImport();
    await submitImportForm();
    await deferred.started;

    fireEvent.click(screen.getByRole('button', { name: 'Conversación B' }));
    await screen.findByRole('heading', { name: 'Conversación B' });
    await act(async () => {
      deferred.resolve();
    });
    await waitFor(() => {
      expect(fakeApi.importsByConversation.get('conv-a')).toHaveLength(1);
    });

    openNotes();
    await screen.findByLabelText(CONVERSATION_COPY.IMPORT_SUBJECT_ID_LABEL);
    expect(screen.queryByText('op-syncnotes-1')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Conversación A' }));
    await screen.findByRole('heading', { name: 'Conversación A' });
    openNotes();
    const convAList = await screen.findByRole('list', {
      name: CONVERSATION_COPY.IMPORT_LIST_HEADING,
    });
    expect(within(convAList).getByText(CONVERSATION_COPY.IMPORT_STATUS_QUEUED)).toBeTruthy();
  });

  it('should list the conversation created by the first import of a new account', async () => {
    const fakeApi = createFakeChatApi({ initialConversations: [] });
    vi.stubGlobal('fetch', fakeApi.fetch);
    renderWorkspace();
    await screen.findByText(SIDEBAR_COPY.HISTORY_EMPTY);

    openNotes();
    await screen.findByLabelText(CONVERSATION_COPY.IMPORT_SUBJECT_ID_LABEL);
    await submitImportForm();

    const importList = await screen.findByRole('list', {
      name: CONVERSATION_COPY.IMPORT_LIST_HEADING,
    });
    expect(within(importList).getByText(CONVERSATION_COPY.IMPORT_STATUS_QUEUED)).toBeTruthy();
    expect(fakeApi.createConversationPostCount).toBe(1);
    expect(
      screen.getAllByRole('button', { name: SIDEBAR_COPY.UNTITLED_CONVERSATION }),
    ).toHaveLength(1);
  });

  it('should keep the conversation chosen while the first one is still loading', async () => {
    const fakeApi = createFakeChatApi({ initialConversations: [CONVERSATION_A, CONVERSATION_B] });
    let releaseFirstLoad = (): void => undefined;
    const firstLoadGate = new Promise<void>((resolve) => {
      releaseFirstLoad = resolve;
    });
    vi.stubGlobal('fetch', async (input: RequestInfo | URL, init?: RequestInit) => {
      if (input === '/api/conversations/conv-a') {
        await firstLoadGate;
      }
      return fakeApi.fetch(input, init);
    });
    renderWorkspace();

    fireEvent.click(await screen.findByRole('button', { name: 'Conversación B' }));
    await screen.findByRole('heading', { name: 'Conversación B' });
    await act(async () => {
      releaseFirstLoad();
      await firstLoadGate;
      await new Promise((resolve) => setTimeout(resolve, 0));
    });

    expect(screen.getByRole('heading', { name: 'Conversación B' })).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'Conversación A' })).toBeNull();
  });
});
