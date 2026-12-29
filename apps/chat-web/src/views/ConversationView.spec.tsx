import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ChatMessageRole, NotesImportStatus } from '../api/chat-api.types';
import type { ConversationDetail } from '../api/chat-api.types';
import { AppRoutes } from '../App';
import { APP_COPY, CONVERSATION_COPY } from '../constants/copy';
import { ROUTES } from '../constants/routes';
import { createFakeChatApi } from '../test-utils/fake-chat-api';

const EXISTING_CONVERSATION: ConversationDetail = {
  id: 'conv-1',
  ownerId: '00000000-0000-4000-8000-000000000001',
  title: 'Consultas académicas',
  createdAt: '2026-12-26T20:00:00.000Z',
  updatedAt: '2026-12-26T20:05:00.000Z',
  messages: [
    {
      id: 'msg-2',
      conversationId: 'conv-1',
      role: ChatMessageRole.ASSISTANT,
      content: 'Hola, soy AURA. ¿En qué te ayudo?',
      sequence: 2,
      createdAt: '2026-12-26T20:05:00.000Z',
    },
    {
      id: 'msg-1',
      conversationId: 'conv-1',
      role: ChatMessageRole.USER,
      content: 'Buenas tardes AURA',
      sequence: 1,
      createdAt: '2026-12-26T20:04:00.000Z',
    },
  ],
};

const SECOND_USER_CONVERSATION: ConversationDetail = {
  id: 'conv-b',
  ownerId: '00000000-0000-4000-8000-000000000002',
  title: 'Historial usuario B',
  createdAt: '2026-12-27T10:00:00.000Z',
  updatedAt: '2026-12-27T10:05:00.000Z',
  messages: [
    {
      id: 'msg-b-1',
      conversationId: 'conv-b',
      role: ChatMessageRole.USER,
      content: 'Mensaje privado de sesión B',
      sequence: 1,
      createdAt: '2026-12-27T10:05:00.000Z',
    },
  ],
};

function renderConversation(initialEntry: string = ROUTES.CONVERSATION) {
  return render(
    <MemoryRouter initialEntries={[initialEntry]}>
      <AppRoutes />
    </MemoryRouter>,
  );
}

function goToMaterialsSection() {
  fireEvent.click(screen.getByRole('button', { name: /\+?\s*Nuevo material/i }));
}

function goToNotesSection() {
  fireEvent.click(screen.getByRole('button', { name: /\+?\s*Agregar apuntes/i }));
}

function goToChatSection() {
  fireEvent.click(screen.getByRole('button', { name: /Chat de asesoría/i }));
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('ConversationView', () => {
  it('should load real history ordered by sequence using same-origin credentials', async () => {
    const api = createFakeChatApi({ initialConversations: [EXISTING_CONVERSATION] });
    vi.stubGlobal('fetch', api.fetch);

    renderConversation();

    expect(screen.getByRole('status').textContent).toBe(APP_COPY.LOADING_MESSAGES);

    const items = await screen.findAllByRole('listitem');
    expect(items).toHaveLength(2);
    expect(items[0].textContent).toContain('Buenas tardes AURA');
    expect(items[1].textContent).toContain('Hola, soy AURA. ¿En qué te ayudo?');

    expect(api.calls[0]).toMatchObject({
      url: '/api/conversations',
      method: 'GET',
      credentials: 'same-origin',
    });
    expect(api.calls[1]).toMatchObject({
      url: '/api/conversations/conv-1',
      method: 'GET',
      credentials: 'same-origin',
    });
  });

  it('should display both user message and assistant reply after send and persist them across unmount and reload without re-POSTing', async () => {
    const api = createFakeChatApi({ initialConversations: [EXISTING_CONVERSATION] });
    vi.stubGlobal('fetch', api.fetch);

    renderConversation();
    await screen.findByText('Buenas tardes AURA');

    const input = screen.getByLabelText(CONVERSATION_COPY.FORM_LABEL) as HTMLInputElement;
    const submitButton = screen.getByRole('button', { name: CONVERSATION_COPY.SEND_BUTTON });

    fireEvent.change(input, { target: { value: '¿Cuándo es el parcial?' } });
    fireEvent.click(submitButton);

    await screen.findByText('¿Cuándo es el parcial?');
    await screen.findByText('Respuesta de AURA: ¿Cuándo es el parcial?');
    await waitFor(() => {
      expect(input.value).toBe('');
    });
    expect(screen.getAllByRole('listitem')).toHaveLength(4);
    expect(api.sendMessagePostCount).toBe(1);

    cleanup();
    renderConversation();

    await screen.findByText('¿Cuándo es el parcial?');
    await screen.findByText('Respuesta de AURA: ¿Cuándo es el parcial?');
    expect(screen.getAllByRole('listitem')).toHaveLength(4);
    expect(api.sendMessagePostCount).toBe(1);
  });

  it('should block duplicate sends on double click, double submit, or Enter while in flight', async () => {
    const api = createFakeChatApi({ initialConversations: [EXISTING_CONVERSATION] });
    vi.stubGlobal('fetch', api.fetch);

    renderConversation();
    await screen.findByText('Buenas tardes AURA');

    const input = screen.getByLabelText(CONVERSATION_COPY.FORM_LABEL) as HTMLInputElement;
    const submitButton = screen.getByRole('button', {
      name: CONVERSATION_COPY.SEND_BUTTON,
    }) as HTMLButtonElement;
    const form = input.closest('form')!;

    const deferred = api.deferNextSend();
    fireEvent.change(input, { target: { value: 'Mensaje único' } });
    fireEvent.click(submitButton);
    await deferred.started;

    const busyButton = screen.getByRole('button', {
      name: CONVERSATION_COPY.SEND_BUTTON_BUSY,
    }) as HTMLButtonElement;
    expect(busyButton.disabled).toBe(true);
    expect(input.readOnly).toBe(true);
    expect(screen.getByRole('status').textContent).toBe(CONVERSATION_COPY.SENDING);

    fireEvent.click(busyButton);
    fireEvent.submit(form);
    fireEvent.keyDown(input, { key: 'Enter', code: 'Enter' });

    expect(api.sendMessagePostCount).toBe(1);

    deferred.resolve();

    await screen.findByText('Mensaje único');
    await screen.findByText('Respuesta de AURA: Mensaje único');
    await waitFor(() => {
      expect(input.value).toBe('');
    });
    expect(api.sendMessagePostCount).toBe(1);
    expect(screen.getAllByRole('listitem')).toHaveLength(4);
  });

  it('should keep the drafted text on 500 error when reconciliation confirms non-persistence and allow a single retry', async () => {
    const api = createFakeChatApi({ initialConversations: [EXISTING_CONVERSATION] });
    vi.stubGlobal('fetch', api.fetch);

    renderConversation();
    await screen.findByText('Buenas tardes AURA');

    const input = screen.getByLabelText(CONVERSATION_COPY.FORM_LABEL) as HTMLInputElement;
    const submitButton = screen.getByRole('button', { name: CONVERSATION_COPY.SEND_BUTTON });

    api.setNextSendFailure('server-500');
    fireEvent.change(input, { target: { value: 'Reintentar este texto' } });
    fireEvent.click(submitButton);

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain(CONVERSATION_COPY.SEND_ERROR);
    expect(input.value).toBe('Reintentar este texto');
    expect(screen.getAllByRole('listitem')).toHaveLength(2);

    fireEvent.click(submitButton);

    await screen.findByText('Reintentar este texto');
    await screen.findByText('Respuesta de AURA: Reintentar este texto');
    await waitFor(() => {
      expect(input.value).toBe('');
    });
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getAllByRole('listitem')).toHaveLength(4);
  });

  it('should reconcile after a network failure when the message was already persisted', async () => {
    const api = createFakeChatApi({ initialConversations: [EXISTING_CONVERSATION] });
    vi.stubGlobal('fetch', api.fetch);

    renderConversation();
    await screen.findByText('Buenas tardes AURA');

    const input = screen.getByLabelText(CONVERSATION_COPY.FORM_LABEL) as HTMLInputElement;
    const submitButton = screen.getByRole('button', { name: CONVERSATION_COPY.SEND_BUTTON });

    api.setNextSendFailure('network-after-persist');
    fireEvent.change(input, { target: { value: 'Mensaje persistido antes del corte' } });
    fireEvent.click(submitButton);

    await screen.findByText('Mensaje persistido antes del corte');
    await screen.findByText('Respuesta de AURA: Mensaje persistido antes del corte');
    await waitFor(() => {
      expect(input.value).toBe('');
    });
    expect(screen.queryByRole('alert')).toBeNull();
    expect(api.sendMessagePostCount).toBe(1);
    expect(screen.getAllByRole('listitem')).toHaveLength(4);
  });

  it('should not invent persistence on network failure before persist and should keep draft for retry', async () => {
    const api = createFakeChatApi({ initialConversations: [EXISTING_CONVERSATION] });
    vi.stubGlobal('fetch', api.fetch);

    renderConversation();
    await screen.findByText('Buenas tardes AURA');

    const input = screen.getByLabelText(CONVERSATION_COPY.FORM_LABEL) as HTMLInputElement;
    const submitButton = screen.getByRole('button', { name: CONVERSATION_COPY.SEND_BUTTON });

    api.setNextSendFailure('network-before-persist');
    fireEvent.change(input, { target: { value: 'Mensaje no persistido' } });
    fireEvent.click(submitButton);

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain(CONVERSATION_COPY.SEND_ERROR);
    expect(input.value).toBe('Mensaje no persistido');
    expect(screen.queryByText('Mensaje no persistido')).toBeNull();
    expect(screen.getAllByRole('listitem')).toHaveLength(2);

    fireEvent.click(submitButton);

    await screen.findByText('Mensaje no persistido');
    await screen.findByText('Respuesta de AURA: Mensaje no persistido');
    await waitFor(() => {
      expect(input.value).toBe('');
    });
    expect(screen.getAllByRole('listitem')).toHaveLength(4);
  });

  it('should block resends when reconciliation GET also fails after persist and clear draft once history check succeeds', async () => {
    const api = createFakeChatApi({ initialConversations: [EXISTING_CONVERSATION] });
    vi.stubGlobal('fetch', api.fetch);

    renderConversation();
    await screen.findByText('Buenas tardes AURA');

    const input = screen.getByLabelText(CONVERSATION_COPY.FORM_LABEL) as HTMLInputElement;
    const submitButton = screen.getByRole('button', {
      name: CONVERSATION_COPY.SEND_BUTTON,
    }) as HTMLButtonElement;
    const form = input.closest('form')!;

    api.setNextSendFailure('network-after-persist');
    api.setNextDetailFailure('network');
    fireEvent.change(input, { target: { value: 'Mensaje incierto ya guardado' } });
    fireEvent.click(submitButton);

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain(CONVERSATION_COPY.SEND_RECONCILIATION_UNCERTAIN);
    expect(input.value).toBe('Mensaje incierto ya guardado');
    expect(input.readOnly).toBe(true);
    expect(submitButton.disabled).toBe(true);

    // Attempting to submit while reconciliation is pending must not send another POST.
    fireEvent.click(submitButton);
    fireEvent.submit(form);
    expect(api.sendMessagePostCount).toBe(1);

    const checkHistoryButton = screen.getByRole('button', {
      name: CONVERSATION_COPY.CHECK_HISTORY_BUTTON,
    });
    fireEvent.click(checkHistoryButton);

    await screen.findByText('Mensaje incierto ya guardado');
    await screen.findByText('Respuesta de AURA: Mensaje incierto ya guardado');
    await waitFor(() => {
      expect(input.value).toBe('');
    });
    expect(screen.queryByRole('alert')).toBeNull();
    expect(api.sendMessagePostCount).toBe(1);
    expect(screen.getAllByRole('listitem')).toHaveLength(4);
  });

  it('should unblock resend only after reconciliation GET confirms message was not persisted', async () => {
    const api = createFakeChatApi({ initialConversations: [EXISTING_CONVERSATION] });
    vi.stubGlobal('fetch', api.fetch);

    renderConversation();
    await screen.findByText('Buenas tardes AURA');

    const input = screen.getByLabelText(CONVERSATION_COPY.FORM_LABEL) as HTMLInputElement;
    const submitButton = screen.getByRole('button', {
      name: CONVERSATION_COPY.SEND_BUTTON,
    }) as HTMLButtonElement;
    const form = input.closest('form')!;

    api.setNextSendFailure('network-before-persist');
    api.setNextDetailFailure('network');
    fireEvent.change(input, { target: { value: 'Mensaje incierto no guardado' } });
    fireEvent.click(submitButton);

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain(CONVERSATION_COPY.SEND_RECONCILIATION_UNCERTAIN);
    expect(submitButton.disabled).toBe(true);

    fireEvent.submit(form);
    expect(api.sendMessagePostCount).toBe(1);

    fireEvent.click(screen.getByRole('button', { name: CONVERSATION_COPY.CHECK_HISTORY_BUTTON }));

    await waitFor(() => {
      expect(screen.getByRole('alert').textContent).toContain(CONVERSATION_COPY.SEND_NOT_PERSISTED);
    });
    expect(input.value).toBe('Mensaje incierto no guardado');
    expect(input.readOnly).toBe(false);
    expect(submitButton.disabled).toBe(false);

    fireEvent.click(submitButton);
    await screen.findByText('Mensaje incierto no guardado');
    await screen.findByText('Respuesta de AURA: Mensaje incierto no guardado');
    await waitFor(() => {
      expect(input.value).toBe('');
    });
    expect(api.sendMessagePostCount).toBe(2);
    expect(screen.getAllByRole('listitem')).toHaveLength(4);
  });

  it('should show session expired alert on 401 load without OAuth link, hide composer, and recover on retry', async () => {
    const api = createFakeChatApi({ initialConversations: [EXISTING_CONVERSATION] });
    api.setUnauthorized(true);
    vi.stubGlobal('fetch', api.fetch);

    renderConversation();

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain(CONVERSATION_COPY.SESSION_EXPIRED);
    expect(screen.queryByRole('link', { name: /google/i })).toBeNull();
    expect(screen.queryByRole('list')).toBeNull();
    expect(screen.queryByLabelText(CONVERSATION_COPY.FORM_LABEL)).toBeNull();

    const retryButton = screen.getByRole('button', { name: APP_COPY.RETRY_BUTTON });
    api.setUnauthorized(false);
    fireEvent.click(retryButton);

    await screen.findByText('Buenas tardes AURA');
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('should hide prior private history, keep draft, and block subsequent POSTs when sending returns 401', async () => {
    const api = createFakeChatApi({ initialConversations: [EXISTING_CONVERSATION] });
    vi.stubGlobal('fetch', api.fetch);

    renderConversation();
    await screen.findByText('Buenas tardes AURA');

    const input = screen.getByLabelText(CONVERSATION_COPY.FORM_LABEL) as HTMLInputElement;
    const submitButton = screen.getByRole('button', {
      name: CONVERSATION_COPY.SEND_BUTTON,
    }) as HTMLButtonElement;
    const form = input.closest('form')!;

    api.setNextSendFailure('unauthorized');
    fireEvent.change(input, { target: { value: 'Texto que no debe perderse' } });
    fireEvent.click(submitButton);

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain(CONVERSATION_COPY.SESSION_EXPIRED_SEND);
    expect(screen.queryByRole('link', { name: /google/i })).toBeNull();

    // User A's private history must no longer be visible.
    expect(screen.queryByText('Buenas tardes AURA')).toBeNull();
    expect(screen.queryByText('Hola, soy AURA. ¿En qué te ayudo?')).toBeNull();
    expect(screen.queryByRole('list')).toBeNull();

    // Draft remains present in the input, while further sends are blocked.
    expect(input.value).toBe('Texto que no debe perderse');
    expect(input.readOnly).toBe(true);
    expect(submitButton.disabled).toBe(true);

    fireEvent.click(submitButton);
    fireEvent.submit(form);
    fireEvent.keyDown(input, { key: 'Enter', code: 'Enter' });

    expect(api.createConversationPostCount).toBe(0);
    expect(api.sendMessagePostCount).toBe(1);

    // Revalidating discards A's draft before loading B so private text cannot leak across accounts.
    api.replaceConversations([SECOND_USER_CONVERSATION]);
    fireEvent.click(screen.getByRole('button', { name: APP_COPY.RETRY_BUTTON }));

    await screen.findByText('Mensaje privado de sesión B');
    expect(screen.queryByText('Buenas tardes AURA')).toBeNull();
    expect(screen.queryByText('Texto que no debe perderse')).toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();

    const restoredInput = screen.getByLabelText(CONVERSATION_COPY.FORM_LABEL) as HTMLInputElement;
    expect(restoredInput.value).toBe('');
    expect(restoredInput.readOnly).toBe(false);

    // Sending a new message as session B uses only B's newly typed text.
    const restoredSubmitButton = screen.getByRole('button', {
      name: CONVERSATION_COPY.SEND_BUTTON,
    });
    fireEvent.change(restoredInput, { target: { value: 'Consulta nueva de sesión B' } });
    fireEvent.click(restoredSubmitButton);

    await screen.findByText('Consulta nueva de sesión B');
    await screen.findByText('Respuesta de AURA: Consulta nueva de sesión B');
    expect(screen.queryByText('Texto que no debe perderse')).toBeNull();
    expect(api.sendMessagePostCount).toBe(2);
    expect(api.conversations[0].messages.map((message) => message.content)).toEqual([
      'Mensaje privado de sesión B',
      'Consulta nueva de sesión B',
      'Respuesta de AURA: Consulta nueva de sesión B',
    ]);
  });

  it('should keep draft on 400 validation error and 404 gone conversation', async () => {
    const api = createFakeChatApi({ initialConversations: [EXISTING_CONVERSATION] });
    vi.stubGlobal('fetch', api.fetch);

    renderConversation();
    await screen.findByText('Buenas tardes AURA');

    const input = screen.getByLabelText(CONVERSATION_COPY.FORM_LABEL) as HTMLInputElement;
    const submitButton = screen.getByRole('button', { name: CONVERSATION_COPY.SEND_BUTTON });

    api.setNextSendFailure('validation-400');
    fireEvent.change(input, { target: { value: 'Borrador con error de validación' } });
    fireEvent.click(submitButton);

    const validationAlert = await screen.findByRole('alert');
    expect(validationAlert.textContent).toContain(CONVERSATION_COPY.SEND_VALIDATION_ERROR);
    expect(input.value).toBe('Borrador con error de validación');

    api.setNextSendFailure('not-found-404');
    fireEvent.click(submitButton);

    const goneAlert = await screen.findByRole('alert');
    expect(goneAlert.textContent).toContain(CONVERSATION_COPY.CONVERSATION_GONE);
    expect(input.value).toBe('Borrador con error de validación');

    fireEvent.click(submitButton);
    await screen.findByText('Borrador con error de validación');
    expect(api.createConversationPostCount).toBe(1);
  });

  it('should show empty state when no conversations exist and create one on first send', async () => {
    const api = createFakeChatApi({ initialConversations: [] });
    vi.stubGlobal('fetch', api.fetch);

    renderConversation();

    await screen.findByText(CONVERSATION_COPY.EMPTY);

    const input = screen.getByLabelText(CONVERSATION_COPY.FORM_LABEL) as HTMLInputElement;
    const submitButton = screen.getByRole('button', { name: CONVERSATION_COPY.SEND_BUTTON });

    fireEvent.change(input, { target: { value: 'Mi primera consulta' } });
    fireEvent.click(submitButton);

    await screen.findByText('Mi primera consulta');
    expect(api.createConversationPostCount).toBe(1);
    expect(api.sendMessagePostCount).toBe(1);
  });

  it('should ignore whitespace-only submissions', async () => {
    const api = createFakeChatApi({ initialConversations: [EXISTING_CONVERSATION] });
    vi.stubGlobal('fetch', api.fetch);

    renderConversation();
    await screen.findByText('Buenas tardes AURA');

    const input = screen.getByLabelText(CONVERSATION_COPY.FORM_LABEL);
    const submitButton = screen.getByRole('button', {
      name: CONVERSATION_COPY.SEND_BUTTON,
    }) as HTMLButtonElement;

    fireEvent.change(input, { target: { value: '   ' } });
    expect(submitButton.disabled).toBe(true);
    fireEvent.click(submitButton);
    fireEvent.submit(input.closest('form')!);

    expect(api.sendMessagePostCount).toBe(0);
    expect(screen.getAllByRole('listitem')).toHaveLength(2);
  });

  it('should show explicit quota error, reconcile persisted USER message, and clear draft on 429 LLM_QUOTA_EXCEEDED', async () => {
    const api = createFakeChatApi({ initialConversations: [EXISTING_CONVERSATION] });
    vi.stubGlobal('fetch', api.fetch);

    renderConversation();
    await screen.findByText('Buenas tardes AURA');

    const input = screen.getByLabelText(CONVERSATION_COPY.FORM_LABEL) as HTMLInputElement;
    const submitButton = screen.getByRole('button', { name: CONVERSATION_COPY.SEND_BUTTON });

    api.setNextSendFailure('llm-quota-429');
    fireEvent.change(input, { target: { value: 'Consulta durante cuota agotada' } });
    fireEvent.click(submitButton);

    await screen.findByText('Consulta durante cuota agotada');
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain(CONVERSATION_COPY.LLM_QUOTA_EXCEEDED);
    expect(screen.queryByText('Respuesta de AURA: Consulta durante cuota agotada')).toBeNull();
    expect(screen.getAllByRole('listitem')).toHaveLength(3);
    await waitFor(() => {
      expect(input.value).toBe('');
    });
  });

  it('should show explicit Spanish error and reconcile persisted USER message on 503 LLM_NOT_CONFIGURED and 502 LLM_PROVIDER_UNAVAILABLE', async () => {
    const api = createFakeChatApi({ initialConversations: [EXISTING_CONVERSATION] });
    vi.stubGlobal('fetch', api.fetch);

    renderConversation();
    await screen.findByText('Buenas tardes AURA');

    const input = screen.getByLabelText(CONVERSATION_COPY.FORM_LABEL) as HTMLInputElement;
    const submitButton = screen.getByRole('button', { name: CONVERSATION_COPY.SEND_BUTTON });

    api.setNextSendFailure('llm-not-configured-503');
    fireEvent.change(input, { target: { value: 'Consulta sin clave configurada' } });
    fireEvent.click(submitButton);

    await screen.findByText('Consulta sin clave configurada');
    expect((await screen.findByRole('alert')).textContent).toContain(
      CONVERSATION_COPY.LLM_NOT_CONFIGURED,
    );
    await waitFor(() => {
      expect(input.value).toBe('');
    });
    expect(screen.getAllByRole('listitem')).toHaveLength(3);

    api.setNextSendFailure('llm-unavailable-502');
    fireEvent.change(input, { target: { value: 'Consulta con proveedor caído' } });
    fireEvent.click(submitButton);

    await screen.findByText('Consulta con proveedor caído');
    expect((await screen.findByRole('alert')).textContent).toContain(
      CONVERSATION_COPY.LLM_PROVIDER_UNAVAILABLE,
    );
    await waitFor(() => {
      expect(input.value).toBe('');
    });
    expect(screen.getAllByRole('listitem')).toHaveLength(4);
  });

  it('should block resends when reconciliation GET fails after an LLM error until history check succeeds', async () => {
    const api = createFakeChatApi({ initialConversations: [EXISTING_CONVERSATION] });
    vi.stubGlobal('fetch', api.fetch);

    renderConversation();
    await screen.findByText('Buenas tardes AURA');

    const input = screen.getByLabelText(CONVERSATION_COPY.FORM_LABEL) as HTMLInputElement;
    const submitButton = screen.getByRole('button', {
      name: CONVERSATION_COPY.SEND_BUTTON,
    }) as HTMLButtonElement;
    const form = input.closest('form')!;

    api.setNextSendFailure('llm-unavailable-502');
    api.setNextDetailFailure('network');
    fireEvent.change(input, { target: { value: 'Consulta con corte al reconciliar' } });
    fireEvent.click(submitButton);

    const uncertainAlert = await screen.findByRole('alert');
    expect(uncertainAlert.textContent).toContain(CONVERSATION_COPY.LLM_PROVIDER_UNAVAILABLE);
    expect(uncertainAlert.textContent).toContain(CONVERSATION_COPY.SEND_RECONCILIATION_UNCERTAIN);
    expect(input.value).toBe('Consulta con corte al reconciliar');
    expect(input.readOnly).toBe(true);
    expect(submitButton.disabled).toBe(true);

    fireEvent.submit(form);
    expect(api.sendMessagePostCount).toBe(1);

    fireEvent.click(
      screen.getByRole('button', { name: CONVERSATION_COPY.CHECK_HISTORY_BUTTON }),
    );

    await screen.findByText('Consulta con corte al reconciliar');
    await waitFor(() => {
      expect(input.value).toBe('');
    });
    expect(screen.getByRole('alert').textContent).toContain(
      CONVERSATION_COPY.LLM_PROVIDER_UNAVAILABLE,
    );
    expect(screen.getAllByRole('listitem')).toHaveLength(3);
    expect(api.sendMessagePostCount).toBe(1);
  });

  it('should consult private notes with visible citations without calling Gemini and preserve citations after reload', async () => {
    const api = createFakeChatApi({ initialConversations: [EXISTING_CONVERSATION] });
    vi.stubGlobal('fetch', api.fetch);

    renderConversation();
    await screen.findByText('Buenas tardes AURA');

    const consultInput = screen.getByLabelText(
      CONVERSATION_COPY.CONSULT_FORM_LABEL,
    ) as HTMLInputElement;
    const consultButton = screen.getByRole('button', { name: CONVERSATION_COPY.CONSULT_BUTTON });

    fireEvent.change(consultInput, { target: { value: '¿Qué es serverless?' } });
    fireEvent.click(consultButton);

    await screen.findByText('Según tus apuntes: ¿Qué es serverless?');
    expect(screen.getByText(CONVERSATION_COPY.ANSWER_STATUS_ANSWERED)).toBeTruthy();
    expect(screen.getByText('Apuntes Nube - Unidad 2')).toBeTruthy();
    expect(screen.getByText(/Ubicación: página 4/)).toBeTruthy();
    expect(screen.getByText(/Materia: INF-101/)).toBeTruthy();
    expect(screen.getByText(/Período: 2026-1/)).toBeTruthy();
    expect(screen.getByText(/Versión: v1/)).toBeTruthy();
    expect(screen.getByText(/Documento: doc-nube-01/)).toBeTruthy();
    expect(
      screen.getByText('Serverless delega la gestión de servidores al proveedor cloud.'),
    ).toBeTruthy();

    await waitFor(() => {
      expect(consultInput.value).toBe('');
    });
    expect(api.consultNotesPostCount).toBe(1);
    expect(api.sendMessagePostCount).toBe(0);
    expect(screen.getAllByRole('listitem')).toHaveLength(4);

    // Reload conversation via GET and verify citations remain visible without re-POSTing.
    cleanup();
    renderConversation();

    await screen.findByText('Según tus apuntes: ¿Qué es serverless?');
    expect(screen.getByText('Apuntes Nube - Unidad 2')).toBeTruthy();
    expect(screen.getByText(/Ubicación: página 4/)).toBeTruthy();
    expect(
      screen.getByText('Serverless delega la gestión de servidores al proveedor cloud.'),
    ).toBeTruthy();
    expect(api.consultNotesPostCount).toBe(1);
    expect(api.sendMessagePostCount).toBe(0);
  });

  it('should render insufficient_evidence visually distinct from technical errors with limitations', async () => {
    const api = createFakeChatApi({ initialConversations: [EXISTING_CONVERSATION] });
    vi.stubGlobal('fetch', api.fetch);

    renderConversation();
    await screen.findByText('Buenas tardes AURA');

    const consultInput = screen.getByLabelText(
      CONVERSATION_COPY.CONSULT_FORM_LABEL,
    ) as HTMLInputElement;
    const consultButton = screen.getByRole('button', { name: CONVERSATION_COPY.CONSULT_BUTTON });

    api.setNextConsultMode('insufficient_evidence');
    fireEvent.change(consultInput, { target: { value: '¿Qué dice de física cuántica?' } });
    fireEvent.click(consultButton);

    await screen.findByText('No se encontró evidencia suficiente en tus apuntes autorizados.');
    expect(screen.getByText(CONVERSATION_COPY.ANSWER_STATUS_INSUFFICIENT)).toBeTruthy();
    expect(
      screen.getByText('No hay fragmentos relevantes para responder la pregunta.'),
    ).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.queryByText(CONVERSATION_COPY.CITATIONS_HEADING)).toBeNull();
    await waitFor(() => {
      expect(consultInput.value).toBe('');
    });
  });

  it('should show explicit G1 error while preserving the consultation question and persisting no messages', async () => {
    const api = createFakeChatApi({ initialConversations: [EXISTING_CONVERSATION] });
    vi.stubGlobal('fetch', api.fetch);

    renderConversation();
    await screen.findByText('Buenas tardes AURA');

    const consultInput = screen.getByLabelText(
      CONVERSATION_COPY.CONSULT_FORM_LABEL,
    ) as HTMLInputElement;
    const consultButton = screen.getByRole('button', { name: CONVERSATION_COPY.CONSULT_BUTTON });

    api.setNextConsultFailure('g1-unavailable-503');
    fireEvent.change(consultInput, { target: { value: 'Pregunta cuando SyncNotes cae' } });
    fireEvent.click(consultButton);

    const unavailableAlert = await screen.findByRole('alert');
    expect(unavailableAlert.textContent).toContain(CONVERSATION_COPY.CONSULT_UNAVAILABLE);
    expect(consultInput.value).toBe('Pregunta cuando SyncNotes cae');
    expect(screen.getAllByRole('listitem')).toHaveLength(2);

    api.setNextConsultFailure('forbidden-403');
    fireEvent.click(consultButton);

    await waitFor(() => {
      expect(screen.getByRole('alert').textContent).toContain(CONVERSATION_COPY.CONSULT_FORBIDDEN);
    });
    expect(consultInput.value).toBe('Pregunta cuando SyncNotes cae');
    expect(screen.getAllByRole('listitem')).toHaveLength(2);

    // Retry once SyncNotes recovers.
    fireEvent.click(consultButton);

    await screen.findByText('Según tus apuntes: Pregunta cuando SyncNotes cae');
    await waitFor(() => {
      expect(consultInput.value).toBe('');
    });
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getAllByRole('listitem')).toHaveLength(4);
  });

  it('should block duplicate note consultations while in flight', async () => {
    const api = createFakeChatApi({ initialConversations: [EXISTING_CONVERSATION] });
    vi.stubGlobal('fetch', api.fetch);

    renderConversation();
    await screen.findByText('Buenas tardes AURA');

    const consultInput = screen.getByLabelText(
      CONVERSATION_COPY.CONSULT_FORM_LABEL,
    ) as HTMLInputElement;
    const consultButton = screen.getByRole('button', {
      name: CONVERSATION_COPY.CONSULT_BUTTON,
    }) as HTMLButtonElement;
    const form = consultInput.closest('form')!;

    const deferred = api.deferNextConsult();
    fireEvent.change(consultInput, { target: { value: 'Consulta única de apuntes' } });
    fireEvent.click(consultButton);
    await deferred.started;

    const busyButton = screen.getByRole('button', {
      name: CONVERSATION_COPY.CONSULT_BUTTON_BUSY,
    }) as HTMLButtonElement;
    expect(busyButton.disabled).toBe(true);
    expect(consultInput.readOnly).toBe(true);
    expect(screen.getByRole('status').textContent).toBe(CONVERSATION_COPY.CONSULTING);

    fireEvent.click(busyButton);
    fireEvent.submit(form);
    expect(api.consultNotesPostCount).toBe(1);

    deferred.resolve();

    await screen.findByText('Según tus apuntes: Consulta única de apuntes');
    expect(api.consultNotesPostCount).toBe(1);
  });

  it('should safely render citations and limitations as plain text without raw HTML or unsafe links', async () => {
    const api = createFakeChatApi({ initialConversations: [EXISTING_CONVERSATION] });
    vi.stubGlobal('fetch', api.fetch);

    const { container } = renderConversation();
    await screen.findByText('Buenas tardes AURA');
    expect(screen.queryByLabelText(CONVERSATION_COPY.UPLOAD_FILE_LABEL)).toBeNull();
    expect(screen.queryByLabelText(CONVERSATION_COPY.IMPORT_DOCUMENT_ID_LABEL)).toBeNull();

    const consultInput = screen.getByLabelText(
      CONVERSATION_COPY.CONSULT_FORM_LABEL,
    ) as HTMLInputElement;
    const consultButton = screen.getByRole('button', { name: CONVERSATION_COPY.CONSULT_BUTTON });

    api.setNextConsultMode('html-safety');
    fireEvent.change(consultInput, { target: { value: 'Prueba XSS' } });
    fireEvent.click(consultButton);

    await screen.findByText('<script>alert("xss")</script> Apunte seguro');
    expect(screen.getByText('<img src=x onerror=alert(1)> texto literal')).toBeTruthy();
    expect(screen.getByText('<em>Limitación literal</em>')).toBeTruthy();
    expect(container.querySelectorAll('script')).toHaveLength(0);
    expect(container.querySelectorAll('.message-citations a')).toHaveLength(0);
  });

  it('should enforce 401 privacy isolation during note consultation, preserve draft read-only, and discard it on revalidation', async () => {
    const api = createFakeChatApi({ initialConversations: [EXISTING_CONVERSATION] });
    vi.stubGlobal('fetch', api.fetch);

    renderConversation();
    await screen.findByText('Buenas tardes AURA');

    const consultInput = screen.getByLabelText(
      CONVERSATION_COPY.CONSULT_FORM_LABEL,
    ) as HTMLInputElement;
    const consultButton = screen.getByRole('button', {
      name: CONVERSATION_COPY.CONSULT_BUTTON,
    }) as HTMLButtonElement;

    api.setNextConsultFailure('unauthorized');
    fireEvent.change(consultInput, { target: { value: 'Pregunta privada en sesión expirada' } });
    fireEvent.click(consultButton);

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain(CONVERSATION_COPY.SESSION_EXPIRED_SEND);
    expect(screen.queryByText('Buenas tardes AURA')).toBeNull();
    expect(screen.queryByRole('list')).toBeNull();
    expect(consultInput.value).toBe('Pregunta privada en sesión expirada');
    expect(consultInput.readOnly).toBe(true);
    expect(consultButton.disabled).toBe(true);

    fireEvent.click(consultButton);
    expect(api.consultNotesPostCount).toBe(1);

    api.replaceConversations([SECOND_USER_CONVERSATION]);
    fireEvent.click(screen.getByRole('button', { name: APP_COPY.RETRY_BUTTON }));

    await screen.findByText('Mensaje privado de sesión B');
    const restoredConsultInput = screen.getByLabelText(
      CONVERSATION_COPY.CONSULT_FORM_LABEL,
    ) as HTMLInputElement;
    expect(restoredConsultInput.value).toBe('');
    expect(restoredConsultInput.readOnly).toBe(false);
  });

  it('should create a conversation automatically on first notes consultation when none exists', async () => {
    const api = createFakeChatApi({ initialConversations: [] });
    vi.stubGlobal('fetch', api.fetch);

    renderConversation();
    await screen.findByText(CONVERSATION_COPY.EMPTY);

    const consultInput = screen.getByLabelText(
      CONVERSATION_COPY.CONSULT_FORM_LABEL,
    ) as HTMLInputElement;
    const consultButton = screen.getByRole('button', { name: CONVERSATION_COPY.CONSULT_BUTTON });

    fireEvent.change(consultInput, { target: { value: 'Primera consulta a apuntes' } });
    fireEvent.click(consultButton);

    await screen.findByText('Según tus apuntes: Primera consulta a apuntes');
    expect(api.createConversationPostCount).toBe(1);
    expect(api.consultNotesPostCount).toBe(1);
    expect(api.sendMessagePostCount).toBe(0);
  });

  it('should upload a private PDF document, display opaque documentId without public links, and not re-upload on reload', async () => {
    const api = createFakeChatApi({ initialConversations: [EXISTING_CONVERSATION] });
    vi.stubGlobal('fetch', api.fetch);

    const { container } = renderConversation();
    await screen.findByText('Buenas tardes AURA');
    expect(screen.queryByLabelText(CONVERSATION_COPY.UPLOAD_FILE_LABEL)).toBeNull();
    expect(screen.queryByLabelText(CONVERSATION_COPY.IMPORT_DOCUMENT_ID_LABEL)).toBeNull();

    goToMaterialsSection();

    const fileInput = screen.getByLabelText(
      CONVERSATION_COPY.UPLOAD_FILE_LABEL,
    ) as HTMLInputElement;
    const purposeSelect = screen.getByLabelText(
      CONVERSATION_COPY.UPLOAD_PURPOSE_LABEL,
    ) as HTMLSelectElement;
    const uploadButton = screen.getByRole('button', {
      name: CONVERSATION_COPY.UPLOAD_BUTTON,
    }) as HTMLButtonElement;

    expect(fileInput.accept).toBe(
      '.pdf,.xlsx,application/pdf,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    );
    expect(uploadButton.disabled).toBe(true);

    const pdfFile = new File(['%PDF-1.7\nhorario'], 'horario-ucab.pdf', {
      type: 'application/pdf',
    });
    fireEvent.change(fileInput, { target: { files: [pdfFile] } });
    fireEvent.change(purposeSelect, { target: { value: 'academic_schedule_import' } });
    expect(uploadButton.disabled).toBe(false);

    fireEvent.click(uploadButton);

    await screen.findByText('550e8400-e29b-41d4-a716-446655440001');
    expect(screen.getByText(CONVERSATION_COPY.UPLOAD_SUCCESS_TITLE)).toBeTruthy();
    expect(screen.getByText('horario-ucab.pdf')).toBeTruthy();
    expect(screen.getByText(`${pdfFile.size} B`)).toBeTruthy();
    expect(container.querySelectorAll('.document-upload-result a')).toHaveLength(0);
    expect(api.uploadDocumentPostCount).toBe(1);
    expect(api.uploadedDocuments[0]?.purpose).toBe('academic_schedule_import');

    // Reloading the view must never automatically re-POST the uploaded file.
    cleanup();
    renderConversation(ROUTES.MATERIALS);
    await screen.findByLabelText(CONVERSATION_COPY.UPLOAD_FILE_LABEL);
    expect(api.uploadDocumentPostCount).toBe(1);
  });

  it('should display explicit format and size upload errors while preserving the selected file', async () => {
    const api = createFakeChatApi({ initialConversations: [EXISTING_CONVERSATION] });
    vi.stubGlobal('fetch', api.fetch);

    renderConversation();
    await screen.findByText('Buenas tardes AURA');
    goToMaterialsSection();

    const fileInput = screen.getByLabelText(
      CONVERSATION_COPY.UPLOAD_FILE_LABEL,
    ) as HTMLInputElement;
    const uploadButton = screen.getByRole('button', {
      name: CONVERSATION_COPY.UPLOAD_BUTTON,
    }) as HTMLButtonElement;

    const badFile = new File(['plain text'], 'notas.txt', { type: 'text/plain' });
    fireEvent.change(fileInput, { target: { files: [badFile] } });

    api.setNextUploadFailure('unsupported-415');
    fireEvent.click(uploadButton);

    const unsupportedAlert = await screen.findByRole('alert');
    expect(unsupportedAlert.textContent).toContain(CONVERSATION_COPY.UPLOAD_ERROR_UNSUPPORTED);
    // Selected file is preserved, so submit remains enabled for inspection/retry.
    expect(uploadButton.disabled).toBe(false);

    api.setNextUploadFailure('too-large-413');
    fireEvent.click(uploadButton);

    await waitFor(() => {
      expect(screen.getByRole('alert').textContent).toContain(
        CONVERSATION_COPY.UPLOAD_ERROR_TOO_LARGE,
      );
    });
    expect(uploadButton.disabled).toBe(false);
    expect(api.uploadDocumentPostCount).toBe(2);
  });

  it('should block double submission while a private document upload is in flight', async () => {
    const api = createFakeChatApi({ initialConversations: [EXISTING_CONVERSATION] });
    vi.stubGlobal('fetch', api.fetch);

    renderConversation();
    await screen.findByText('Buenas tardes AURA');
    goToMaterialsSection();

    const fileInput = screen.getByLabelText(
      CONVERSATION_COPY.UPLOAD_FILE_LABEL,
    ) as HTMLInputElement;
    const uploadButton = screen.getByRole('button', {
      name: CONVERSATION_COPY.UPLOAD_BUTTON,
    }) as HTMLButtonElement;
    const form = fileInput.closest('form')!;

    const xlsxFile = new File(['PK\x03\x04sheet'], 'calendario.xlsx', {
      type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    });
    fireEvent.change(fileInput, { target: { files: [xlsxFile] } });

    const deferred = api.deferNextUpload();
    fireEvent.click(uploadButton);
    await deferred.started;

    const busyButton = screen.getByRole('button', {
      name: CONVERSATION_COPY.UPLOAD_BUTTON_BUSY,
    }) as HTMLButtonElement;
    expect(busyButton.disabled).toBe(true);
    expect(screen.getByRole('status').textContent).toBe(CONVERSATION_COPY.UPLOADING);

    fireEvent.click(busyButton);
    fireEvent.submit(form);
    expect(api.uploadDocumentPostCount).toBe(1);

    deferred.resolve();

    await screen.findByText('550e8400-e29b-41d4-a716-446655440001');
    expect(api.uploadDocumentPostCount).toBe(1);
  });

  it('should enforce 401 session-expired privacy isolation during private document upload and hide section until revalidated', async () => {
    const api = createFakeChatApi({ initialConversations: [EXISTING_CONVERSATION] });
    vi.stubGlobal('fetch', api.fetch);

    renderConversation();
    await screen.findByText('Buenas tardes AURA');
    goToMaterialsSection();

    const fileInput = screen.getByLabelText(
      CONVERSATION_COPY.UPLOAD_FILE_LABEL,
    ) as HTMLInputElement;
    const uploadButton = screen.getByRole('button', {
      name: CONVERSATION_COPY.UPLOAD_BUTTON,
    }) as HTMLButtonElement;

    const pdfFile = new File(['%PDF-1.7\nprivado'], 'privado.pdf', { type: 'application/pdf' });
    fireEvent.change(fileInput, { target: { files: [pdfFile] } });

    api.setNextUploadFailure('unauthorized');
    fireEvent.click(uploadButton);

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain(CONVERSATION_COPY.SESSION_EXPIRED);
    expect(screen.queryByText('Buenas tardes AURA')).toBeNull();
    expect(screen.queryByRole('list')).toBeNull();
    expect(screen.queryByLabelText(CONVERSATION_COPY.UPLOAD_FILE_LABEL)).toBeNull();

    api.replaceConversations([SECOND_USER_CONVERSATION]);
    fireEvent.click(screen.getByRole('button', { name: APP_COPY.RETRY_BUTTON }));

    await screen.findByLabelText(CONVERSATION_COPY.UPLOAD_FILE_LABEL);
    expect(screen.queryByText('privado.pdf')).toBeNull();
    goToChatSection();
    await screen.findByText('Mensaje privado de sesión B');
  });

  it('should not render PrivateDocumentUpload when initial session load returns 401', async () => {
    const api = createFakeChatApi({ initialConversations: [EXISTING_CONVERSATION] });
    api.setUnauthorized(true);
    vi.stubGlobal('fetch', api.fetch);

    renderConversation();
    await screen.findByRole('alert');

    expect(screen.queryByLabelText(CONVERSATION_COPY.UPLOAD_FILE_LABEL)).toBeNull();
    expect(screen.queryByRole('button', { name: CONVERSATION_COPY.UPLOAD_BUTTON })).toBeNull();
    expect(screen.queryByLabelText(CONVERSATION_COPY.IMPORT_DOCUMENT_ID_LABEL)).toBeNull();
    expect(screen.queryByLabelText(CONVERSATION_COPY.RESOURCES_KIND_LABEL)).toBeNull();
  });

  it('should upload PDF, prefill documentId, create queued import, preserve it across reload without extra POST, and refresh status to succeeded or failed', async () => {
    const api = createFakeChatApi({ initialConversations: [EXISTING_CONVERSATION] });
    vi.stubGlobal('fetch', api.fetch);

    const { container } = renderConversation();
    await screen.findByText('Buenas tardes AURA');
    expect(screen.queryByLabelText(CONVERSATION_COPY.UPLOAD_FILE_LABEL)).toBeNull();
    expect(screen.queryByLabelText(CONVERSATION_COPY.IMPORT_DOCUMENT_ID_LABEL)).toBeNull();

    goToMaterialsSection();

    // 1. Upload private PDF via CHAT-13 component
    const fileInput = screen.getByLabelText(
      CONVERSATION_COPY.UPLOAD_FILE_LABEL,
    ) as HTMLInputElement;
    const uploadButton = screen.getByRole('button', {
      name: CONVERSATION_COPY.UPLOAD_BUTTON,
    }) as HTMLButtonElement;

    const pdfFile = new File(['%PDF-1.7\napuntes nube'], 'apuntes-nube.pdf', {
      type: 'application/pdf',
    });
    fireEvent.change(fileInput, { target: { files: [pdfFile] } });
    fireEvent.click(uploadButton);

    await screen.findByText('550e8400-e29b-41d4-a716-446655440001');

    // 2. Switch to Notes section; documentId is automatically prefilled in NotesImportPanel
    goToNotesSection();
    const docIdInput = screen.getByLabelText(
      CONVERSATION_COPY.IMPORT_DOCUMENT_ID_LABEL,
    ) as HTMLInputElement;
    const subjectInput = screen.getByLabelText(
      CONVERSATION_COPY.IMPORT_SUBJECT_ID_LABEL,
    ) as HTMLInputElement;
    const periodInput = screen.getByLabelText(
      CONVERSATION_COPY.IMPORT_PERIOD_ID_LABEL,
    ) as HTMLInputElement;
    const importButton = screen.getByRole('button', {
      name: CONVERSATION_COPY.IMPORT_BUTTON,
    }) as HTMLButtonElement;

    expect(docIdInput.value).toBe('550e8400-e29b-41d4-a716-446655440001');
    expect(importButton.disabled).toBe(true);

    fireEvent.change(subjectInput, { target: { value: 'INF-101' } });
    fireEvent.change(periodInput, { target: { value: '2026-1' } });
    expect(importButton.disabled).toBe(false);

    fireEvent.click(importButton);

    // Shows queued ("Pendiente") with fileName and operationId
    await screen.findByText('op-syncnotes-1');
    expect(screen.getByText(CONVERSATION_COPY.IMPORT_STATUS_QUEUED)).toBeTruthy();
    expect(screen.getAllByText('apuntes-nube.pdf').length).toBeGreaterThanOrEqual(1);
    expect(container.querySelectorAll('.notes-import-section a')).toHaveLength(0);
    expect(api.createImportPostCount).toBe(1);
    expect(api.refreshImportGetCount).toBe(0);

    // 3. Reload view: persisted import is recovered via GET without any extra POST
    cleanup();
    renderConversation(ROUTES.NOTES);
    await screen.findByText('op-syncnotes-1');
    expect(screen.getByText(CONVERSATION_COPY.IMPORT_STATUS_QUEUED)).toBeTruthy();
    expect(api.createImportPostCount).toBe(1);
    expect(api.refreshImportGetCount).toBe(0);

    // 4. Refresh status -> succeeded ("Completada")
    api.setNextImportRefreshOutcome({
      status: NotesImportStatus.SUCCEEDED,
      materialId: 'mat-syncnotes-final-1',
    });
    const refreshButton = screen.getByRole('button', {
      name: CONVERSATION_COPY.IMPORT_REFRESH_BUTTON,
    });
    fireEvent.click(refreshButton);

    await screen.findByText(CONVERSATION_COPY.IMPORT_STATUS_SUCCEEDED);
    expect(screen.getByText('mat-syncnotes-final-1')).toBeTruthy();
    expect(api.createImportPostCount).toBe(1);
    expect(api.refreshImportGetCount).toBe(1);

    // 5. Refresh status -> failed ("Fallida") with plain-text error reason (no raw HTML)
    api.setNextImportRefreshOutcome({
      status: NotesImportStatus.FAILED,
      errorCode: 'PDF_PARSE_ERROR',
      errorMessage: '<script>alert(1)</script> El archivo no es legible.',
    });
    fireEvent.click(
      screen.getByRole('button', { name: CONVERSATION_COPY.IMPORT_REFRESH_BUTTON }),
    );

    await screen.findByText(CONVERSATION_COPY.IMPORT_STATUS_FAILED);
    expect(
      screen.getByText(/<script>alert\(1\)<\/script> El archivo no es legible\./),
    ).toBeTruthy();
    expect(api.createImportPostCount).toBe(1);
    expect(api.refreshImportGetCount).toBe(2);
  });

  it('should preserve import fields on creation errors and block duplicate submissions while in flight', async () => {
    const api = createFakeChatApi({ initialConversations: [EXISTING_CONVERSATION] });
    vi.stubGlobal('fetch', api.fetch);

    renderConversation(ROUTES.NOTES);
    await screen.findByLabelText(CONVERSATION_COPY.IMPORT_DOCUMENT_ID_LABEL);

    const docIdInput = screen.getByLabelText(
      CONVERSATION_COPY.IMPORT_DOCUMENT_ID_LABEL,
    ) as HTMLInputElement;
    const subjectInput = screen.getByLabelText(
      CONVERSATION_COPY.IMPORT_SUBJECT_ID_LABEL,
    ) as HTMLInputElement;
    const periodInput = screen.getByLabelText(
      CONVERSATION_COPY.IMPORT_PERIOD_ID_LABEL,
    ) as HTMLInputElement;
    const importButton = screen.getByRole('button', {
      name: CONVERSATION_COPY.IMPORT_BUTTON,
    }) as HTMLButtonElement;
    const form = docIdInput.closest('form')!;

    fireEvent.change(docIdInput, {
      target: { value: '550e8400-e29b-41d4-a716-446655440099' },
    });
    fireEvent.change(subjectInput, { target: { value: 'INF-202' } });
    fireEvent.change(periodInput, { target: { value: '2026-2' } });

    api.setNextImportCreateFailure('document-not-found-404');
    fireEvent.click(importButton);

    const notFoundAlert = await screen.findByRole('alert');
    expect(notFoundAlert.textContent).toContain(CONVERSATION_COPY.IMPORT_DOCUMENT_NOT_FOUND);
    // All fields must be preserved on error
    expect(docIdInput.value).toBe('550e8400-e29b-41d4-a716-446655440099');
    expect(subjectInput.value).toBe('INF-202');
    expect(periodInput.value).toBe('2026-2');

    // Double click while in flight must not create duplicate POSTs
    const deferred = api.deferNextCreateImport();
    fireEvent.click(importButton);
    await deferred.started;

    const busyButton = screen.getByRole('button', {
      name: CONVERSATION_COPY.IMPORT_BUTTON_BUSY,
    }) as HTMLButtonElement;
    expect(busyButton.disabled).toBe(true);
    fireEvent.click(busyButton);
    fireEvent.submit(form);
    expect(api.createImportPostCount).toBe(2);

    deferred.resolve();

    await screen.findByText('op-syncnotes-1');
    expect(api.createImportPostCount).toBe(2);
    expect(api.refreshImportGetCount).toBe(0);
  });

  it('should enforce 401 privacy isolation on import operations and hide foreign imports after session switch', async () => {
    const api = createFakeChatApi({
      initialConversations: [EXISTING_CONVERSATION],
      initialImportsByConversation: {
        'conv-1': [
          {
            importId: '8a1c3f40-51a4-4f6a-8c3e-6b4e93db1001',
            documentId: '550e8400-e29b-41d4-a716-446655440001',
            documentName: 'privado-usuario-a.pdf',
            operationId: 'op-user-a-only',
            statusUrl: '/api/v1/syncnotes/operations/op-user-a-only',
            materialId: 'mat-user-a',
            status: NotesImportStatus.QUEUED,
            errorCode: null,
            errorMessage: null,
            expiresAt: null,
            createdAt: '2026-12-28T17:00:00.000Z',
            updatedAt: '2026-12-28T17:00:00.000Z',
          },
        ],
      },
    });
    vi.stubGlobal('fetch', api.fetch);

    renderConversation(ROUTES.NOTES);
    await screen.findByText('op-user-a-only');
    expect(screen.getByText('privado-usuario-a.pdf')).toBeTruthy();

    api.setNextImportRefreshFailure('unauthorized');
    fireEvent.click(
      screen.getByRole('button', { name: CONVERSATION_COPY.IMPORT_REFRESH_BUTTON }),
    );

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain(CONVERSATION_COPY.SESSION_EXPIRED);
    expect(screen.queryByText('op-user-a-only')).toBeNull();
    expect(screen.queryByText('privado-usuario-a.pdf')).toBeNull();
    expect(screen.queryByLabelText(CONVERSATION_COPY.IMPORT_DOCUMENT_ID_LABEL)).toBeNull();

    // Switching to session B must never show user A's imports
    api.replaceConversations([SECOND_USER_CONVERSATION]);
    fireEvent.click(screen.getByRole('button', { name: APP_COPY.RETRY_BUTTON }));

    await screen.findByText(CONVERSATION_COPY.IMPORT_LIST_EMPTY);
    expect(screen.queryByText('op-user-a-only')).toBeNull();
    expect(screen.queryByText('privado-usuario-a.pdf')).toBeNull();
    goToChatSection();
    await screen.findByText('Mensaje privado de sesión B');
  });

  it('should not block chat conversation rendering when initial listNotesImports fails', async () => {
    const api = createFakeChatApi({ initialConversations: [EXISTING_CONVERSATION] });
    api.setNextImportListFailure('server-500');
    vi.stubGlobal('fetch', api.fetch);

    renderConversation();

    await screen.findByText('Buenas tardes AURA');
    expect(screen.getByLabelText(CONVERSATION_COPY.FORM_LABEL)).toBeTruthy();

    goToNotesSection();
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain(CONVERSATION_COPY.IMPORT_LIST_ERROR);
  });

  it('should create a conversation automatically on first import when none exists', async () => {
    const api = createFakeChatApi({ initialConversations: [] });
    vi.stubGlobal('fetch', api.fetch);

    renderConversation(ROUTES.NOTES);
    await screen.findByLabelText(CONVERSATION_COPY.IMPORT_DOCUMENT_ID_LABEL);

    fireEvent.change(screen.getByLabelText(CONVERSATION_COPY.IMPORT_DOCUMENT_ID_LABEL), {
      target: { value: '550e8400-e29b-41d4-a716-446655440001' },
    });
    fireEvent.change(screen.getByLabelText(CONVERSATION_COPY.IMPORT_SUBJECT_ID_LABEL), {
      target: { value: 'INF-101' },
    });
    fireEvent.change(screen.getByLabelText(CONVERSATION_COPY.IMPORT_PERIOD_ID_LABEL), {
      target: { value: '2026-1' },
    });
    fireEvent.click(screen.getByRole('button', { name: CONVERSATION_COPY.IMPORT_BUTTON }));

    await screen.findByText('op-syncnotes-1');
    expect(api.createConversationPostCount).toBe(1);
    expect(api.createImportPostCount).toBe(1);
  });

  it('should query guidance academic resources with filters, display source/on-site confirmation/warnings, and render plain text safely', async () => {
    const api = createFakeChatApi({ initialConversations: [EXISTING_CONVERSATION] });
    vi.stubGlobal('fetch', api.fetch);

    const { container } = renderConversation();
    await screen.findByText('Buenas tardes AURA');
    expect(screen.queryByLabelText(CONVERSATION_COPY.UPLOAD_FILE_LABEL)).toBeNull();
    expect(screen.queryByLabelText(CONVERSATION_COPY.IMPORT_DOCUMENT_ID_LABEL)).toBeNull();

    const kindSelect = screen.getByLabelText(
      CONVERSATION_COPY.RESOURCES_KIND_LABEL,
    ) as HTMLSelectElement;
    const campusInput = screen.getByLabelText(
      CONVERSATION_COPY.RESOURCES_CAMPUS_LABEL,
    ) as HTMLInputElement;
    const capabilityInput = screen.getByLabelText(
      CONVERSATION_COPY.RESOURCES_CAPABILITY_LABEL,
    ) as HTMLInputElement;
    const queryButton = screen.getByRole('button', {
      name: CONVERSATION_COPY.RESOURCES_BUTTON,
    });

    fireEvent.change(kindSelect, { target: { value: 'laboratory' } });
    fireEvent.change(campusInput, { target: { value: 'Guayana' } });
    fireEvent.change(capabilityInput, { target: { value: 'pc_linux' } });

    api.setNextResourcesMode('unverified-warning');
    fireEvent.click(queryButton);

    await screen.findByText('Laboratorio de Computación 1');
    expect(screen.getByText('Módulo B, Piso 1')).toBeTruthy();
    expect(screen.getByText('30')).toBeTruthy();
    expect(screen.getByText('pc_linux, compiladores, proyector')).toBeTruthy();
    expect(screen.getByText('Martes: 14:00–16:00 (America/Caracas)')).toBeTruthy();
    expect(
      screen.getByText(
        'Confirmar disponibilidad presencialmente con el encargado del laboratorio.',
      ),
    ).toBeTruthy();
    expect(screen.getByText(CONVERSATION_COPY.RESOURCES_CONFIRMATION_NOTICE)).toBeTruthy();
    expect(screen.getByText('Guía referencial de laboratorios (fixture)')).toBeTruthy();
    expect(screen.getByText('v1')).toBeTruthy();
    expect(screen.getByText('2026-01-01 a 2026-12-31')).toBeTruthy();
    expect(screen.getByText(CONVERSATION_COPY.RESOURCES_WARNING_UNVERIFIED_SOURCE)).toBeTruthy();
    expect(container.querySelectorAll('.academic-resources-section a')).toHaveLength(0);
    expect(api.queryResourcesGetCount).toBe(1);
    expect(api.calls.at(-1)).toMatchObject({
      method: 'GET',
      url: '/api/g1/syncacademia/resources?kind=laboratory&campus=Guayana&capability=pc_linux',
      credentials: 'same-origin',
    });

    // HTML safety check: script/img tags must be rendered strictly as plain text.
    api.setNextResourcesMode('html-safety');
    fireEvent.click(queryButton);

    await screen.findByText('<script>alert("xss")</script> Lab Seguro');
    expect(screen.getByText('<img src=x onerror=alert(1)> Confirmar en sitio.')).toBeTruthy();
    expect(screen.getByText('<b>Guía literal</b> sin HTML')).toBeTruthy();
    expect(container.querySelectorAll('script')).toHaveLength(0);
  });

  it('should render empty academic resources state distinct from errors', async () => {
    const api = createFakeChatApi({ initialConversations: [EXISTING_CONVERSATION] });
    vi.stubGlobal('fetch', api.fetch);

    renderConversation();
    await screen.findByText('Buenas tardes AURA');

    api.setNextResourcesMode('empty');
    fireEvent.click(screen.getByRole('button', { name: CONVERSATION_COPY.RESOURCES_BUTTON }));

    await screen.findByText(CONVERSATION_COPY.RESOURCES_EMPTY);
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.queryByText('Laboratorio de Computación 1')).toBeNull();
  });

  it('should show distinct errors for 403 forbidden vs 503 unavailable without displaying resource data and prevent double submit', async () => {
    const api = createFakeChatApi({ initialConversations: [EXISTING_CONVERSATION] });
    vi.stubGlobal('fetch', api.fetch);

    renderConversation();
    await screen.findByText('Buenas tardes AURA');

    const queryButton = screen.getByRole('button', {
      name: CONVERSATION_COPY.RESOURCES_BUTTON,
    }) as HTMLButtonElement;

    // 403 Forbidden
    api.setNextResourcesMode('forbidden');
    fireEvent.click(queryButton);

    const forbiddenAlert = await screen.findByRole('alert');
    expect(forbiddenAlert.textContent).toContain(CONVERSATION_COPY.RESOURCES_ERROR_FORBIDDEN);
    expect(screen.queryByText('Laboratorio de Computación 1')).toBeNull();

    // 503 Unavailable (distinct message, no resource data)
    api.setNextResourcesMode('unavailable');
    fireEvent.click(queryButton);

    await waitFor(() => {
      expect(screen.getByRole('alert').textContent).toContain(
        CONVERSATION_COPY.RESOURCES_ERROR_UNAVAILABLE,
      );
    });
    expect(screen.queryByText('Laboratorio de Computación 1')).toBeNull();

    // Double submit prevention while in flight
    const deferred = api.deferNextQueryResources();
    fireEvent.click(queryButton);
    await deferred.started;

    const busyButton = screen.getByRole('button', {
      name: CONVERSATION_COPY.RESOURCES_BUTTON_BUSY,
    }) as HTMLButtonElement;
    expect(busyButton.disabled).toBe(true);
    fireEvent.click(busyButton);
    fireEvent.submit(busyButton.closest('form')!);
    expect(api.queryResourcesGetCount).toBe(3);

    deferred.resolve();
    await screen.findByText('Laboratorio de Computación 1');
    expect(api.queryResourcesGetCount).toBe(3);
  });

  it('should enforce 401 session expiration from AcademicResourcesPanel and hide private sections until revalidated', async () => {
    const api = createFakeChatApi({ initialConversations: [EXISTING_CONVERSATION] });
    vi.stubGlobal('fetch', api.fetch);

    renderConversation();
    await screen.findByText('Buenas tardes AURA');

    api.setNextResourcesMode('unauthorized');
    fireEvent.click(screen.getByRole('button', { name: CONVERSATION_COPY.RESOURCES_BUTTON }));

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain(CONVERSATION_COPY.SESSION_EXPIRED);
    expect(screen.queryByText('Buenas tardes AURA')).toBeNull();
    expect(screen.queryByLabelText(CONVERSATION_COPY.RESOURCES_KIND_LABEL)).toBeNull();

    api.replaceConversations([SECOND_USER_CONVERSATION]);
    fireEvent.click(screen.getByRole('button', { name: APP_COPY.RETRY_BUTTON }));

    await screen.findByText('Mensaje privado de sesión B');
    expect(screen.getByLabelText(CONVERSATION_COPY.RESOURCES_KIND_LABEL)).toBeTruthy();
  });
});
