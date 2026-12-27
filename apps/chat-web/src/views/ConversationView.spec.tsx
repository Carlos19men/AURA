import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ChatMessageRole } from '../api/chat-api.types';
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

function renderConversation() {
  return render(
    <MemoryRouter initialEntries={[ROUTES.CONVERSATION]}>
      <AppRoutes />
    </MemoryRouter>,
  );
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
  });

  it('should persist sent messages across unmount and reload', async () => {
    const api = createFakeChatApi({ initialConversations: [EXISTING_CONVERSATION] });
    vi.stubGlobal('fetch', api.fetch);

    renderConversation();
    await screen.findByText('Buenas tardes AURA');

    const input = screen.getByLabelText(CONVERSATION_COPY.FORM_LABEL) as HTMLInputElement;
    const submitButton = screen.getByRole('button', { name: CONVERSATION_COPY.SEND_BUTTON });

    fireEvent.change(input, { target: { value: '¿Cuándo es el parcial?' } });
    fireEvent.click(submitButton);

    await screen.findByText('¿Cuándo es el parcial?');
    expect(input.value).toBe('');

    cleanup();
    renderConversation();

    await screen.findByText('¿Cuándo es el parcial?');
    expect(screen.getAllByRole('listitem')).toHaveLength(3);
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
    expect(screen.getByRole('status').textContent).toBe(CONVERSATION_COPY.SENDING);

    fireEvent.click(busyButton);
    fireEvent.submit(form);
    fireEvent.keyDown(input, { key: 'Enter', code: 'Enter' });

    expect(api.sendMessagePostCount).toBe(1);

    deferred.resolve();

    await screen.findByText('Mensaje único');
    await waitFor(() => {
      expect(input.value).toBe('');
    });
    expect(api.sendMessagePostCount).toBe(1);
    expect(screen.getAllByRole('listitem')).toHaveLength(3);
  });

  it('should keep the drafted text on 500 error and allow a single successful retry', async () => {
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

    fireEvent.click(submitButton);

    await screen.findByText('Reintentar este texto');
    await waitFor(() => {
      expect(input.value).toBe('');
    });
    expect(screen.queryByRole('alert')).toBeNull();
    expect(screen.getAllByRole('listitem')).toHaveLength(3);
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
    await waitFor(() => {
      expect(input.value).toBe('');
    });
    expect(screen.queryByRole('alert')).toBeNull();
    expect(api.sendMessagePostCount).toBe(1);
    expect(screen.getAllByRole('listitem')).toHaveLength(3);
  });

  it('should show session expired alert with login link when loading returns 401', async () => {
    const api = createFakeChatApi({ initialConversations: [EXISTING_CONVERSATION] });
    api.setUnauthorized(true);
    vi.stubGlobal('fetch', api.fetch);

    renderConversation();

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain(CONVERSATION_COPY.SESSION_EXPIRED);
    const loginLink = screen.getByRole('link', { name: CONVERSATION_COPY.SESSION_LOGIN_LINK });
    expect(loginLink.getAttribute('href')).toMatch(/\/auth\/google$/);
    expect(loginLink.getAttribute('target')).toBe('_blank');
  });

  it('should show session expired alert and keep draft when sending returns 401', async () => {
    const api = createFakeChatApi({ initialConversations: [EXISTING_CONVERSATION] });
    vi.stubGlobal('fetch', api.fetch);

    renderConversation();
    await screen.findByText('Buenas tardes AURA');

    const input = screen.getByLabelText(CONVERSATION_COPY.FORM_LABEL) as HTMLInputElement;
    const submitButton = screen.getByRole('button', { name: CONVERSATION_COPY.SEND_BUTTON });

    api.setNextSendFailure('unauthorized');
    fireEvent.change(input, { target: { value: 'Texto que no debe perderse' } });
    fireEvent.click(submitButton);

    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toContain(CONVERSATION_COPY.SESSION_EXPIRED);
    expect(input.value).toBe('Texto que no debe perderse');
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
});
